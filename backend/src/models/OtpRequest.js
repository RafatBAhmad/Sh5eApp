const mongoose = require('mongoose');

/**
 * **أثرُ كلِّ طلبِ رمز — ليُعرَف من طلبه ومتى.**
 *
 * شكا صاحبُ الدار أنّ رمزَين وصلاه في أسبوعين ولم يطلبهما. والخادمُ
 * كان يسجّل `OTP requested for <الرقم>` ولا شيءَ معه: لا عنوانَ ولا
 * نيّة، ولا تسجيلَ طلباتٍ (morgan) في الخادم أصلاً. **فالسؤالُ «من؟» لم
 * يكن له جواب.**
 *
 * فههنا صفٌّ لكلّ نداء — مقبولاً كان أو مردوداً — فيه العنوانُ والنيّةُ
 * والوقت. والمردودُ يُكتَب كالمقبول: محاولةٌ مكبوحةٌ هي أوّلُ ما يُنظَر
 * فيه عند الشكوى.
 *
 * **ولا يُحفَظ الرمزُ ههنا ولا شيءٌ منه** — موضعُه `OTP` مُعمًّى.
 */

// مدّةُ بقاء الأثر — ثلاثون يوماً افتراضاً. والصفوفُ صغيرةٌ، وشكوى
// «مرّتين في أسبوعين» لا تُجاب بسجلٍّ عمرُه يوم.
const RETENTION_DAYS = parseInt(process.env.OTP_LOG_RETENTION_DAYS, 10) || 30;

const otpRequestSchema = new mongoose.Schema(
  {
    phoneNumber: { type: String, required: true, index: true },
    // عنوانُ طالبِ الرمز. **وصحّتُه معلَّقةٌ بـ`TRUST_PROXY`**: إن لم
    // يُضبَط فالعنوانُ عنوانُ الوكيل لا عنوانُ الطالب — ويُكتَب على كلّ
    // حالٍ لأنّ عنواناً واحداً مكرَّراً خبرٌ أيضاً.
    ip: { type: String, default: '' },
    // 'register' أو 'reset' أو ما أرسله العميل — يُقصّ ولا يُصدَّق
    intent: { type: String, default: '', maxlength: 32 },
    // **أأُرسلت رسالةٌ فعلاً؟** وهذا هو المعدودُ في السقف: المقصودُ
    // كبحُ الرسائلِ لا كبحُ النداءات.
    sent: { type: Boolean, default: false, index: true },
    // سببُ الردّ إن رُدّ: 'cooldown' أو 'window'
    blockedReason: { type: String, default: null }
  },
  { timestamps: true }
);

// البحثُ الحارّ: «كم أُرسل لهذا الرقم منذ ساعة؟»
otpRequestSchema.index({ phoneNumber: 1, sent: 1, createdAt: -1 });

// ويُكنَس من نفسه — سجلٌّ أمنيٌّ ينمو بلا حدٍّ يصير عبئاً
otpRequestSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: RETENTION_DAYS * 24 * 60 * 60 }
);

module.exports = mongoose.model('OtpRequest', otpRequestSchema);
