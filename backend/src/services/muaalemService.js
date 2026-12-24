/**
 * «معلّم القرآن» — تصحيحُ التجويد على الفونيمات لا على الزمن.
 *
 * **وهذا غيرُ قياس المدود.** ذاك يقيس أزمنةَ الكلمات فيعرف مدّاً قُصِّر
 * ولا يعرف ضاداً نُطقت دالاً، وهذا نموذجٌ صوتيٌّ (Wav2Vec2-BERT بـ
 * multi-level CTC) دُرِّب على القرآن نفسِه، فيُخرج الفونيمات والصفات
 * (تفخيمٌ وترقيقٌ وغنّةٌ وقلقلةٌ وغيرُها) وأحكامَ التجويد.
 *
 * **ولا يعمل في هذا الخادم.** هو نموذجُ بايثون يحتاج وحدةَ رسوميات،
 * فيُشغَّل خدمةً على حدةٍ ويُنادى منها. وعنوانُها في `MUAALEM_URL`، فإن
 * لم يُضبَط فالميزةُ معطّلةٌ ويرجع المسارُ إلى قياس المدود وحده — ولا
 * تنكسر الشاشةُ لأنّ خادماً لم يُنشَر بعد.
 *
 * **ولا يُرسَل إليه النصُّ المطلوب.** الخدمةُ تجد الموضعَ من المصحف
 * بنفسها وتردُّ `start` و`end`، فيُقابَل ما ردّته بما اختاره الطالبُ
 * عندنا: من سمّع غيرَ ما اختار عُلم ذلك من اختلاف السورة.
 *
 * والرخصةُ (QML 1.0) تُلزم ثلاثاً تُنفَّذ خارج هذا الملفّ: تنبيهَ
 * الذكاء الاصطناعي في الواجهة، ومجّانيةَ الميزة لسكّان الاقتصادات
 * منخفضة ومتوسطة الدخل الدنيا، وألّا يكون في التطبيق إعلان.
 */

const dns = require('dns').promises;
const logger = require('../utils/logger');

const BASE = () => String(process.env.MUAALEM_URL || '').trim().replace(/\/+$/, '');

/**
 * ما يُتسامَح به في مطابقة الموضع من المصحف.
 *
 * وهو معامِلُ الخدمة نفسِها (`error_ratio`): كم من الفونيمات يُسمَح أن
 * تخالف قبل أن تقول «لم أجد هذا في المصحف».
 */
const ERROR_RATIO = () => {
  const raw = parseFloat(process.env.MUAALEM_ERROR_RATIO);
  return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0.1;
};

