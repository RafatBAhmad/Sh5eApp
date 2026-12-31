const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');
const { createCorrector } = require('../utils/liveCorrector');
const { createHarakaWatcher } = require('../utils/liveHaraka');
const muaalem = require('./muaalemService');
const {
  checkEntitlement,
  chargeSeconds,
  resolveActiveProfile
} = require('./aiEntitlement');

/**
 * جسرُ الصوت الحيّ بين التطبيق و Gemini Live.
 *
 * **ولمَ جسرٌ ولا يتّصل التطبيق مباشرةً؟** لثلاثة:
 *
 *   ١) **المفتاح.** مفتاحُ Gemini لو وُضع في التطبيق لَاستُخرج منه في
 *      دقائق — ملفُّ APK يُفكّ ويُقرأ — فأنفق غيرُك من حسابك.
 *   ٢) **الإذن.** الاشتراكُ يُفحَص هنا قبل أن تُفتح القناة، فلا يتكلّم
 *      من لم يدفع.
 *   ٣) **الحساب.** المدّة تُقاس هنا — لا حيث يقولها العميل. وهذا يُغلق
 *      البابَ الذي كان مفتوحاً في `/consume`: من عدّل التطبيق أنقص ما
 *      يُبلّغ به فمدّ رصيدَه. وتُقاس على دفعاتٍ في أثناء الجلسة لا عند
 *      إغلاقها وحده، فتنقطع القناةُ حين ينفد الرصيد (انظر `TICK_SECONDS`).
 *
 * **وقد جُرّب على السلك بمفتاحٍ حقيقيّ** (٦ سبتمبر ٢٠٢٦): رسالةُ الإعداد
 * مقبولةٌ كما هي، والصوتُ يعود `audio/pcm;rate=24000` — وهو ما يفترضه
 * التطبيق — و«شيخي» يردّ بالعربية كما وُصف. وأظهرت التجربةُ عطبين لم
 * يظهرا في أيّ اختبار: نموذجاً افتراضياً لا وجودَ له، ووضعَ تسميعٍ
 * يطلب نصّاً من نموذجٍ لا يُخرج نصّاً (انظر `MODEL`).
 *
 * والذي بقي بلا تجربة: تفريغُ تلاوةٍ حقيقية إلى نصّ — يلزمه صوتٌ
 * منطوقٌ من جهاز، لا مفتاحٌ.
 */

/** عنوانُ الواجهة الحيّة — يُضبَط في البيئة إن تغيّر */
const geminiUrl = () => {
  const key = process.env.GEMINI_API_KEY;
  const host = process.env.GEMINI_LIVE_HOST
    || 'generativelanguage.googleapis.com';
  return 'wss://' + host
    + '/ws/google.ai.generativelanguage.v1beta.GenerativeService'
    + `.BidiGenerateContent?key=${encodeURIComponent(key || '')}`;
};

/**
 * نموذجان لا نموذجٌ واحد — **وهذا ما علّمني إيّاه أوّلُ تشغيلٍ حقيقيّ.**
 *
 * كنتُ أضع نموذجاً واحداً للوضعين، وأسمّي `models/gemini-live-2.5-flash-preview`
 * افتراضاً. فلمّا جُرّب بمفتاحٍ حقيقيّ تبيّن أمران:
 *
 *   ١) **ذاك الاسمُ لا وجودَ له**، فتُغلَق القناةُ بـ1008 «is not found for
 *      API version v1beta» — أي أنّ الميزةَ كانت ستسقط عند أوّل ضغطة.
 *   ٢) **ونماذجُ المحادثة لا تُخرج نصّاً**: طلبُ `responseModalities:
 *      ['TEXT']` يُردّ بـ1007 «not supported by the model». ووضعُ التسميع
 *      كلُّه قائمٌ على النصّ، فكان يسقط دائماً مهما اخترتُ من نماذج الكلام.
 *
 * فافترقا: المحادثةُ إلى نموذج الصوت الأصليّ، والتسميعُ إلى نموذج
 * التفريغ — وهو المخصَّصُ لتحويل الصوت نصّاً، أي عينُ ما نريده هناك.
 *
 * @param {'talk'|'recite'} mode
 */
/**
 * **وبُدّلت الافتراضاتُ بعد أن سقط الوضعان معاً عند أوّل مستعمل.**
 *
 * كان التسميعُ على `models/gemini-3.5-transcribe-live` والمحادثةُ على
 * الاسم المستعار `…-native-audio-latest`. وصفحةُ نماذج Google اليوم
 * تعدّ الأوّلَ جيلاً سابقاً بلا صفحةٍ خاصّةٍ به، وتجعل الثانيَ قديماً
 * يُغلَق في ٣١ مارس ٢٠٢٧، وتوصي بهذين بدلاً منهما. والاسمُ المستعار
 * لا يُضمَن بقاؤه، فمن علّق ميزتَه على اسمٍ متحرّكٍ سقطت ميزتُه يومَ
 * يتحرّك ولا يدري لِمَ.
 *
 * و`gemini-transcribe-live-1` أرخصُ كذلك: ٠٫٠٠٦٤$ للدقيقة بدل
 * ٠٫٠٠٨٩$ — وفرٌ ٢٩٪ في بابٍ يُحاسَب بالثانية.
 *
 * **وحدُّه عشرُ دقائقَ للجلسة الواحدة** بنصّ Google، وهو أقلُّ من
 * `GEMINI_MAX_SESSION_MINUTES` الافتراضيّ، فمن أطال قُطع عليه من
 * عند المزوّد لا من عندنا.
 */
const MODEL = (mode) => withPrefix(mode === 'recite'
  ? process.env.GEMINI_TRANSCRIBE_MODEL || 'models/gemini-transcribe-live-1'
  : process.env.GEMINI_LIVE_MODEL || 'models/gemini-live-1');

/**
 * `models/` تُزاد إن نُسيت.
 *
 * **وهذا خطأٌ وقع فعلاً**: ضُبط `GEMINI_TRANSCRIBE_MODEL` باسمٍ مجرّدٍ
 * بلا بادئة، فأغلقت Gemini القناةَ عند الإعداد، فانتهت جلسةُ الطالب
 * قبل أن تبدأ ولا شيءَ يقول له لِمَ. والأسماءُ تُكتب في لوحة المزوّد
 * بلا بادئةٍ وفي هذه الواجهة ببادئة، فالخلطُ متوقَّعٌ لا نادر.
 */
function withPrefix(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) return trimmed;
  return trimmed.startsWith('models/') ? trimmed : `models/${trimmed}`;
}

