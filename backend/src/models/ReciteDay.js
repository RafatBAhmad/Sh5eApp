const mongoose = require('mongoose');

/**
 * ما تلاه العضوُ في يومٍ واحد — صفٌّ لكل يوم.
 *
 * **واليومُ نصٌّ لا تاريخ** (`YYYY-MM-DD`) كما في `WakeCall`: المواظبةُ
 * تُحسَب بيوم صاحبها لا بيوم الخادم. ومن تلا العاشرةَ مساءً في فلسطين
 * فيومُه ذاك، ولو كان في غرينتش قد مضى. فلو خُزّن `Date` لَاحتاج كلُّ
 * قراءةٍ أن تُعيد قسمةَ الأيام على فارق التوقيت، ولَانقطعت سلسلةُ من
 * سافر.
 *
 * **وتُحفَظ أرقامُ الآيات لا عددُها**: من أعاد آيةً عشراً لم يتلُ عشراً.
 * فيُجمَع بـ`$addToSet`، والعددُ طولُ المجموعة.
 *
 * **ويُحفَظ هدفُ ذلك اليوم معه**: من رفع هدفَه من خمسٍ إلى عشرين اليومَ
 * لا تُهدَم مواظبةُ شهرٍ مضى لأنّ أيامَه لم تبلغ العشرين.
 */

/// سقفُ ما يُحفَظ من أرقام الآيات في اليوم الواحد.
///
/// وليس حدّاً على التلاوة: من بلغه فقد تلا أضعافَ أيّ هدفٍ يُضبَط،
/// والعدُّ بعده يقف ولا يُردّ عليه بخطأ. وهو حارسُ حجمِ الصفّ: بلا سقفٍ
/// يستطيع عميلٌ معطوبٌ أن يكتب ستّة آلافِ رقمٍ في صفٍّ واحد.
const MAX_DAY_AYAHS = 600;

const SOURCES = ['check', 'read'];

const reciteDaySchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // يومُ صاحبه بتوقيته — "YYYY-MM-DD"
  day: {
    type: String,
    required: true,
    match: [/^\d{4}-\d{2}-\d{2}$/, 'صيغة اليوم YYYY-MM-DD']
  },
  // أرقامُ الآيات بالترقيم المتّصل ١–٦٢٣٦ — وهو ترقيمُ المصحف المرفق
  ayahs: {
    type: [Number],
    default: []
  },
  // هدفُ ذلك اليوم كما كان ساعتَها
  goal: { type: Number, default: 5, min: 1, max: 300 },
  // كم آيةً جاءت من تسميعٍ مصحَّح، وكم من قراءةٍ مع القارئ — للعرض
  // ولمعرفة ما يفعله الناسُ فعلاً
  checked: { type: Number, default: 0, min: 0 },
  read: { type: Number, default: 0, min: 0 },
  lastAt: { type: Date, default: Date.now }
}, { timestamps: true });

// صفٌّ واحدٌ للعضو في اليوم — والفريدُ هو ما يجعل `upsert` آمناً مع
// طلبَين متزامنَين: الثاني يصطدم فيُعيد المحاولةَ على الصفّ نفسه
reciteDaySchema.index({ user: 1, day: 1 }, { unique: true });

/**
 * يومُ صاحبه نصّاً، من لحظةٍ وفارقِ توقيت بالدقائق.
 *
 * حسابٌ خالصٌ أُفرد ليُختبَر: خطؤه بساعةٍ يُقصّر سلسلةَ مواظبةٍ بيومٍ
 * كامل، ولا شيءَ في الشاشة يقول أين وقع.
 */
reciteDaySchema.statics.dayKey = function dayKey(at, utcOffsetMinutes = 0) {
  const offset = Number.isFinite(utcOffsetMinutes) ? utcOffsetMinutes : 0;
  const shifted = new Date(at.getTime() + offset * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
};

/// اليومُ الذي قبل هذا — على النصّ نفسِه
reciteDaySchema.statics.previousDay = function previousDay(day) {
  const at = new Date(`${day}T00:00:00.000Z`);
  at.setUTCDate(at.getUTCDate() - 1);
  return at.toISOString().slice(0, 10);
};

/**
 * طولُ سلسلةِ المواظبة المنتهيةِ اليوم.
 *
 * **ويومُ اليوم لا يُطالَب ببلوغ هدفه.** من هدفُه خمسٌ وقد تلا ثلاثاً
 * قبل أن ينام سلسلتُه قائمةٌ إلى أمس: ما زال في يومه بقيّة. فلو عُدّ
 * اليومُ كسائر الأيام لَرأى سلسلتَه تنهار كلَّ صباحٍ ثم تعود — وذلك
 * يُيئس لا يُحفّز.
 *
 * @param {Array<{day: string, ayahs: number, goal: number}>} days
 *   أيامٌ مرتّبةٌ من الأحدث إلى الأقدم
 * @param {string} today يومُ صاحبه الآن
 */
reciteDaySchema.statics.streakOf = function streakOf(days, today) {
  const met = new Map();
  days.forEach((d) => {
    if ((d.ayahs || 0) >= (d.goal || 1)) met.set(d.day, true);
  });

  let streak = 0;
  // إن بلغ اليومَ هدفَه حُسب، وإلّا بُدئ من أمس بلا كسرٍ للسلسلة
  let cursor = met.has(today) ? today : this.previousDay(today);
  while (met.has(cursor)) {
    streak += 1;
    cursor = this.previousDay(cursor);
  }
  return streak;
};

module.exports = mongoose.model('ReciteDay', reciteDaySchema);
module.exports.MAX_DAY_AYAHS = MAX_DAY_AYAHS;
module.exports.SOURCES = SOURCES;