const TIMEOUT_MS = () => {
  const raw = parseInt(process.env.MUAALEM_TIMEOUT_MS, 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 120 * 1000;
};

class MuaalemUnavailable extends Error {
  constructor(message) {
    super(message || 'خدمةُ تصحيح التجويد غير متاحة الآن');
    this.name = 'MuaalemUnavailable';
  }
}

/** أمضبوطٌ عنوانُ الخدمة أصلاً؟ به يُعرَف أتُنادى أم يُرجَع إلى المدود */
const configured = () => BASE().length > 0;

/**
 * اسمُ الحكم بالعربية من قائمةٍ من قوائم القواعد.
 *
 * والعربيُّ لا الإنجليزي: الطالبُ يقرأ «المدّ المتصل» لا
 * «madd muttasil». وإن لم يكن عربيٌّ رجع الإنجليزيُّ ثم الفراغ.
 */
function ruleName(rule) {
  const name = rule?.name;
  if (typeof name === 'string') return name.trim();
  return String(name?.ar || name?.en || '').trim();
}

function ruleDescription(rule) {
  const d = rule?.description;
  if (typeof d === 'string') return d.trim();
  return String(d?.ar || d?.en || '').trim();
}

/**
 * موضعُ الخطأ من المصحف — ورقمُ الكلمة منه إن أمكن.
 *
 * وشكلُ `uthmani_pos` قد يكون كائناً بحقول الموضع أو رقماً مجرّداً،
 * فيُقرأ الاثنان ولا يُفترَض أحدُهما: ردٌّ لم يُفهَم شكلُه يُترك بلا
 * موضعٍ ولا يُرمى به الطلبُ كلُّه.
 */
function placeOf(pos) {
  if (pos === null || pos === undefined) return {};
  if (typeof pos === 'number') return { wordIndex: pos };
  if (typeof pos !== 'object') return {};
  const surah = Number(pos.sura_idx);
  const ayah = Number(pos.aya_idx);
  const word = Number(pos.uthmani_word_idx);
  return {
    surah: Number.isFinite(surah) ? surah : undefined,
    ayah: Number.isFinite(ayah) ? ayah : undefined,
    wordIndex: Number.isFinite(word) ? word : undefined
  };
}

/** أنواعُ الخطأ كما تردُّها الخدمة، وما يُقابلها عندنا */
const KIND_OF = {
  tajweed: 'tajweed',
  normal: 'letter',
  tashkeel: 'tashkeel'
};

/**
 * خطأٌ واحدٌ كما يُعرَض للطالب.
 *
 * والقواعدُ أربعُ قوائم في الردّ: المرجعيّةُ، والمُقحَمةُ، والمُبدَلةُ،
 * والمتروكة. والمقصودُ في العرض ما أخلَّ به: المتروكةُ أوّلاً، ثم
 * المبدَلةُ، ثم المقحَمة — وإلّا عُرض اسمُ حكمٍ أصابه على أنه خطؤه.
 */
/**
 * رقمُ الكلمة من إزاحة الحرف.
 *
 * **و`uthmani_pos` إزاحتا حرفٍ في النصّ المُطابَق لا رقمُ كلمة** — هكذا
 * ردّته الخدمةُ حين جُرِّبت بتلاوةٍ حقيقية: `[23, 25]`. فلو مُرِّر كما
 * هو لصار كلُّ خطأٍ على الكلمة الأولى، فتُضاء للطالب كلمةٌ لم يخطئ
 * فيها. فتُعَدُّ المسافاتُ قبل الإزاحة ليُعرَف أيُّ كلمةٍ هي.
 */
function wordAtChar(text, charIndex) {
  if (typeof text !== 'string' || !Number.isFinite(charIndex)) return null;
  const upto = text.slice(0, Math.max(0, charIndex));
  const words = text.split(/\s+/).filter(Boolean);
  const index = upto.split(/\s+/).filter(Boolean).length - (
    /\s$/.test(upto) ? 0 : 1
  );
  const at = Math.min(Math.max(index, 0), Math.max(words.length - 1, 0));
  return { index: at, word: words[at] || '' };
}

function shapeError(raw, context) {
  const broken = [
    ...(Array.isArray(raw?.missing_tajweed_rules) ? raw.missing_tajweed_rules : []),
    ...(Array.isArray(raw?.replaced_tajweed_rules) ? raw.replaced_tajweed_rules : []),
    ...(Array.isArray(raw?.inserted_tajweed_rules) ? raw.inserted_tajweed_rules : [])
  ];
  const rule = broken[0] || null;
  const pos = raw?.uthmani_pos;
  const charFrom = Array.isArray(pos) ? Number(pos[0]) : NaN;
  const spot = Number.isFinite(charFrom)
    ? wordAtChar(context?.uthmaniText, charFrom)
    : null;

  // الموضعُ المطلق في الآية لا يُحسَب إلّا إذا كان المُطابَقُ في آيةٍ
  // واحدة: ما امتدّ على آيتين لا تُعرَف فيه الآيةُ من إزاحة حرف، فلا
  // يُخمَّن موضعٌ تُضاء به كلمة
  const oneAyah = Number.isFinite(context?.ayahFrom)
    && context.ayahFrom === context?.ayahTo;
  const base = Number.isFinite(context?.wordOffset) ? context.wordOffset : 0;
  const place = spot
    ? {
      ayah: oneAyah ? context.ayahFrom : undefined,
      wordIndex: oneAyah ? base + spot.index : undefined
    }
    : placeOf(pos);

  return {
    kind: KIND_OF[String(raw?.error_type || '').trim()] || 'letter',
    how: String(raw?.speech_error_type || '').trim(),
    ...place,
    // و«preditected» بهذا الرسم في الخدمة نفسِها، فيُقرأ الرسمان:
    // تصحيحُها عندهم يوماً لا يُسقط الحقلَ عندنا
    expected: String(raw?.expected_ph ?? '').trim(),
    said: String(raw?.preditected_ph ?? raw?.predicted_ph ?? '').trim(),
    // الكلمةُ نفسُها بالرسم العثماني: أنفعُ للطالب من فونيمٍ مجرّد
    word: spot ? spot.word : '',
    rule: rule ? ruleName(rule) : '',
    ruleNote: rule ? ruleDescription(rule) : '',
    rules: broken.map(ruleName).filter(Boolean)
  };
}

/**
 * سببُ العطل بعبارةٍ تُفيد.
 *
 * **و`error.message` من `fetch` لا يقول شيئاً**: هو «fetch failed»
 * دائماً، والرمزُ في `error.cause`. فكان سجلُّ الخادم يسجّل عبارةً
 * لا تدلّ على شيء، ويُقال لصاحبه «تعذّر الوصول» ولا يدري أالعنوانُ
 * خطأٌ أم الخدمةُ ساقطةٌ أم المهلةُ انتهت.
 */
function codeOf(error) {
  if (error?.name === 'AbortError') return 'ETIMEDOUT';
  return String(error?.cause?.code || error?.code || '').trim();
}

function reasonOf(error) {
  switch (codeOf(error)) {
    case 'ENOTFOUND':
      return 'عنوانُ خدمة التجويد لا يُعرَف — راجِعْ MUAALEM_URL';
    case 'ECONNREFUSED':
      return 'خدمةُ التجويد لا تستقبل على هذا المنفذ';
    case 'ETIMEDOUT':
    case 'UND_ERR_CONNECT_TIMEOUT':
      return 'خدمةُ تصحيح التجويد لم تردّ في الوقت';
    default:
      return 'تعذّر الوصولُ إلى خدمة تصحيح التجويد';
  }
}

/**
 * الطلبُ، وله مخرجٌ إن كان الاسمُ سادسيَّ العنوان وحدَه.
 *
 * **وهذا لازمٌ على Railway**: شبكتُها الداخلية بين الخدمات IPv6 في
 * البيئات الأقدم، و`fetch` في Node قد يردُّ `ENOTFOUND` على اسمٍ لا
 * سجلَّ له إلّا AAAA. فيُستبان العنوانُ بأنفسنا ويُعاد الطلبُ إليه
 * حرفيّاً — مرّةً واحدةً لا دورةَ إعادةٍ تُطيل انتظارَ الطالب.
 */
async function send(url, form) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS());
  const options = {
    method: 'POST',
    headers: { accept: 'application/json' },
    body: form,
    signal: controller.signal
  };
  try {
    return await fetch(url, options);
  } catch (error) {
    const code = codeOf(error);
    logger.error('Muaalem request failed', { url: hostOf(url), code });
    if (code !== 'ENOTFOUND') throw error;

    const sixth = await asIpv6(url);
    if (!sixth) throw error;
    logger.warn('Muaalem retried over IPv6', { host: hostOf(url) });
    return fetch(sixth, options);
  } finally {
    clearTimeout(timer);
  }
}

