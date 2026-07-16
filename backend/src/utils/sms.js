const logger = require('./logger');

/**
 * خدمة إرسال الرسائل النصية (OTP) — تدعم عدة مزودين عبر SMS_PROVIDER:
 *
 *  - "http"    : أي بوابة SMS محلية بواجهة HTTP بسيطة (مثل Tweet Tech)
 *                تُهيّأ بالكامل عبر متغيرات البيئة — انظر .env.example
 *  - "twilio"  : Twilio العالمي
 *  - "console" : للتطوير فقط — يطبع الرسالة في الطرفية
 *
 * الافتراضي: twilio إذا كانت بياناته موجودة، وإلا console.
 */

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

  const fill = (template, encode) => {
    const vars = {
      to: phoneNumber.replace(/^\+/, process.env.SMS_HTTP_STRIP_PLUS === 'false' ? '+' : ''),
      message,
      user: process.env.SMS_HTTP_USER || '',
      pass: process.env.SMS_HTTP_PASS || '',
      sender: process.env.SMS_HTTP_SENDER || ''
    };
    return template.replace(/\{(to|message|user|pass|sender)\}/g, (_, key) => {
      return encode ? encodeURIComponent(vars[key]) : vars[key];
    });
  };

  const method = (process.env.SMS_HTTP_METHOD || 'GET').toUpperCase();
  const url = fill(urlTemplate, true);

  const options = { method };
  if (method === 'POST') {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = process.env.SMS_HTTP_BODY
      ? fill(process.env.SMS_HTTP_BODY, false)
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
    throw new Error(`SMS gateway returned HTTP ${response.status}: ${text.slice(0, 200)}`);
  }

  const successMatch = process.env.SMS_HTTP_SUCCESS_MATCH;
  if (successMatch && !text.includes(successMatch)) {
    throw new Error(`SMS gateway response did not confirm success: ${text.slice(0, 200)}`);
  }

  logger.info(`SMS sent via HTTP gateway to ${phoneNumber}`);
  return { provider: 'http', response: text.slice(0, 200) };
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
  if (configured === 'http') return sendViaHttp;
  if (configured === 'twilio') return sendViaTwilio;
  if (configured === 'console') return sendViaConsole;

  // اختيار تلقائي حسب الإعدادات المتوفرة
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
