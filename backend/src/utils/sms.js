const logger = require('./logger');

/**
 * خدمة إرسال الرسائل النصية (OTP) — تدعم عدة مزودين عبر SMS_PROVIDER:
 *
 *  - "tweetsms": بوابة TweetSMS المحلية (api_key + sender)
 *  - "http"    : أي بوابة SMS محلية أخرى بواجهة HTTP بسيطة
 *                تُهيّأ بالكامل عبر متغيرات البيئة — انظر .env.example
 *  - "twilio"  : Twilio العالمي
 *  - "console" : للتطوير فقط — يطبع الرسالة في الطرفية
 *
 * الاختيار تلقائي حسب الإعدادات المتوفرة إن لم يُحدد SMS_PROVIDER.
 */

// إخفاء الأسرار (المفاتيح/كلمات السر) من أي نص قبل تضمينه في رسائل الأخطاء
// حتى لا تتسرب إلى السجلات إن رددتها البوابة في ردود الخطأ
const redactSecrets = (text) => {
  const secrets = [
    process.env.TWEETSMS_API_KEY,
    process.env.SMS_HTTP_PASS,
    process.env.SMS_HTTP_USER
  ].filter(Boolean);
  let result = String(text);
  for (const secret of secrets) {
    result = result.split(secret).join('***');
  }
  return result.slice(0, 200);
};

// أكواد أخطاء TweetSMS الرسمية (من توثيق المزود)
const TWEETSMS_ERRORS = {
  '-2': 'رقم غير صالح أو دولة غير مدعومة',
  '-100': 'معاملات ناقصة (المستخدم/الرمز/الرقم/الرسالة/المرسل)',
  '-110': 'اسم المستخدم أو كلمة المرور/المفتاح غير صحيح',
  '-113': 'الرصيد غير كافٍ',
  '-115': 'اسم المرسل غير متاح',
  '-116': 'اسم المرسل غير صحيح',
  '-999': 'فشل الإرسال من مزود الرسائل',
  // 'u' مذكور في توثيق TweetSMS كحالة تسليم غير معروفة؛ نادر في رد الإرسال
  // لكن نُبقيه احتياطاً كي تظهر رسالة واضحة بدل النص الخام إن أعادته البوابة
  u: 'حالة الرسالة غير معروفة'
};

// ----- TweetSMS (المزود المحلي المعتمد) — https://tweetsms.ps/api.php -----
//
// TWEETSMS_API_KEY : مفتاح API من لوحة TweetSMS (أدوات المطورين)
// TWEETSMS_SENDER  : اسم المرسل المعتمد (مثل TweetTEST)
// TWEETSMS_API_URL : رابط الواجهة (افتراضي: https://tweetsms.ps/api.php)
// TWEETSMS_METHOD  : GET (افتراضي) أو POST — استخدم POST إن دعمته البوابة
//                    فهو لا يكشف المفتاح والرمز في روابط السجلات الوسيطة
//
// صيغة الطلب: ?comm=sendsms&api_key=..&to=..&message=..&sender=..
// صيغة الرد : "Result:SMS_ID:mobileNumber" — النجاح عندما Result === "1"
//             (مثال نجاح: 1:20031:970599..  ومثال فشل: -113:null:970599..)
const sendViaTweetSMS = async (phoneNumber, message) => {
  const apiKey = process.env.TWEETSMS_API_KEY;
  const sender = process.env.TWEETSMS_SENDER;
  if (!apiKey || !sender) {
    throw new Error('TweetSMS is not configured (TWEETSMS_API_KEY / TWEETSMS_SENDER).');
  }

  const baseUrl = process.env.TWEETSMS_API_URL || 'https://tweetsms.ps/api.php';
  const params = new URLSearchParams({
    comm: 'sendsms',
    api_key: apiKey,
    to: phoneNumber.replace(/^\+/, ''),
    message,
    sender
  });

  const method = (process.env.TWEETSMS_METHOD || 'GET').toUpperCase();
  const response = method === 'POST'
    ? await fetch(baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
      })
    : await fetch(`${baseUrl}?${params.toString()}`);

  const text = (await response.text()).trim();

  if (!response.ok) {
    throw new Error(`TweetSMS returned HTTP ${response.status}: ${redactSecrets(text)}`);
  }

  // تحليل كود النتيجة (أول حقل قبل ":" في أول سطر) — النجاح فقط عند "1"
  const firstLine = text.split(/\r?\n/)[0];
  const resultCode = firstLine.split(':')[0].trim();

  if (resultCode !== '1') {
    const reason = TWEETSMS_ERRORS[resultCode] || redactSecrets(text);
    // redactSecrets على الكود أيضاً تحسّباً لرد غير قياسي يعكس المفتاح
    throw new Error(`TweetSMS send failed (code ${redactSecrets(resultCode)}): ${reason}`);
  }

  const smsId = firstLine.split(':')[1] || 'n/a';
  logger.info(`SMS sent via TweetSMS to ${phoneNumber} (id: ${smsId})`);
  return { provider: 'tweetsms', smsId, response: redactSecrets(text) };
};