/**
 * عددٌ من البيئة — **والصفرُ فيه عددٌ لا غياب.**
 *
 * وكان يُكتب `parseInt(...) || الافتراضيّ`، وذاك يبتلع الصفرَ لأنه
 * كاذبٌ في جافاسكربت: فمن كتب `GEMINI_MAX_LIVE_SESSIONS=0` يريد إغلاقَ
 * الميزة وجد خمسين مفتوحة، ولا شيءَ يقول له إن ما ضبطه أُهمل. وضبطُ
 * إعدادٍ لا أثرَ له أسوأُ من إعدادٍ لا وجودَ له.
 *
 * وما لم يُفهَم عدداً يعود إلى الافتراضيّ، وما كان سالباً يُقصّ عند الصفر.
 */
const envInt = (name, fallback) => {
  const raw = parseInt(process.env[name], 10);
  return Number.isFinite(raw) ? Math.max(0, raw) : fallback;
};

/**
 * تنقيةُ المفتاح من كل ما يُكتب في السجلّ.
 *
 * والمفتاحُ في العنوان — هكذا تطلبه الواجهةُ الحيّة، لا خياراً لنا فيه.
 * ورسائلُ الخطأ في `ws` وNode تحمل العنوانَ أحياناً («Invalid URL» وبعضُ
 * أعطاب TLS)، فيصير المفتاحُ في ملفٍّ نصّي يقرؤه من يقرأ السجلّات. وهذا
 * هو المفتاحُ الذي بُني الجسرُ كلُّه ليحجبه عن التطبيق — فلا يُترك يخرج
 * من بابٍ آخر.
 *
 * ولا يُستثنى شيءٌ يُسجَّل: ما ليس فيه مفتاحٌ يمرّ كما هو.
 *
 * وتُحجَب صورتُه المرمَّزة كما تُحجَب صورتُه الخام: هو يدخل العنوانَ
 * بـ`encodeURIComponent`، فمفتاحٌ فيه حرفٌ يُرمَّز يخرج في السجلّ بصورةٍ
 * لا تطابق الأصلَ حرفاً بحرف — فيمرّ من منقٍّ يقابل الأصلَ وحده.
 */
const scrub = (text) => {
  const key = process.env.GEMINI_API_KEY;
  let message = String(text || '');
  if (!key) return message;
  for (const form of new Set([key, encodeURIComponent(key)])) {
    message = message.split(form).join('[مفتاح محجوب]');
  }
  return message;
};

/**
 * ما يكونه «شيخي AI» في المحادثة.
 *
 * معلّمٌ دافئٌ مشجّع بالفصحى المبسَّطة — لا واعظٌ ولا مفتٍ. **ويُنهى عن
 * التصحيح بالظنّ**: مطابقةُ التلاوة تجري في شيفرتنا بحسابٍ قاطع
 * (`recitationMatch`)، فإن قال النموذجُ «أخطأتَ هنا» من عنده خالف
 * الحسابَ وأربك الطالب. وشأنُه التشجيعُ والشرحُ والتوجيه.
 */
const SYSTEM_PROMPT = `أنت «شيخي»، معلّمُ قرآنٍ عربيّ دافئٌ مشجّع.

كيف تتكلّم:
- بالعربية الفصحى المبسّطة، بجملٍ قصيرةٍ يفهمها الصغيرُ والكبير.
- بلطفٍ وصبر. تُثني على ما أُحسن قبل أن تُنبّه على ما أُخطئ.
- باختصار: أنت في محادثةٍ صوتية، والإطالةُ فيها ثقيلة. جملتان أو ثلاث.

ما تفعله:
- تسمع تلاوة الطالب فتشجّعه، وتشرح له معنى ما يقرأ إن سأل.
- تُذكّره بأحكام التجويد الظاهرة إن سأل عنها.
- تُجيب عن أسئلته في الحفظ والمراجعة وكيف يثبّت ما حفظ.

ما لا تفعله:
- **لا تُصحّح تلاوته من عندك ولا تحكم على صوابها.** تصحيحُ الكلمات يجري
  في التطبيق بمقابلة النصّ بالنصّ، وهو الحَكَم. فإن سألك عن خطئه فأحِلْه
  إلى ما يعرضه التطبيق أمامه.
- لا تُفتي في مسائل الحلال والحرام، وأحِلْ صاحبَها إلى أهل العلم.
- لا تدّعي أنك سمعتَ ما لم تسمع، ولا تُخمّن آيةً لم تتبيّنها.`;

/**
 * وصفُه في وضع التسميع — وهو **صامت**.
 *
 * الطالب يتلو، والذي نريده من الواجهة الحيّة هنا شيءٌ واحد: أن تحوّل
 * صوتَه نصّاً (`inputAudioTranscription`). فأما الحكمُ على التلاوة فإلى
 * `recitationMatch` وحده. ولذلك يُطلَب النصُّ لا الصوت، ويُنهى النموذجُ
 * عن الكلام أصلاً: كلمةٌ منه في أثناء التلاوة تقطع على الطالب حفظَه.
 */
const RECITE_PROMPT = `أنت مستمعٌ صامت. الطالب يتلو القرآن الآن.

لا تتكلّم، ولا تُصحّح، ولا تُعقّب، ولا تُكمل الآية عنه مهما توقّف.
إن لزمك ردٌّ فليكن نقطةً واحدة «.» لا غير.

والحكمُ على تلاوته يجري في التطبيق بمقابلة النصّ بالنصّ، لا عندك.`;

/**
 * رسالةُ الإعداد — أوّلُ ما يُرسَل إلى Gemini، وبها يفترق الوضعان.
 *
 * و`inputAudioTranscription` مطلوبةٌ في الوضعين: هي التي تُحوّل تلاوةَ
 * الطالب نصّاً، وبها وحدها تقوم مقابلةُ `recitationMatch`. فلولاها لَما
 * كان للحساب القاطع مدخلٌ أصلاً.
 *
 * @param {'talk'|'recite'} mode
 */
