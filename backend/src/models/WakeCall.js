const mongoose = require('mongoose');

/**
 * منبّهُ الصلاة بالاتصال الهاتفي.
 *
 * ولمَ اتصالٌ لا إشعار؟ لأن الإشعار يُطفَأ وصاحبُه نائم — يمدّ يده
 * فيُسكته ولا يستيقظ. والهاتفُ يرنّ حتى يُردّ عليه، **ثم يُعاد الاتصال
 * حتى يُجيب**: هذا هو الفرق كلُّه.
 *
 * **ولا تُحسب أوقاتُ الصلاة هنا.** حسابُها يحتاج موقعاً وطريقةَ حسابٍ
 * تختلف بها المذاهب والبلدان، وخطؤها في الفجر ليس خطأً هيّناً. فيختار
 * صاحبُه الوقت بيده ويُسمّيه باسم الصلاة، ويبقى حسابُ المواقيت باباً
 * مستقلاً إن أُريد لاحقاً.
 */

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'custom'];
const DAYS = [
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'
];

/**
 * محاولةٌ جارية: من ساعة الإطلاق إلى أن يُجيب أو تنقضي المدّة.
 *
 * وتُحفَظ في الجدول نفسه لأن الجدول الواحد لا تكون له محاولتان معاً:
 * منبّهُ الفجر لا يُطلَق مرّتين في فجرٍ واحد.
 */
const attemptSchema = new mongoose.Schema({
  // يومُ الإطلاق (YYYY-MM-DD) — به يُعرف أنّ منبّه اليوم قد أُطلق
  day: { type: String, default: null },
  startedAt: { type: Date, default: null },
  // آخر لحظةٍ يُعاد فيها الاتصال — بعدها يُترك صاحبُه
  endsAt: { type: Date, default: null },
  // متى يُعاد الاتصال — يتقدّم مع كل محاولة
  nextAttemptAt: { type: Date, default: null },
  calls: { type: Number, default: 0, min: 0 },
  answeredAt: { type: Date, default: null },
  // أكّد استيقاظه بالضغط على مفتاح — الردّ وحده قد يكون في النوم
  confirmedAt: { type: Date, default: null },
  lastCallSid: { type: String, default: '' },
  lastError: { type: String, default: '' }
}, { _id: false });

const wakeCallSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // الرقم الذي يُتّصل به — قد يخالف رقم الحساب
  phoneNumber: {
    type: String,
    required: true,
    trim: true,
    match: [/^\+[1-9]\d{6,14}$/, 'الرقم بصيغة دولية تبدأ بـ+']
  },
  prayer: { type: String, enum: PRAYERS, default: 'fajr' },
  // ساعةُ الاتصال بتوقيت صاحبه — "HH:MM"
  time: {
    type: String,
    required: true,
    match: [/^([01]?\d|2[0-3]):[0-5]\d$/, 'الوقت بصيغة HH:MM']
  },
  /**
   * فرقُ توقيت صاحبه عن UTC بالدقائق (مثال: +180 لتوقيت القدس صيفاً).
   *
   * ولا يُترك لتوقيت الخادم: الخادم قد يكون في قارّةٍ أخرى، فيرنّ
   * هاتفُ الفجر ظهراً. ويُرسله التطبيق من ساعة الجهاز نفسها.
   */
  utcOffsetMinutes: { type: Number, default: 0, min: -840, max: 840 },
  // أيام الأسبوع التي يعمل فيها — الفارغة تعني كل يوم
  days: {
    type: [{ type: String, enum: DAYS }],
    default: []
  },
  /**
   * كم دقيقةً يُعاد الاتصال حتى يُجيب — عشرٌ حدّاً أدنى.
   *
   * وهي مدّةٌ لا عدد: من نام عميقاً لا تنفعه ثلاث محاولاتٍ متلاحقة،
   * وإنما إلحاحٌ موزَّعٌ على وقتٍ يكفي لإيقاظه.
   */
  retryMinutes: { type: Number, default: 10, min: 10, max: 60 },
  // كم دقيقةً بين محاولةٍ وأخرى
  retryEveryMinutes: { type: Number, default: 2, min: 1, max: 15 },
  isActive: { type: Boolean, default: true },
  current: { type: attemptSchema, default: () => ({}) }
}, { timestamps: true });

// «المنبّهات المفعَّلة» — استعلامُ الدورة كلَّ دقيقة، فيلزمه فهرس
wakeCallSchema.index({ isActive: 1, time: 1 });
// «محاولاتٌ جارية تنتظر إعادة اتصال»
wakeCallSchema.index({ 'current.nextAttemptAt': 1 });

/**
 * هل يعمل منبّهٌ بهذه الأيام في هذا اليوم؟ الفارغة تعني كل يوم.
 *
 * ودالّةٌ ساكنة تأخذ القائمةَ لا طريقةٌ على الوثيقة: الدورةُ تقرأ
 * بـ`lean` فلا طرائقَ عندها، فكانت القاعدةُ تُعاد كتابتُها هناك —
 * وقاعدةٌ في موضعين تفترق.
 */
wakeCallSchema.statics.runsOn = function runsOn(days, dayName) {
  if (!days || days.length === 0) return true;
  return days.includes(dayName);
};

wakeCallSchema.statics.PRAYERS = PRAYERS;
wakeCallSchema.statics.DAYS = DAYS;

module.exports = mongoose.model('WakeCall', wakeCallSchema);