// ----- مزود HTTP عام (البوابات المحلية مثل Tweet Tech) -----
//
// SMS_HTTP_URL قالب الرابط ويدعم المتغيرات:
//   {to}      رقم المستلم   {message} نص الرسالة (يُرمّزان تلقائياً)
//   {user}    SMS_HTTP_USER  {pass}   SMS_HTTP_PASS  {sender} SMS_HTTP_SENDER
//
// مثال (نمط شائع لدى البوابات المحلية):
//   SMS_HTTP_URL=https://api.example.com/sendsms?user={user}&pass={pass}&to={to}&message={message}&sender={sender}
//
// SMS_HTTP_METHOD=GET (افتراضي) أو POST — مع POST تُرسل نفس المتغيرات
// كنموذج JSON عبر SMS_HTTP_BODY (قالب JSON بنفس المتغيرات).
// SMS_HTTP_SUCCESS_MATCH: نص يجب أن يظهر في الرد لاعتبار الإرسال ناجحاً (اختياري).
const sendViaHttp = async (phoneNumber, message) => {
  const urlTemplate = process.env.SMS_HTTP_URL;
  if (!urlTemplate) {
    throw new Error('SMS_HTTP_URL is not configured for the http SMS provider.');
  }

  // قبول false/0/no بأي حالة أحرف لتعطيل إزالة +
  const stripPlusSetting = String(process.env.SMS_HTTP_STRIP_PLUS || 'true').toLowerCase();
  const stripPlus = !['false', '0', 'no'].includes(stripPlusSetting);

  // encode: 'url' لقوالب الروابط، 'json' لقوالب أجسام POST (تهريب سليم للاقتباسات والأسطر)
  const fill = (template, encode) => {
    const vars = {
      to: stripPlus ? phoneNumber.replace(/^\+/, '') : phoneNumber,
      message,
      user: process.env.SMS_HTTP_USER || '',
      pass: process.env.SMS_HTTP_PASS || '',
      sender: process.env.SMS_HTTP_SENDER || ''
    };
    return template.replace(/\{(to|message|user|pass|sender)\}/g, (_, key) => {
      if (encode === 'url') return encodeURIComponent(vars[key]);
      if (encode === 'json') return JSON.stringify(vars[key]).slice(1, -1);
      return vars[key];
    });
  };

  const method = (process.env.SMS_HTTP_METHOD || 'GET').toUpperCase();
  const url = fill(urlTemplate, 'url');

  const options = { method };
  if (method === 'POST') {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = process.env.SMS_HTTP_BODY
      ? fill(process.env.SMS_HTTP_BODY, 'json')
      : JSON.stringify({
          to: phoneNumber,
          message,
          user: process.env.SMS_HTTP_USER,
          pass: process.env.SMS_HTTP_PASS,
          sender: process.env.SMS_HTTP_SENDER
        });
  }

  const response = await fetch(url, options);
  const text = await response.text();

  if (!response.ok) {
    throw new Error(`SMS gateway returned HTTP ${response.status}: ${redactSecrets(text)}`);
  }

  const successMatch = process.env.SMS_HTTP_SUCCESS_MATCH;
  if (successMatch && !text.includes(successMatch)) {
    throw new Error(`SMS gateway response did not confirm success: ${redactSecrets(text)}`);
  }

  logger.info(`SMS sent via HTTP gateway to ${phoneNumber}`);
  return { provider: 'http', response: redactSecrets(text) };
};

// ----- Twilio -----
const sendViaTwilio = async (phoneNumber, message) => {
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
    throw new Error('Twilio credentials are not configured (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN).');
  }
  if (!process.env.TWILIO_PHONE_NUMBER) {
    throw new Error('TWILIO_PHONE_NUMBER is not configured.');
  }

  const twilio = require('twilio');
  const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

  const formattedPhone = phoneNumber.startsWith('+') ? phoneNumber : `+${phoneNumber}`;

  const result = await client.messages.create({
    body: message,
    from: process.env.TWILIO_PHONE_NUMBER,
    to: formattedPhone
  });

  logger.info(`SMS sent via Twilio to ${phoneNumber}: ${result.sid}`);
  return { provider: 'twilio', sid: result.sid };
};

// ----- Console (تطوير فقط) -----
const sendViaConsole = async (phoneNumber, message) => {
  // لا يُستخدم في الإنتاج — للتجربة بدون مزود رسائل
  console.log(`[SMS:console] To ${phoneNumber}: ${message}`);
  return { provider: 'console' };
};

const resolveProvider = () => {
  const configured = (process.env.SMS_PROVIDER || '').toLowerCase();
  if (configured === 'tweetsms') return sendViaTweetSMS;
  if (configured === 'http') return sendViaHttp;
  if (configured === 'twilio') return sendViaTwilio;
  if (configured === 'console') return sendViaConsole;

  // اختيار تلقائي حسب الإعدادات المتوفرة
  if (process.env.TWEETSMS_API_KEY) return sendViaTweetSMS;
  if (process.env.SMS_HTTP_URL) return sendViaHttp;
  if (process.env.TWILIO_ACCOUNT_SID) return sendViaTwilio;
  return sendViaConsole;
};

exports.sendSMS = async (phoneNumber, message) => {
  try {
    const send = resolveProvider();
    return await send(phoneNumber, message);
  } catch (error) {
    logger.error(`Error sending SMS to ${phoneNumber}:`, { error: error.message });
    throw error;
  }
};
