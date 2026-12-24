const logger = require('../utils/logger');

/**
 * الاتصال الصوتي عبر Twilio.
 *
 * ومعزولٌ في ملفٍ وحده لسببين: أنّ الاختبار يستبدله فلا يُتّصل بأحدٍ
 * في الاختبارات، وأنّ تبديل المزوّد يقع هنا لا في الدورة.
 */

/** أرقامُ الاتصال قد تخالف رقمَ الرسائل: الصوت يحتاج رقماً يقبله */
const voiceFrom = () =>
  process.env.TWILIO_VOICE_NUMBER || process.env.TWILIO_PHONE_NUMBER || '';

/** العنوان العامّ الذي يبلغه Twilio — بلا شرطةٍ في آخره */
const publicBase = () =>
  String(process.env.API_PUBLIC_URL || process.env.PUBLIC_URL || '')
    .replace(/\/+$/, '');

/**
 * هل تهيّأ الاتصال الصوتي؟ — يُسأل قبل عرض الميزة لا بعد فشلها.
 *
 * **والعنوانُ العامّ شرطٌ كالمفاتيح**: بدونه لا يستطيع Twilio أن يسأل
 * عمّا يقول، فترمي كلُّ مكالمةٍ خطأً. ولو اكتفينا بالمفاتيح لَقال
 * الخادمُ «مهيّأ» ولم تظهر لصاحبه رسالةُ التعطيل، فيجدول منبّهاً لا
 * يرنّ أبداً ولا يدري لماذا — وهذا أسوأ من تعطيلٍ معلَن.
 */
const isConfigured = () => Boolean(
  process.env.TWILIO_ACCOUNT_SID
  && process.env.TWILIO_AUTH_TOKEN
  && voiceFrom()
  && publicBase()
);

/**
 * إجراءُ مكالمة إيقاظ.
 *
 * @returns {Promise<{sid:string}>}
 */
async function placeWakeCall({ to, wakeCallId }) {
  if (!isConfigured()) {
    throw new Error('Twilio voice is not configured (TWILIO_VOICE_NUMBER).');
  }
  const base = publicBase();
  if (!base) {
    // بلا عنوانٍ عامّ لا يستطيع Twilio أن يسأل عمّا يقول، فتُجرى مكالمةٌ
    // صامتة يردّ عليها النائم فلا يسمع شيئاً — وذاك أسوأ من لا مكالمة
    throw new Error('API_PUBLIC_URL is not configured — Twilio cannot fetch TwiML.');
  }

  const twilio = require('twilio');
  const client = twilio(
    process.env.TWILIO_ACCOUNT_SID,
    process.env.TWILIO_AUTH_TOKEN
  );

  const call = await client.calls.create({
    to,
    from: voiceFrom(),
    url: `${base}/api/ai/wake-calls/${wakeCallId}/twiml`,
    method: 'POST',
    statusCallback: `${base}/api/ai/wake-calls/${wakeCallId}/status`,
    statusCallbackMethod: 'POST',
    statusCallbackEvent: ['answered', 'completed'],
    // لا يُترك يرنّ إلى الأبد: المحاولة التالية خيرٌ من رنينٍ طويل
    timeout: 25
  });

  logger.info('Wake call placed', { wakeCallId: String(wakeCallId), sid: call.sid });
  return { sid: call.sid };
}

/**
 * التحقّق من أن الطلب من Twilio حقاً.
 *
 * **وهذا ليس تزيّداً**: مساراتُ TwiML وحالةِ المكالمة مفتوحةٌ بلا رمز
 * دخول — لأن Twilio هو الذي يطلبها لا التطبيق. فلولا التحقّق من
 * التوقيع لَاستطاع أيُّ أحدٍ أن يطلبها فيُعلِّم منبّهاً أنه أُجيب،
 * فيسكت عن صاحبه ويفوته الفجر.
 */
function verifyTwilioSignature(req) {
  // في الاختبار لا Twilio ولا توقيع — والمسارات تُختبر بمنطقها
  if (process.env.NODE_ENV === 'test') return true;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const signature = req.headers['x-twilio-signature'];
  if (!token || !signature) return false;

  const twilio = require('twilio');
  const base = publicBase();
  const url = `${base}${req.originalUrl}`;
  try {
    return twilio.validateRequest(token, signature, url, req.body || {});
  } catch (error) {
    logger.warn('Twilio signature check failed', { error: error.message });
    return false;
  }
}

/**
 * ما يقوله الهاتف حين يُجاب.
 *
 * نصٌّ عربيٌّ يُنطَق، ثم يُطلَب ضغطُ مفتاح: الردُّ وحده قد يقع والنائم
 * نائم — يمدّ يده فيردّ ثم يعود. وضغطُ المفتاح فعلٌ يحتاج يقظة.
 */
function wakeTwiml({ prayer = 'fajr', name = '', label = '' } = {}) {
  const labels = {
    fajr: 'الفجر',
    dhuhr: 'الظهر',
    asr: 'العصر',
    maghrib: 'المغرب',
    isha: 'العشاء',
    custom: ''
  };
  const prayerLabel = labels[prayer] ?? '';
  const greeting = name ? `يا ${name}` : '';
  // واسمُ المنبّه يُقال إن كان له اسم: «هذا تذكيرُك» لا تُعرَف منها حاجةٌ
  // قام لها من نومه — و«موعدُ الدواء» يُعرَف
  const named = String(label || '').trim();
  const line = prayerLabel
    ? `السلام عليكم ${greeting}. حانَ وقتُ صلاة ${prayerLabel}.`
    : (named
      ? `السلام عليكم ${greeting}. ${named}.`
      : `السلام عليكم ${greeting}. هذا تذكيرُك.`);

  // XML يُبنى بيدٍ لا بمكتبة: قِصَرُه لا يستحقّ تبعيةً، ولكنّ ما يدخله
  // من اسمٍ يجب أن يُهرَّب — اسمٌ فيه `&` يكسر المستند كلَّه
  const escape = (s) => String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather numDigits="1" timeout="8" action="confirm" method="POST">
    <Say language="ar-SA">${escape(line)}</Say>
    <Say language="ar-SA">اضغط أيَّ رقمٍ لتأكيد استيقاظك.</Say>
    <Pause length="2"/>
    <Say language="ar-SA">${escape(line)}</Say>
  </Gather>
  <Say language="ar-SA">سنعاود الاتصال بك.</Say>
</Response>`;
}

/** ما يُقال بعد تأكيد الاستيقاظ */
function confirmTwiml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say language="ar-SA">بارك الله فيك. تقبّل الله منك.</Say>
  <Hangup/>
</Response>`;
}

module.exports = {
  placeWakeCall,
  verifyTwilioSignature,
  wakeTwiml,
  confirmTwiml,
  isConfigured,
  voiceFrom
};