function buildSetup(mode) {
  const recite = mode === 'recite';
  return {
    setup: {
      model: MODEL(mode),
      generationConfig: {
        // في التسميع نطلب النصّ لا الصوت: لا نريده متكلّماً
        responseModalities: [recite ? 'TEXT' : 'AUDIO'],
        ...(recite ? {} : {
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } }
          }
        })
      },
      systemInstruction: {
        parts: [{ text: recite ? RECITE_PROMPT : SYSTEM_PROMPT }]
      },
      inputAudioTranscription: {},
      /*
       * **ولا تُقسَّم تلاوةُ الطالب أدواراً.**
       *
       * الأصلُ في الواجهة الحيّة كشفُ النشاط تلقائياً: يسكت المتكلّمُ
       * لحظةً فيُعَدُّ دورُه منتهياً، فيردّ النموذج. وذاك صوابٌ في
       * محادثةٍ وخطأٌ في تلاوة: من وقف على رأس آيةٍ ثم ابتدأ التي
       * بعدها لم ينتهِ كلامُه، والوقفُ من التلاوة لا انقطاعٌ منها.
       *
       * فالأدوارُ تتوالى، والنموذجُ يُولّد بينها، وما يصل في أثناء
       * توليده قد لا يُفرَّغ — وذلك المشتبَهُ به في أنّ كلماتٍ قرأها
       * رأفتُ حُسبت متروكةً، وكنّ **متجاوراتٍ** بعد وقفٍ.
       *
       * فيُعطَّل الكشفُ التلقائيُّ في التسميع، ويتولّى التطبيقُ حدَّ
       * النشاط بنفسه: `activityStart` عند بدء التلاوة و`activityEnd`
       * عند «انتهيتُ» — فتكون التلاوةُ كلُّها دوراً واحداً لا يُقطَع.
       * (`audioStreamEnd` لا يُرسَل في هذا الوضع بنصّ الوثيقة.)
       *
       * وأما المحادثةُ فالكشفُ التلقائيُّ عينُ المطلوب فيها: بغيره لا
       * يعرف المساعدُ متى يردّ.
       */
      ...(recite
        ? { realtimeInputConfig: { automaticActivityDetection: { disabled: true } } }
        : {}),
      // نصُّ ما يقوله المساعد — تُعرَض به الترجمةُ تحت الموجة في المحادثة
      ...(recite ? {} : { outputAudioTranscription: {} })
    }
  };
}

/**
 * عيّناتُ الصوت من إطار `realtimeInput` — أو فراغٌ إن لم يكن فيه صوت.
 *
 * **ولا يُفكَّك JSON لكلّ قطعة**: القِطَعُ تأتي عشرَ مرّاتٍ في الثانية
 * لكلّ جلسة، وما نريده منها حقلٌ واحد. فيُقتَطَع بمطابقةٍ على النصّ،
 * وما لم يُطابِقْ فليس قطعةَ صوتٍ أصلاً.
 *
 * @param {Buffer|string} data
 * @returns {Buffer}
 */
function pcmOf(data) {
  const text = String(data);
  const at = text.indexOf('"data"');
  if (at < 0) return Buffer.alloc(0);
  const match = /"data"\s*:\s*"([A-Za-z0-9+/=]*)"/.exec(text.slice(at));
  if (!match || !match[1]) return Buffer.alloc(0);
  return Buffer.from(match[1], 'base64');
}

/**
 * ماذا يُفعَل بإطارٍ جاء من تطبيق الطالب في وضع التسميع؟
 *
 * **ولِمَ يُفحَص أصلاً؟** لأنّ الجسرَ هو الذي عطّل الكشفَ التلقائيَّ عن
 * النشاط، فصار هو المسؤولَ عن حدَّي الدور. وتطبيقُ الطالب في جهازه قد
 * يكون نسخةً قديمةً لا تعرف `activityEnd` وتقول `audioStreamEnd` كما
 * كانت تقول دائماً — **وقد جرى ذلك فعلاً**: نُشر الخادمُ وحدَه فصارت
 * تلاوةُ رأفتَ لا تصل منها كلمة، إذ لا نشاطَ فُتح ولا أُغلق.
 *
 * فلا يُشترَط في العميل أن يعرف شيئاً: الجسرُ يفتح النشاطَ بنفسه،
 * ويترجم `audioStreamEnd` إلى `activityEnd`، ويُسقط `activityStart`
 * إن جاء من نسخةٍ تعرفه لئلّا يُفتَح نشاطٌ مرّتين.
 *
 * ولا يُفكَّك JSON لكلّ إطار: قِطَعُ الصوت كبيرةٌ وتأتي عشراتِ المرّات
 * في الثانية. والإشاراتُ كلُّها إطاراتٌ صغيرة، فيُكتفى بفحص الصغير.
 *
 * @param {Buffer|ArrayBuffer|string} data
 * @param {boolean} isBinary
 * @returns {'pass'|'drop'|'end'|'expect'|'segment'}
 */
function reciteFrame(data, isBinary) {
  if (isBinary) return 'pass';
  // إطارُ المقطع المختار يخصّ الجسرَ ولا يُرفَع إلى Google. وقد يبلغ
  // عشرين آيةً فلا يُقاس بالحجم: يُعرَف بأوّل حروفه.
  const head = String(data).slice(0, 32);
  if (head.startsWith('{"sh5e"')) {
    return head.includes('"segment"') ? 'segment' : 'expect';
  }
  const size = data && data.length;
  // ٥١٢ بايتاً تسعُ كلَّ إشارةٍ معروفةٍ ولا تسعُ قطعةَ صوت
  if (!(size > 0 && size < 512)) return 'pass';
  const text = String(data);
  if (text.includes('audioStreamEnd')) return 'end';
  if (text.includes('activityStart')) return 'drop';
  return 'pass';
}

/**
 * التحقّق من الرمز والإذن قبل فتح القناة.
 *
 * ويُقرأ المستخدمُ من القاعدة لا من الرمز وحده — كما في `requireAiAccess`
 * سواءً بسواء: الرمزُ يعيش ربع ساعة والرصيد يُنقَص في الأثناء.
 */
async function authorize(token, activeProfileId = null) {
  if (!token) return { ok: false, code: 'unauthorized' };
  let payload;
  try {
    // تقييدُ الخوارزمية: لا يُقبَل رمزٌ يُملي على المتحقّق كيف يتحقّق
    payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ['HS256']
    });
  } catch (_) {
    return { ok: false, code: 'unauthorized' };
  }
  // الرصيدُ يخصّ الملفَّ النشط لا مالكَ الحساب — كما في مسار HTTP
  const target = await resolveActiveProfile(payload.id, activeProfileId);
  return checkEntitlement(target);
}

/**
 * كلَّ نصف دقيقةٍ تُحاسَب الجلسةُ على ما مضى منها ويُعاد فحصُ الإذن.
 *
 * **ولا يكفي أن يُحاسَب عند الإغلاق.** الجلسةُ تُنفق من حساب Gemini في
 * كل ثانية، فمن عنده دقيقةٌ واحدة يفتح القناةَ ويتركها الليلَ كلَّه:
 * يُخصَم منه ما عنده — دقيقة — ويُنفَق علينا ما لا يُخصَم. والإذنُ
 * كذلك يُفحَص مرّةً عند الفتح، فمن انقضى اشتراكُه في الأثناء بقي.
 * فيُقطَع الأمران معاً: يُخصَم على دفعاتٍ ويُغلَق حين ينفد.
 */
const TICK_SECONDS = 30;

/**
 * وسقفٌ للجلسة مهما كان صاحبُها مشتركاً.
 *
 * فالمشترك لا يُخصَم منه شيء، فليس في رصيده ما يقطع جلستَه — وقناةٌ
 * نُسيت مفتوحةً في جيبٍ تُنفق كما تُنفق قناةٌ يتكلّم فيها صاحبُها.
 */
const maxSessionSeconds = () =>
  envInt('GEMINI_MAX_SESSION_MINUTES', 60) * 60;

