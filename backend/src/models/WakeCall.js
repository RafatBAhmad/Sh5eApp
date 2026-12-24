const mongoose = require('mongoose');

/**
 * منبّهُ الصلاة بالاتصال الهاتفي.
 *
 * ولمَ اتصالٌ لا إشعار؟ لأن الإشعار يُطفَأ وصاحبُه نائم — يمدّ يده
 * فيُسكته ولا يستيقظ. والهاتفُ يرنّ حتى يُردّ عليه، **ثم يُعاد الاتصال
 * حتى يُجيب**: هذا هو الفرق كلُّه.
 *
 * وللمنبّه وجهان (`mode`):
 *
 * - `prayer`: يحسب الخادمُ وقتَ الصلاة كلَّ يومٍ من موقع صاحبه — والعصرُ
 *   يتقدّم ويتأخّر، فمن كتب ساعته بيده كتبها خطأً بعد أسبوعين. وحسابُه
 *   في `services/prayerTimes.js` بمكتبة `adhan` لا بمعادلةٍ من عندنا.
 * - `fixed`: ساعةٌ يختارها بيده لغرضٍ آخر (سحورٌ، وردٌ، دواء) ويُسمّيها
 *   بـ`label`.
 *
 * وكان الوجهُ الأوّلُ معدوماً، وكُتب هنا أنّ المواقيت «بابٌ مستقلّ إن
 * أُريد لاحقاً» — وقد أُريد (رأفت، ٢٤ ديسمبر ٢٠٢٦).
 */

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'custom'];
const MODES = ['prayer', 'fixed'];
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
  /**
   * `prayer`: الوقتُ محسوبٌ كلَّ يومٍ من الموقع. `fixed`: ساعةٌ بيده.
   *
   * والافتراضُ `fixed` لا `prayer`: المنبّهاتُ المحفوظةُ قبل هذا الحقل
   * كلُّها ساعاتٌ كُتبت بالأيدي، فلو كان الافتراضُ الحسابَ لَتبدّل وقتُها
   * كلُّها في أوّل تحديثٍ من غير أن يطلب أحد.
   */
  mode: { type: String, enum: MODES, default: 'fixed' },
  /**
   * ساعةُ الاتصال بتوقيت صاحبه — "HH:MM". وفي وجه `prayer` تُهمَل.
   *
   * ومطلوبةٌ في `fixed` وحده: منبّهُ الصلاة لا ساعةَ له تُكتب.
   */
  time: {
    type: String,
    required: [
      function requiredForFixed() { return this.mode !== 'prayer'; },
      'الوقت مطلوب'
    ],
    match: [/^([01]?\d|2[0-3]):[0-5]\d$/, 'الوقت بصيغة HH:MM']
  },
  /**
   * اسمُ المنبّه حين لا يكون لصلاة — «سحور»، «وِرد العشاء»، «دواء».
   *
   * ويُقال في المكالمة نفسِها، فلذلك يُقصَر ويُهذَّب: نصٌّ طويلٌ يُنطَق
   * في أذن نائمٍ لا يُفهَم منه شيء.
   */
  label: { type: String, default: '', trim: true, maxlength: 40 },
  /**
   * موقعُ الحساب — يُحفَظ بإحداثيّه لا باسم مدينةٍ من جدول.
   *
   * فمن جدول منبّهه على «رام الله» ثم حُذفت من الجدول بقي منبّهُه يرنّ
   * في وقته. والاسمُ يُحفَظ للعرض وحده.
   */
  location: {
    latitude: { type: Number, default: null, min: -90, max: 90 },
    longitude: { type: Number, default: null, min: -180, max: 180 },
    cityLabel: { type: String, default: '', trim: true, maxlength: 60 }
  },
  /** طريقةُ الحساب — مفاتيحُها في `services/prayerTimes.js` */
  method: { type: String, default: 'jordan', trim: true },
  /** مذهبُ حساب العصر — والفرقُ بينهما قريبٌ من ساعة، فلا يُهمَل */
  madhab: { type: String, enum: ['shafi', 'hanafi'], default: 'shafi' },
  /**
   * دقائقُ قبل الأذان (سالبة) أو بعده (موجبة).
   *
   * ومن أراد أن يستيقظ قبل الفجر بعشرٍ ليتوضّأ لا يُطلَب منه أن يحسب
   * الطرحَ بنفسه كلَّ يوم.
   */
  offsetMinutes: { type: Number, default: 0, min: -120, max: 120 },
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

/**
 * هل يصلح المنبّه للحساب؟ — وجهُ `prayer` يحتاج صلاةً لها وقتٌ وموقعاً.
 *
 * و`custom` ليست صلاةً فلا وقتَ لها يُحسب؛ ومنبّهٌ بلا موقعٍ لا يُحسب
 * وقتُه فيُترك ساكتاً — وذاك أهونُ من رنينٍ على إحداثيٍّ مُفترَض.
 */
wakeCallSchema.statics.canCompute = function canCompute(alarm) {
  if (!alarm || alarm.mode !== 'prayer') return false;
  if (!PRAYERS.includes(alarm.prayer) || alarm.prayer === 'custom') return false;
  const lat = alarm.location?.latitude;
  const lng = alarm.location?.longitude;
  return typeof lat === 'number' && typeof lng === 'number';
};

wakeCallSchema.statics.PRAYERS = PRAYERS;
wakeCallSchema.statics.MODES = MODES;
wakeCallSchema.statics.DAYS = DAYS;

module.exports = mongoose.model('WakeCall', wakeCallSchema);
