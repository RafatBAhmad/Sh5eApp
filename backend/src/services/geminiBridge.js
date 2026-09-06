const WebSocket = require('ws');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const logger = require('../utils/logger');

/**
 * جسرُ الصوت الحيّ بين التطبيق و Gemini Live.
 *
 * **ولمَ جسرٌ ولا يتّصل التطبيق مباشرةً؟** لثلاثة:
 *
 *   ١) **المفتاح.** مفتاحُ Gemini لو وُضع في التطبيق لَاستُخرج منه في
 *      دقائق — ملفُّ APK يُفكّ ويُقرأ — فأنفق غيرُك من حسابك.
 *   ٢) **الإذن.** الاشتراكُ يُفحَص هنا قبل أن تُفتح القناة، فلا يتكلّم
 *      من لم يدفع.
 *   ٣) **الحساب.** المدّة تُقاس حيث تُفتح القناةُ وتُغلق — لا حيث يقولها
 *      العميل. وهذا يُغلق البابَ الذي كان مفتوحاً في `/consume`: من
 *      عدّل التطبيق أنقص ما يُبلّغ به فمدّ رصيدَه.
 *
 * ولم أستطع تجربةَ هذا الملفّ: لا مفتاحَ Gemini في البيئة هنا. فما فيه
 * مكتوبٌ على وصف الواجهة، ويبقى اختبارُه الحقيقيُّ عند أوّل تشغيل.
 */

/** عنوانُ الواجهة الحيّة — يُضبَط في البيئة إن تغيّر */
const geminiUrl = () => {
  const key = process.env.GEMINI_API_KEY;
  const host = process.env.GEMINI_LIVE_HOST
    || 'generativelanguage.googleapis.com';
  return 'wss://' + host
    + '/ws/google.ai.generativelanguage.v1beta.GenerativeService'
    + `.BidiGenerateContent?key=${key}`;
};

const MODEL = () => process.env.GEMINI_LIVE_MODEL || 'models/gemini-2.0-flash-exp';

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
 * التحقّق من الرمز والإذن قبل فتح القناة.
 *
 * ويُقرأ المستخدمُ من القاعدة لا من الرمز وحده — كما في `requireAiAccess`
 * سواءً بسواء: الرمزُ يعيش ربع ساعة والرصيد يُنقَص في الأثناء.
 */
async function authorize(token) {
  if (!token) return { ok: false, code: 'unauthorized' };
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (_) {
    return { ok: false, code: 'unauthorized' };
  }

  const user = await User.findById(payload.id).select('ai isActive name');
  if (!user || user.isActive === false) {
    return { ok: false, code: 'inactive' };
  }
  const access = user.aiAccess();
  if (!access.allowed) return { ok: false, code: access.reason };
  return { ok: true, user, access };
}

/**
 * خصمُ ما استُهلك عند إغلاق القناة — بالمدّة التي قِيست هنا.
 *
 * والخصمُ ذرّيٌّ بشرطٍ على الرصيد كما في `consume`، ولا يُخصَم من
 * المشترك: اشتراكُه مدّةٌ لا عدد.
 */
async function chargeSession(userId, seconds, subscribed) {
  const spent = Math.max(0, Math.ceil(seconds));
  if (spent === 0) return;
  const filter = { _id: userId };
  const update = {
    $inc: { 'ai.usedSeconds': spent },
    $set: { 'ai.lastUsedAt': new Date() }
  };
  if (!subscribed) {
    filter['ai.creditSeconds'] = { $gte: spent };
    update.$inc['ai.creditSeconds'] = -spent;
  }
  const updated = await User.findOneAndUpdate(filter, update);
  if (!updated && !subscribed) {
    // نفد الرصيد في أثناء الجلسة: يُفرَّغ ما بقي ولا يُترك ديناً
    await User.updateOne(
      { _id: userId },
      {
        $set: { 'ai.creditSeconds': 0, 'ai.lastUsedAt': new Date() },
        $inc: { 'ai.usedSeconds': spent }
      }
    );
  }
}

/** رسالةٌ إلى العميل بصيغةٍ واحدة */
const say = (socket, type, data = {}) => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type, ...data }));
  }
};

/**
 * ربطُ خادم الصوت بخادم HTTP القائم.
 *
 * @param {import('http').Server} server
 */
function attachGeminiBridge(server) {
  if (!process.env.GEMINI_API_KEY) {
    logger.warn('Gemini live bridge disabled — GEMINI_API_KEY is not set');
    return null;
  }

  const wss = new WebSocket.Server({ server, path: '/ws/ai/live' });

  wss.on('connection', async (client, req) => {
    const url = new URL(req.url, 'http://localhost');
    const auth = await authorize(url.searchParams.get('token'));
    if (!auth.ok) {
      say(client, 'denied', { code: auth.code });
      client.close(4001, auth.code);
      return;
    }

    const { user, access } = auth;
    const startedAt = Date.now();
    let upstream = null;
    let closed = false;

    /** الإغلاق مرّةً واحدة مهما تعدّدت أسبابُه، والخصمُ فيه */
    const finish = async (reason) => {
      if (closed) return;
      closed = true;
      const seconds = (Date.now() - startedAt) / 1000;
      try {
        await chargeSession(user._id, seconds, access.subscribed);
      } catch (error) {
        logger.error('Gemini session charge failed', {
          user: String(user._id), error: error.message
        });
      }
      try { upstream?.close(); } catch (_) { /* أُغلق قبلُ */ }
      try { client.close(); } catch (_) { /* أُغلق قبلُ */ }
      logger.info('Gemini session ended', {
        user: String(user._id),
        seconds: Math.round(seconds),
        reason
      });
    };

    try {
      upstream = new WebSocket(geminiUrl());
    } catch (error) {
      logger.error('Gemini connect failed', { error: error.message });
      say(client, 'error', { message: 'تعذّر الاتصال بالمساعد' });
      await finish('upstream_failed');
      return;
    }

    upstream.on('open', () => {
      // الإعداد أوّلَ ما يُرسَل: النموذجُ وصوتُه ووصفُ دوره
      upstream.send(JSON.stringify({
        setup: {
          model: MODEL(),
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Charon' } }
            }
          },
          systemInstruction: {
            parts: [{ text: SYSTEM_PROMPT }]
          }
        }
      }));
      say(client, 'ready');
    });

    // صوتُ المساعد يمضي إلى العميل كما جاء
    upstream.on('message', (data) => {
      if (client.readyState === WebSocket.OPEN) client.send(data);
    });

    upstream.on('error', (error) => {
      logger.error('Gemini upstream error', { error: error.message });
      say(client, 'error', { message: 'انقطع الاتصال بالمساعد' });
      finish('upstream_error');
    });

    upstream.on('close', () => finish('upstream_closed'));

    /**
     * صوتُ الطالب يمضي إلى Gemini.
     *
     * **والمقاطعة تمرّ كما هي**: من تكلّم والمساعدُ يتكلّم يجب أن يسكت
     * المساعد — وذاك سلوكُ المعلّم. والواجهةُ الحيّة تفعله من تلقائها
     * حين يصلها صوتٌ، فلا يُحبَس عنها شيء.
     */
    client.on('message', (data, isBinary) => {
      if (upstream.readyState !== WebSocket.OPEN) return;
      upstream.send(data, { binary: isBinary });
    });

    client.on('close', () => finish('client_closed'));
    client.on('error', () => finish('client_error'));
  });

  logger.info('Gemini live bridge attached at /ws/ai/live');
  return wss;
}

module.exports = {
  attachGeminiBridge,
  authorize,
  chargeSession,
  SYSTEM_PROMPT
};