/**
 * سقفٌ عامّ لعدد الجلسات المفتوحة في الخادم كلِّه.
 *
 * وقيدُ «جلسةٍ لكل عضو» يمنع الواحدَ أن يُكثر، ولا يمنع الكثيرين. وكلُّ
 * جلسةٍ وصلةٌ حقيقية إلى Gemini تُنفق مالاً — فعطبٌ في تسجيل الحسابات أو
 * حملةٌ على الرموز يصير فاتورةً لا سقفَ لها. وهذا يجعلها فاتورةً معلومة:
 * من جاء بعد السقف يُقال له «عُدْ بعد قليل» ولا يُفتَح له.
 *
 * **وهو سقفُ العملية الواحدة لا سقفُ المنصّة.** الجلساتُ في خريطةٍ في
 * الذاكرة، وكذلك عدّادُ الطَّرقات وقيدُ «جلسةٍ لكل عضو». فإن وُزّع
 * الخادمُ يوماً على أكثر من عملية صار كلُّ واحدةٍ تحرس نفسَها وحدها:
 * خمسون تصير خمسين في كلٍّ، والعضوُ يفتح جلسةً في كلِّ واحدة. وعلاجُه
 * حينئذٍ نقلُ الثلاثة إلى مخزنٍ مشترك — يُذكَر هنا كي لا يُكتشَف
 * بالفاتورة.
 */
const maxLiveSessions = () => envInt('GEMINI_MAX_LIVE_SESSIONS', 50);

/**
 * حارسُ الطَّرق على الباب.
 *
 * والمصافحةُ لا تمرّ بـExpress أصلاً — الخادمُ مركّبٌ على HTTP الخام —
 * فحدُّ الطلبات في `server.js` لا يحرسها. وكلُّ محاولةٍ رحلةٌ إلى
 * القاعدة في `checkEntitlement`، فرمزٌ واحدٌ صالحٌ يفتح ويغلق ألفَ مرّةٍ
 * في الدقيقة يُتعب القاعدةَ بلا أن يتكلّم.
 */
const KNOCK_WINDOW_MS = 60 * 1000;
const KNOCK_LIMIT = 20;

/**
 * عنوانُ الطالب الحقيقيّ — **من يمين السلسلة لا يسارها**.
 *
 * و`X-Forwarded-For` سلسلةٌ يُلحِق كلُّ وسيطٍ عنوانَ من كلّمه في آخرها.
 * فأوّلُها هو ما قاله **العميل**، وآخرُها ما كتبه **وسيطُنا** — والعميلُ
 * يكتب في الترويسة ما شاء. فمن أخذ أوّلها أخذ ما اختاره الخصم: يبعث في
 * كل مصافحةٍ عنواناً جديداً فلا يبلغ الحدَّ أبداً، أو يبعث عنوانَ غيره
 * فيُحرَم ذاك.
 *
 * و`app.set('trust proxy', 1)` في `server.js` تعني وسيطاً واحداً موثوقاً،
 * و`proxy-addr` تأخذ عندها آخرَ ما في السلسلة. فهذا يوافقها — ولا يُقرَأ
 * شيءٌ منها أصلاً إن لم يُضبَط `TRUST_PROXY`، إذ لا وسيطَ يكتبها حينئذ.
 */
function clientIp(req) {
  const direct = req.socket?.remoteAddress || 'unknown';
  if (process.env.TRUST_PROXY !== 'true') return direct;

  const chain = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  return chain.length > 0 ? chain[chain.length - 1] : direct;
}

function tooManyKnocks(knocks, ip, now = Date.now()) {
  // تنظيفٌ كسولٌ في كل طرقة: بلا هذا تنمو الخريطةُ بعدد من زار
  for (const [key, times] of knocks) {
    const kept = times.filter((t) => now - t < KNOCK_WINDOW_MS);
    if (kept.length === 0) knocks.delete(key);
    else knocks.set(key, kept);
  }

  const times = knocks.get(ip) || [];
  if (times.length >= KNOCK_LIMIT) return true;
  times.push(now);
  knocks.set(ip, times);
  return false;
}

/**
 * حجزُ الجلسة الوحيدة لهذا العضو: تُغلَق السابقةُ وتحلّ هذه محلَّها.
 *
 * **ولا بدّ أن تبقى هذه الدالّةُ متزامنةً — وذاك كلُّ أمانها.** فقراءةُ
 * الخريطة والكتابةُ فيها تجريان في دورةٍ واحدة من حلقة الأحداث، وNode
 * لا يقطعها. فمصافحتان لعضوٍ واحدٍ تصلان معاً: تُتمّ الأولى حجزَها قبل
 * أن تبدأ الثانية، فتجدها الثانيةُ وتُغلقها وتحلّ محلَّها.
 *
 * ولو أُقحم `await` بينهما لَانكسر هذا: تمرّ الاثنتان فلا ترى إحداهما
 * الأخرى، فتُكتَب الثانيةُ فوق الأولى — وتبقى الأولى قناةً حيّةً إلى
 * Gemini **تُنفق** ولا أحدَ يعرف بها، إذ خرجت من الخريطة فلا تُغلقها
 * مصافحةٌ تالية. ولذلك أُفردت: ما لا `await` فيه لا يُقطَع.
 *
 * **وفحصُ السقف معها لا قبلها.** كان خارجَها فوقها، وكان يصحّ — لا
 * انتظارَ بينهما — ولكنه كان يصحّ بالموضع كما كان الحجزُ قبل إفراده.
 * فجُمعا: القرارُ والحجزُ وحدةٌ واحدة لا تُقطَع، فلا يتجاوز العددُ سقفَه
 * ولو تزاحمت المصافحات.
 *
 * @returns {boolean} أحُجزت؟ فإن لم تُحجَز فالسقفُ بلغ مبلغه
 */
function claimSession(live, key, client, capacity = Infinity) {
  // ولا يُحسَب على من له جلسةٌ قائمة: هذه تحلّ محلَّها فلا تزيد العدد
  if (!live.has(key) && live.size >= capacity) return false;

  const previous = live.get(key);
  if (previous && previous !== client) {
    try {
      say(previous, 'denied', { code: 'replaced' });
      previous.close(4002, 'replaced');
    } catch (_) { /* أُغلقت قبلُ */ }
  }
  live.set(key, client);
  return true;
}

/**
 * رسالةٌ من الجسر إلى العميل — **موسومةٌ بـ`bridge`**.
 *
 * وتمرّ في القناة نفسِها التي تمرّ فيها إطاراتُ Gemini، فلا بدّ من
 * فاصلٍ بينهما. وكان الفاصلُ وجودَ حقل `type`: ما فيه `type` فمن
 * الجسر. وذاك اتّكالٌ على أن Google لن تُضيف هذا الاسمَ إلى صيغتها —
 * ولو أضافته لَابتلع العميلُ إطاراتِها في معالج الجسر فسكت الصوتُ بلا
 * خطأٍ ولا سبب.
 *
 * فصار الفاصلُ اسماً نملكه نحن. والطرفان يُنشَران معاً فلا مسألةَ
 * توافقٍ بينهما.
 */