/** المضيفُ وحدَه إلى السجلّ: العناوينُ الكاملةُ تُطيل ولا تفيد */
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch (_) {
    return '';
  }
}

async function asIpv6(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    return null;
  }
  // عنوانٌ حرفيٌّ أصلاً: لا شيءَ يُستبان
  if (parsed.hostname.startsWith('[') || /^[\d.]+$/.test(parsed.hostname)) {
    return null;
  }
  try {
    const [address] = await dns.resolve6(parsed.hostname);
    if (!address) return null;
    parsed.hostname = `[${address}]`;
    return parsed.toString();
  } catch (error) {
    logger.error('Muaalem AAAA lookup failed', {
      host: parsed.hostname, code: codeOf(error)
    });
    return null;
  }
}

/**
 * تصحيحُ تلاوةٍ مُسجَّلة.
 *
 * @param {{audio:Buffer, mimeType:string, fileName?:string}} input
 * @returns {Promise<{surah:number|null, ayahFrom:number|null,
 *   ayahTo:number|null, uthmaniText:string, errors:Array<object>}>}
 */
async function correctRecitation({ audio, mimeType, fileName = 'recitation.wav' }) {
  if (!configured()) throw new MuaalemUnavailable('خدمةُ تصحيح التجويد غير مُفعَّلة');
  if (!Buffer.isBuffer(audio) || audio.length === 0) {
    throw new MuaalemUnavailable('لا صوتَ في الطلب');
  }

  const form = new FormData();
  form.append('error_ratio', String(ERROR_RATIO()));
  form.append(
    'file',
    new Blob([audio], { type: mimeType || 'audio/wav' }),
    fileName
  );

  let res;
  try {
    res = await send(`${BASE()}/correct-recitation`, form);
  } catch (error) {
    throw new MuaalemUnavailable(reasonOf(error));
  }

  if (!res.ok) {
    logger.error('Muaalem rejected', { status: res.status });
    throw new MuaalemUnavailable('رفضت خدمةُ تصحيح التجويد الطلب');
  }

  let body;
  try {
    body = await res.json();
  } catch (error) {
    throw new MuaalemUnavailable('ردُّ خدمة تصحيح التجويد غير مفهوم');
  }

  const start = placeOf(body?.start);
  const end = placeOf(body?.end);
  const errors = Array.isArray(body?.errors) ? body.errors : [];
  const uthmaniText = String(body?.uthmani_text || '');

  return {
    surah: start.surah ?? null,
    ayahFrom: start.ayah ?? null,
    ayahTo: end.ayah ?? start.ayah ?? null,
    uthmaniText,
    errors: errors.map((raw) => shapeError(raw, {
      uthmaniText,
      ayahFrom: start.ayah,
      ayahTo: end.ayah ?? start.ayah,
      wordOffset: start.wordIndex
    }))
  };
}