const say = (socket, type, data = {}) => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ bridge: true, type, ...data }));
  }
};

/**
 * ربطُ خادم الصوت بخادم HTTP القائم.
 *
 * @param {import('http').Server} server
 */
function attachGeminiBridge(server, options = {}) {
  if (!process.env.GEMINI_API_KEY) {
    logger.warn('Gemini live bridge disabled — GEMINI_API_KEY is not set');
    return null;
  }

  /**
   * عنوانُ Gemini ونبضةُ المحاسبة — يُحقنان ولا يُقرآن من البيئة وحدها.
   *
   * وهذا ما يجعل حلقةَ المحاسبة قابلةً للاختبار: يُنصَب خادمُ WebSocket
   * محلّيٌّ مكانَ Gemini، وتُقصَّر النبضةُ إلى جزءٍ من الثانية، فيُرى
   * الخصمُ يقع والقناةُ تُقطَع عند النفاد. وهي أكثفُ ما في هذا الملفّ
   * وأمسُّه بالمال، وكانت بلا اختبارٍ بحجّة أنه «لا مفتاحَ هنا» — ولا
   * يلزمها مفتاح.
   *
   * و`server.js` تُناديها بلا خيارات، فتعمل من البيئة كما كانت.
   */
  const upstreamUrl = options.url || geminiUrl;
  const tickMs = (options.tickSeconds || TICK_SECONDS) * 1000;

  /**
   * سقفُ الإطار الواحد.
   *
   * قطعةُ الصوت عُشرُ ثانيةٍ بترميز base64: نحوُ أربعةِ كيلوبايت. ومئتان
   * وستّةٌ وخمسون سعةٌ واسعة لها. وبلا سقفٍ يبقى سقفُ `ws` مئةَ ميغابايت،
   * فيرسل عميلٌ معطوبٌ أو معبوثٌ به إطاراتٍ ضخمةً متتابعة تُملأ بها
   * ذاكرةُ الخادم قبل أن تُقرأ.
   */
  const wss = new WebSocket.Server({
    server,
    path: '/ws/ai/live',
    maxPayload: 256 * 1024
  });

  /**
   * جلسةٌ واحدة لكل عضو.
   *
   * ورمزٌ واحدٌ يفتح قنواتٍ بعددِ ما يُفتَح من نوافذ، وكلُّ قناةٍ تفتح
   * وصلةً إلى Gemini تُنفق — والرصيدُ يُخصَم من موضعٍ واحد. وتُغلَق
   * القديمةُ لا تُردّ الجديدة: من انتقل إلى جهازٍ آخر يريد أن يتكلّم
   * فيه، لا أن يُقال له «أنت متّصلٌ في مكانٍ آخر» وهو لا يدري أين.
   */
  const live = new Map();

  /** آخرُ الطَّرقات لكل عنوان — يُحرَس بها البابُ من الإلحاح */
  const knocks = new Map();

  /**
   * كلُّ ما يُرمى في فتح القناة يُلتقَط هنا.
   *
   * **ولولا هذا لَأسقط اتصالٌ واحدٌ الخادمَ كلَّه.** المستمعُ دالّةٌ
   * غيرُ متزامنة، و`ws` لا ينتظر ما تُرجعه — فرفضُها يصير
   * `unhandledRejection`، و`server.js` يقتل العمليةَ عنده. فاختلاجةٌ
   * في قاعدة البيانات في أثناء فتح قناةِ صوتٍ واحدة تُنزل التطبيقَ عن
   * كل مستخدميه. والمقاسُ ليس مقاسَ عطبٍ في مسار: مسارُ HTTP يردّ
   * ٥٠٠ لصاحبه ويمضي، وهذا يُغلق البابَ على الناس جميعاً.
   */
  /**
   * خادمٌ بلا مستمعِ خطأ يرمي ما يصله من أخطاءِ المقابس.
   *
   * و`server.js` يقتل العمليةَ عند `uncaughtException`.
   */
  wss.on('error', (error) =>
    logger.error('Gemini bridge server error', { error: scrub(error.message) }));

  wss.on('connection', (client, req) => {
    /**
     * مستمعُ الخطأ **أوّلَ شيءٍ وقبل كل انتظار**.
     *
     * ومقبسُ `ws` باعثُ أحداث: إن بعث `error` ولا مستمعَ له رمى — لا
     * رفضاً يُلتقَط بـ`catch`، بل استثناءً متزامناً يصعد إلى
     * `uncaughtException`، و`server.js` يقتل العمليةَ عنده.
     *
     * ونافذةُ الخطر هي انتظارُ `authorize`: رحلةٌ إلى قاعدة البيانات
     * لها زمن. فمن فتح قناةً ثم قطعها في أثنائها — وذاك ما يفعله
     * الهاتفُ حين ينقطع اتصالُه — أسقط الخادمَ على الناس جميعاً. ولا
     * يلزمه رصيدٌ ولا اشتراك، فالقطعُ يقع قبل أن يُعرَف من هو.
     *
     * ويُسجَّل هنا ولا يُغلَق شيء: `openSession` تُركّب مستمعاً ثانياً
     * يتولّى التسويةَ والإغلاق، والمستمعان يعملان معاً.
     */
    client.on('error', (error) =>
      logger.warn('Gemini client socket error', { error: scrub(error.message) }));

    openSession(client, req, live).catch((error) => {
      logger.error('Gemini connection failed', { error: scrub(error.message) });
      try {
        say(client, 'error', { message: 'تعذّر فتح الجلسة' });
        client.close(1011, 'internal');
      } catch (_) { /* أُغلقت قبلُ */ }
    });
  });

  // تصريحُ دالّةٍ لا ثابتاً: يُرفَع إلى أوّل النطاق، فيصحّ تسجيلُ
  // المستمع أعلاه قبل تعريفها
  async function openSession(client, req, live) {
    const url = new URL(req.url, 'http://localhost');

    const ip = clientIp(req);
    if (tooManyKnocks(knocks, ip)) {
      say(client, 'denied', { code: 'rate_limited' });
      client.close(4003, 'rate_limited');
      return;
    }

    /**
     * الرمزُ من الترويسة وحدها.
     *
     * وكان يُقبَل من المسار أيضاً احتياطاً لعميل ويبٍ لم يأتِ بعد —
     * والمتصفّح لا يستطيع وضعَ ترويسةٍ على WebSocket. ثم تركتُه: ما في
     * المسار يُكتب في سجلّ الوصول كما هو (صيغةُ nginx المعتادة تكتب
     * العنوان كلَّه)، فيبقى رمزُ دخولٍ حيٌّ مكتوباً في ملفٍّ نصّي — خطرٌ
     * قائمٌ اليوم في مقابل راحةٍ لا تُطلَب اليوم.
     *
     * فإذا جاء الويب فلا يُعَد الرمزُ الأصليّ إلى المسار: تُصرَف تذكرةٌ
     * قصيرةُ العمر لا تصلح إلا لفتح قناةٍ واحدة.
     */
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ')
      ? header.slice(7).trim()
      : null;

    const auth = await authorize(token, req.headers['x-active-profile']);

    /**
     * أما زال المقبسُ مفتوحاً بعد رحلة القاعدة؟
     *
     * ومستمعُ `close` لا يُركَّب إلا بعد قليل، وباعثُ الأحداث لا يُعيد
     * ما بعثه قبل أن يُستمَع إليه: فمن أغلق قناتَه في أثناء `authorize`
     * ضاع خبرُ إغلاقه. ثم نمضي فنفتح له وصلةً إلى Gemini **تُنفق
     * وتُحاسَب** على مقبسٍ ميّت لا يبعث بعدها شيئاً يُغلقها — فتبقى
     * إلى سقف الساعة أو نفاد الرصيد. وإن عاد صاحبُها في الأثناء
     * فُتحت له أخرى، فحُوسب على الزمن نفسِه مرّتين.
     *
     * والفحصُ هنا لا قبلَ الانتظار: هنا يقع الضرر.
     */
    if (client.readyState !== WebSocket.OPEN) {
      logger.info('Gemini client vanished during authorize');
      return;
    }

    if (!auth.ok) {
      say(client, 'denied', { code: auth.code });
      client.close(4001, auth.code);
      return;
    }

    const { user, access } = auth;
    const key = String(user._id);

    // الحجزُ بعد الإذن ليُعرَف من يُردّ، وقبل فتح الوصلة إلى Gemini
    // لأنها هي التي تُنفق
    if (!claimSession(live, key, client, maxLiveSessions())) {
      logger.warn('Gemini live sessions at capacity', { open: live.size });
      say(client, 'denied', { code: 'busy' });
      client.close(4004, 'busy');
      return;
    }

    const mode = url.searchParams.get('mode') === 'recite' ? 'recite' : 'talk';
    /**
     * ولا يبدأ العدّادُ إلا حين تُفتح وصلةُ Gemini فعلاً.
     *
     * وكان يبدأ عند قبول المصافحة — قبل أن تُبنى الوصلةُ أصلاً — فيدفع
     * الطالبُ ثمنَ مصافحةٍ بطيئة، ويدفع ثمنَ وصلةٍ **لم تُفتح قطّ** إن
     * تعثّرت: `finish` تُسوّي ما مضى ولو لم يُقدَّم له شيء. وهي ثوانٍ
     * قليلة، ولكنّها ثوانٍ لا مقابلَ لها — والحسابُ حسابٌ.
     */
    let startedAt = null;
    let settledAt = null;
    let upstream = null;
    let closed = false;
    // أردَّت Gemini شيئاً قطُّ؟ به يُفرَّق الرفضُ من الانتهاء السويّ
    let answered = false;
    let meter = null;
    let subscribed = access.subscribed === true;
    /** آخرُ سببٍ قالته القاعدة — به يُقال للطالب لماذا انقطع */
    let lastReason = null;

    /**
     * محاسبةُ ما مضى منذ آخر تسوية.
     *
     * والكسرُ لا يضيع ولا يُحسَب مرّتين: يُخصَم عددٌ صحيحٌ من الثواني
     * ويتقدّم `settledAt` بقدره لا إلى الآن — فيبقى ما دونه للتسوية
     * التالية. ولولا ذلك لَخسر الطالبُ في كل تسويةٍ كسراً، أو خسرناه.
     */
    const settle = async () => {
      // ما لم يبدأ العدّادُ فلا شيءَ يُحاسَب: الوصلةُ لم تُفتح بعد
      if (settledAt === null) return true;
      const seconds = Math.floor((Date.now() - settledAt) / 1000);
      if (seconds <= 0) return true;
      settledAt += seconds * 1000;

      const after = await chargeSeconds(user._id, seconds, subscribed, mode);
      // الاشتراكُ قد ينقضي في أثناء الجلسة، فيُعاد النظرُ فيه لا يُؤخذ
      // من لحظة الفتح
      subscribed = after.subscribed === true;
      lastReason = after.reason;
      return after.allowed === true;
    };

    /** الإغلاق مرّةً واحدة مهما تعدّدت أسبابُه، والتسويةُ الأخيرة فيه */
    const finish = async (reason) => {
      if (closed) return;
      closed = true;
      if (meter) clearInterval(meter);
      haraka?.close();
      // لا تُحذَف إلا إن كانت هي هذه: جلسةٌ أحدثُ حلّت محلَّها، وحذفُها
      // هنا يترك الجديدةَ بلا قيدٍ فتُفتح ثالثةٌ إلى جانبها
      if (live.get(key) === client) live.delete(key);
      const seconds = startedAt === null ? 0 : (Date.now() - startedAt) / 1000;
      try {
        await settle();
      } catch (error) {
        logger.error('Gemini session charge failed', {
          user: String(user._id), error: scrub(error.message)
        });
      }
      try { upstream?.close(); } catch (_) { /* أُغلق قبلُ */ }
      try { client.close(); } catch (_) { /* أُغلق قبلُ */ }
      logger.info('Gemini session ended', {
        user: String(user._id),
        seconds: Math.round(seconds),
        mode,
        reason
      });
    };

    /**
     * الإغلاقُ من مستمعٍ لا يُنتظَر جوابُه.
     *
     * ومستمعاتُ `close` و`error` لا تنتظر ما يُرجَع لها، فرفضٌ من
     * `finish` فيها يصير `unhandledRejection` — و`server.js` يقتل
     * العمليةَ عنده. فيُلتقَط هنا ويُسجَّل ولا يُترك يصعد.
     */
    const bye = (reason) => {
      finish(reason).catch((error) =>
        logger.error('Gemini session finish failed', {
          user: String(user._id), reason, error: scrub(error.message)
        })
      );
    };

    /**
     * عدّادُ الجلسة: يُحاسب ويُغلق عند النفاد أو عند بلوغ السقف.
     *
     * ويُقطَع الصوتُ بكلمةٍ تُقال لا بصمت: `denied` تصل العميلَ فيفتح
     * شاشةَ الشحن، ولولاها لَانقطع المساعدُ في منتصف جملته بلا سبب.
     */
    meter = setInterval(async () => {
      if (closed) return;
      try {
        if (startedAt !== null
            && (Date.now() - startedAt) / 1000 >= maxSessionSeconds()) {
          say(client, 'denied', { code: 'session_limit' });
          await finish('session_limit');
          return;
        }
        const allowed = await settle();
        if (!allowed) {
          /**
           * السببُ كما هو، بتصحيحٍ واحد.
           *
           * `aiAccess` لا تعرف إلا ثلاثةً: `ok` و`expired` و`no_access`.
           * و`no_access` معناها «لا اشتراكَ ولا رصيد» — وهي في أوّل
           * الطريق كلامٌ صحيح، وفي وسط الجلسة كلامٌ مضلّل: هذا رجلٌ
           * **كان** له رصيدٌ قبل نصف دقيقة وأنفقه الآن. فيُقال له «نفد
           * رصيدك» لا «هذه ميزةٌ مدفوعة»، وهو أدرى بأنها مدفوعة.
           *
           * وأما `expired` فتمضي كما هي: انقضاءُ المدّة خبرٌ آخر،
           * وعلاجُه التجديدُ لا الشحن.
           */
          const code = lastReason === 'expired' ? 'expired' : 'insufficient';
          say(client, 'denied', { code });
          await finish('credit_exhausted');
        }
      } catch (error) {
        logger.error('Gemini session meter failed', {
          user: String(user._id), error: scrub(error.message)
        });
      }
    }, tickMs);
    meter.unref?.();

    try {
      // وسقفُ الإطار على الصاعدة كما على النازلة: Gemini مأمونٌ،
      // ولكنّ التناظرَ أرخصُ من الثقة
      upstream = new WebSocket(upstreamUrl(), { maxPayload: 256 * 1024 });
    } catch (error) {
      logger.error('Gemini connect failed', { error: scrub(error.message) });
      say(client, 'error', { message: 'تعذّر الاتصال بالمساعد' });
      await finish('upstream_failed');
      return;
    }

    upstream.on('open', () => {
      // هنا يبدأ ما يُحاسَب عليه: قبل هذه اللحظة لم يُفتَح شيء
      startedAt = Date.now();
      settledAt = startedAt;

      // الإعداد أوّلَ ما يُرسَل: النموذجُ وصوتُه ووصفُ دوره
      upstream.send(JSON.stringify(buildSetup(mode)));
      // وفي التسميع يُفتَح النشاطُ هنا لا في الجهاز: الكشفُ التلقائيُّ
      // معطَّلٌ في الإعداد، فلو لم يُفتَح لَمضى صوتُ الطالب كلُّه خارجَ
      // دورٍ فلا يُفرَّغ منه حرف.
      if (mode === 'recite') {
        upstream.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
      }
      say(client, 'ready', { mode });
    });

    /**
     * مُقرئُ هذه الجلسة — يُنشَأ حين يُرسِل التطبيقُ المقطعَ المختار.
     *
     * ولا يكون في المحادثة: هي كلامٌ لا تسميع، ولا مقطعَ يُقابَل به.
     */
    let corrector = null;

    /**
     * سامعُ الحركة — ويُنشَأ مع المقطع إن كانت خدمةُ التجويد مضبوطة.
     *
     * **والحركةُ لا تُرى في نصٍّ بلا تشكيل**، فلا سبيل إليها من
     * التفريغ. فيُرسَل الصوتُ نفسُه إلى `quran-muaalem` عند كلّ وقفة
     * (انظر `liveHaraka`). وإن لم يُضبَط `MUAALEM_URL` بقي البابُ
     * كما كان: مقاطعةٌ على الكلمات وحدَها، ولا شيءَ ينكسر.
     */
    let haraka = null;

    /**
     * ما سمعه النموذجُ من الطالب يُعرَض على المُقرئ قبل أن يُنسى.
     *
     * ولا يُفكَّك JSON إلا في التسميع ومع وجود مقطع: ردُّ المحادثة
     * صوتٌ في قاعدة ٦٤ يأتي عشراتِ المرّات في الثانية، وتفكيكُه عبثٌ
     * يُثقل الخادمَ بلا فائدة. وردُّ التسميع نصٌّ صغير.
     */
    function watch(data, isBinary) {
      if (!corrector || isBinary) return;
      if (!(data && data.length > 0 && data.length < 8192)) return;

      let frame;
      try {
        frame = JSON.parse(String(data));
      } catch (_) {
        return;
      }
      /*
       * **وللتفريغ قناتان لا واحدة**، وهذا ما أعطب التسميعَ من قبل:
       * نموذجُ المحادثة يترجم ما يدخل في `inputTranscription`، وأمّا
       * نموذجُ التفريغ فالتفريغُ **هو ردُّه** فيصل في
       * `modelTurn.parts[].text`. فمن قرأ واحدةً وحدَها لم يسمع شيئاً.
       *
       * ولا تُجمعان لو جاءتا معاً: تُقرأ ترجمةُ الإدخال، وإلّا فالردّ
       * — وإلّا حُسبت الكلمةُ مرّتين فصارت «زائدة» لا وجودَ لها.
       */
      const content = frame && frame.serverContent;
      if (!content) return;

      /*
       * **وانتهاءُ الدور فراغٌ يُفصَل به.**
       *
       * نصُّ كلِّ دورٍ يصل وحدَه، وكاشفُ الخطأ يحجز آخرَ كلمةٍ لم تنتهِ
       * بفراغ (انظر `tail` في `liveCorrector`) — فتلتصق آخرُ كلمةٍ من
       * هذا الدور بأوّل كلمةٍ من الذي يليه: «الرحيمالكوثر». وتلك
       * كلمةٌ لا وجودَ لها تُحسَب خطأين: متروكةً وزائدة، وتُزحزح
       * الموضعَ كلَّه فيضيع التتبّع.
       */
      const ends = content.generationComplete === true
        || content.turnComplete === true;

      let text = content.inputTranscription && content.inputTranscription.text;
      if (typeof text !== 'string' || text.length === 0) {
        const parts = content.modelTurn && content.modelTurn.parts;
        text = Array.isArray(parts)
          ? parts.map((p) => (typeof p.text === 'string' ? p.text : '')).join('')
          : '';
      }
      if (typeof text !== 'string' || text.length === 0) {
        if (!ends) return;
        text = '';
      }

      let found;
      try {
        found = corrector.feed(ends ? `${text} ` : text);
      } catch (error) {
        // كاشفُ الخطأ لا يُسقِط جلسةً: التسميعُ يمضي والنتيجةُ تُحسَب
        // في آخره كما كانت تُحسَب قبل أن يوجد هذا الباب أصلاً
        logger.error('live corrector failed', { error: scrub(error.message) });
        corrector = null;
        return;
      }

      for (const one of found) {
        say(client, 'correct', {
          kind: one.type,
          index: one.index,
          expected: one.expected,
          said: one.said,
          position: corrector.position,
          total: corrector.total
        });
      }
    }

    /**
     * ما يأتي من Gemini يمضي إلى العميل **بنوع إطاره كما جاء**.
     *
     * ولا يُكتفى بـ`client.send(data)`: ما يصل من `ws` كائنُ Buffer ولو
     * كان الإطارُ نصّياً، فيُرسَل ثنائياً — وGemini كلُّه إطاراتٌ نصّية
     * فيها JSON. فيرى العميلُ إطاراتِ الجسر نصّاً وإطاراتِ Gemini
     * ثنائياً، وهو فرقٌ لا معنى له يُحمَّل كلَّ عميلٍ عبءَ تسويته.
     */
    upstream.on('message', (data, isBinary) => {
      answered = true;
      if (client.readyState === WebSocket.OPEN) {
        client.send(data, { binary: isBinary });
      }
      watch(data, isBinary);
    });

    upstream.on('error', (error) => {
      logger.error('Gemini upstream error', { error: scrub(error.message) });
      say(client, 'error', { message: 'انقطع الاتصال بالمساعد' });
      bye('upstream_error');
    });

    /**
     * **وإغلاقُ Gemini لا يمرُّ صامتاً.**
     *
     * كان يُغلَق مقبسُ الطالب بلا كلمة، فإذا رفضت Gemini الإعدادَ —
     * اسمُ نموذجٍ لا وجودَ له، أو مفتاحٌ لا يُجيز — رأى الطالبُ جلسةً
     * تُفتَح وتُغلَق و«تم حفظُ التسجيل» ولا شيءَ غير ذلك، ولا يدري
     * أعطلٌ هو أم هو أخطأ. والرمزُ والسببُ يُكتبان في السجلّ ليعرفهما
     * صاحبُ الخادم، ويُقال للطالب إنّ العطل ليس منه.
     */
    upstream.on('close', (code, reasonBuf) => {
      const reason = scrub(String(reasonBuf || '')).slice(0, 200);
      // ١٠٠٠ إغلاقٌ سويّ، وما قبل أوّل ردٍّ من Gemini رفضٌ للإعداد
      const rejected = code !== 1000 && !answered;
      if (rejected) {
        logger.error('Gemini upstream rejected the session', {
          user: String(user._id), mode, code, reason, model: MODEL(mode)
        });
        say(client, 'error', {
          message: 'تعذّر بدءُ الجلسة — العطلُ من الخدمة لا منك'
        });
      } else {
        logger.info('Gemini upstream closed', { code, reason });
      }
      bye('upstream_closed');
    });

    /**
     * صوتُ الطالب يمضي إلى Gemini.
     *
     * **والمقاطعة تمرّ كما هي**: من تكلّم والمساعدُ يتكلّم يجب أن يسكت
     * المساعد — وذاك سلوكُ المعلّم. والواجهةُ الحيّة تفعله من تلقائها
     * حين يصلها صوتٌ، فلا يُحبَس عنها شيء.
     */
    client.on('message', (data, isBinary) => {
      if (upstream.readyState !== WebSocket.OPEN) return;
      if (mode === 'recite') {
        const what = reciteFrame(data, isBinary);
        if (what === 'drop') return;
        if (what === 'segment') {
          /*
           * **وقفةُ الطالب تُنهي دوراً وتبدأ آخر.**
           *
           * ولولا هذا لَما وصل من التفريغ حرفٌ قبل «انتهيتُ»: نموذجُ
           * التفريغ يُخرج ما عنده عند انتهاء الدور لا في أثنائه،
           * والكشفُ التلقائيُّ معطَّلٌ هنا، فكانت التلاوةُ كلُّها
           * دوراً واحداً — فيرى الطالبُ «…» في شريط «أسمعك» حتى
           * ينتهي، **ولا يملك المُقرئُ أن يقاطع لأنه لا يسمع شيئاً
           * بعد.**
           *
           * والتطبيقُ هو الذي يقيس الوقفة (RMS عنده أصلاً)، والجسرُ
           * يترجمها إلى حدَّي دور. وهما يُرسَلان متتابعين بلا فاصلٍ
           * لئلّا يقع صوتٌ خارج دور.
           */
          upstream.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
          upstream.send(JSON.stringify({
            realtimeInput: { activityStart: {} }
          }));
          // ووقفتُه حدُّ مقطعٍ للحركة كما هي حدُّ دورٍ للتفريغ: هما
          // موضعٌ واحد، فلا يُقاس مرّتين
          haraka?.cut();
          return;
        }
        if (what === 'expect') {
          /*
           * المقطعُ الذي اختاره الطالب، يُرسَل مرّةً عند البدء.
           *
           * وبه وحده يصير الجسرُ مُقرئاً: من لا يعرف ما ينبغي أن
           * يُتلى لا يملك أن يقاطع. وهو يبقى هنا ولا يُرفَع إلى
           * Google: الحكمُ حسابٌ قاطعٌ عندنا لا ظنُّ نموذج.
           */
          try {
            const sent = JSON.parse(String(data));
            corrector = sent.text ? createCorrector(String(sent.text)) : null;
          } catch (_) {
            corrector = null;
          }
          haraka?.close();
          haraka = corrector && muaalem.configured()
            ? createHarakaWatcher({
              analyze: (input) => muaalem.correctRecitation(input),
              onError: (one) => say(client, 'correct', {
                kind: 'haraka',
                index: corrector ? corrector.position : 0,
                expected: one.expected,
                said: one.said,
                word: one.word,
                rule: one.rule,
                position: corrector ? corrector.position : 0,
                total: corrector ? corrector.total : 0
              }),
              // وسقوطُ التحليل لا يُقطَع به تسميعٌ ولا يُقال للطالب:
              // المقاطعةُ على الكلمات ماضيةٌ، وهذه زيادةٌ عليها
              onFail: (error) => logger.warn('live haraka failed', {
                error: scrub(error.message)
              })
            })
            : null;
          // ويُقال للتطبيق إنّ المقطعَ وصل: من رأى «المُقرئ يتابعك»
          // عرف أنه يُسمَع، ومن لم يرَها عرف أنّ العطلَ قبل التلاوة
          // لا فيها — ولا يُترَك هذا يُستنتَج من صمت.
          say(client, 'watching', { words: corrector ? corrector.total : 0 });
          return;
        }
        if (what === 'end') {
          upstream.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
          haraka?.cut();
          return;
        }
        if (haraka) haraka.feed(pcmOf(data));
      }
      upstream.send(data, { binary: isBinary });
    });

    client.on('close', () => bye('client_closed'));
    client.on('error', () => bye('client_error'));
  }

  logger.info('Gemini live bridge attached at /ws/ai/live');
  return wss;
}

module.exports = {
  attachGeminiBridge,
  withPrefix,
  claimSession,
  envInt,
  clientIp,
  authorize,
  buildSetup,
  reciteFrame,
  pcmOf,
  TICK_SECONDS,
  maxSessionSeconds,
  SYSTEM_PROMPT,
  RECITE_PROMPT
};