/**
 * نقرةٌ على الخدمة لا تحجز النموذج ولا تحتاج صوتاً.
 *
 * والمهلةُ قصيرةٌ هنا: من يفحص الوصلَ ينتظر جواباً لا دقيقتين.
 */
async function ping() {
  if (!configured()) throw new MuaalemUnavailable('العنوان غير مضبوط');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const url = `${BASE()}/docs`;
  const options = { method: 'GET', signal: controller.signal };
  try {
    let res;
    try {
      res = await fetch(url, options);
    } catch (error) {
      // **والفحصُ يسلك طريقَ التحليل نفسَه**: كان ينقر بـ`fetch` مجرّدةً
      // بلا مخرج IPv6، فيقول «لا يُعرَف» وقد يكون التحليلُ يعمل — فيُرسَل
      // صاحبُ الخادم يبحث عن عطلٍ ليس حيث يبحث.
      if (codeOf(error) !== 'ENOTFOUND') throw error;
      const sixth = await asIpv6(url);
      if (!sixth) throw error;
      res = await fetch(sixth, options);
    }
    return { ok: res.ok, status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * لِمَ لا يُعرَف الاسم؟ — تقريرٌ يُقرأ في لوحة المطوّر.
 *
 * ورسالةُ «العنوانُ لا يُعرَف» وحدَها تُجلس صاحبَ الخادم أمام أربعة
 * احتمالاتٍ لا يملك أن يفرّق بينها: أخطأ في الاسم؟ أم الشبكةُ
 * الداخليةُ غيرُ مفتوحة؟ أم الخدمةُ ساقطةٌ فلا سجلَّ لها؟ فيُسأل
 * نظامُ الأسماء نفسُه ويُقال ما قال.
 *
 * **وسقوطُ الخدمة يُشبه خطأَ الاسم**: الاسمُ الداخليُّ في Railway لا
 * سجلَّ له إن لم يكن للخدمة نشرٌ يعمل، فيكون الجوابُ ENOTFOUND وليس
 * في العنوان خطأ.
 */
async function diagnose() {
  const report = { host: '', aaaa: [], a: [], lookup: '', error: '' };
  if (!configured()) return report;
  try {
    report.host = new URL(BASE()).hostname;
  } catch (_) {
    report.error = 'العنوانُ ليس عنواناً صالحاً';
    return report;
  }

  const ask = async (fn) => {
    try {
      return await fn();
    } catch (error) {
      return error.code || error.message || 'failed';
    }
  };

  const six = await ask(() => dns.resolve6(report.host));
  const four = await ask(() => dns.resolve4(report.host));
  const found = await ask(() => dns.lookup(report.host, { all: true, verbatim: true }));

  report.aaaa = Array.isArray(six) ? six : [];
  report.a = Array.isArray(four) ? four : [];
  report.lookup = Array.isArray(found)
    ? found.map((one) => one.address).join('، ')
    : String(found);
  if (!report.aaaa.length && !report.a.length) {
    report.error = `لا سجلَّ لهذا الاسم (AAAA: ${
      Array.isArray(six) ? 'فارغ' : six
    })`;
  }
  return report;
}

module.exports = {
  correctRecitation,
  ping,
  diagnose,
  reasonOf,
  codeOf,
  configured,
  shapeError,
  placeOf,
  wordAtChar,
  ruleName,
  MuaalemUnavailable,
  KIND_OF
};
