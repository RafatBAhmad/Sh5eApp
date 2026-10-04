/**
 * تواريخُ لقاءات الفصل — من أيام الحلقة وتاريخِ بدء الفصل.
 *
 * فاللقاءُ ليس رقماً مجرّداً: حلقةٌ دوامُها السبت والثلاثاء والخميس،
 * وفصلُها يبدأ في يومٍ معلوم — فاللقاءُ الأوّل أوّلُ سبتٍ أو ثلاثاءٍ أو
 * خميسٍ يقع في ذلك اليوم أو بعده، والثاني ما يليه من أيامها، وهكذا.
 *
 * وبهذا يعرف الطالبُ متى لقاؤه لا رقمَه فقط، ويعرف الشيخُ أيَّ لقاءٍ
 * يُسجّل اليومَ بلا عدٍّ على أصابعه.
 *
 * **وهو حسابٌ لا تخزين**: لو خُزّنت التواريخ لَتجمّدت عند تبديل أيام
 * الدوام أو تاريخِ البدء، فيبقى في الجدول تاريخٌ لا يوافق حلقتَه.
 */

/**
 * مفاتيحُ الأيام على ترتيب `getUTCDay` — الأحدُ أوّلها.
 *
 * **وهي الأصلُ و`DAY_INDEX` مشتقٌّ منها**، لا العكس: من كتب الترتيبَ
 * باستخراج مفاتيح `DAY_INDEX` وترتيبها بقيمها أصاب اليومَ وأخطأ الغدَ —
 * فلو زيد لليوم اسمٌ ثانٍ (`sun` مع `sunday`) لَدخل في الترتيب اسمان
 * ليومٍ واحد، فتُكتَب أيامُ الخطة مثنّاةً بلا بيان.
 */
const DAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
];

const DAY_INDEX = DAY_KEYS.reduce(
  (out, key, at) => Object.assign(out, { [key]: at }), {}
);

/** أسماءُ الأيام بالعربية على ترتيب `getUTCDay` */
const DAY_NAMES = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت'
];

/**
 * **ولا يُستدعى من هذا الملفّ نموذجٌ أبداً.**
 *
 * فالنماذجُ تقرأ منه (`Institute` منطقتَها الافتراضية، و`StudyPlan`
 * أقصى لقاءاته ومفاتيحَ أيامه) — فلو قرأ منها لَدار الاستدعاءُ على
 * نفسه، ودورانُ الاستدعاء في CommonJS لا يرمي خطأً: يُسلِّم كائناً
 * نصفَ مبنيٍّ، فيُقرأ `undefined` موضعَ رقمٍ أو قائمةٍ **بلا بيان**.
 */
/**
 * **أقصى ما يُحفَظ من لقاءات الفصل** — وهو حدُّ `term.totalMeetings` في
 * النموذج، وحدُّ ما تُنتِجه `meetingDates` حين لا يُطلَب عددٌ بعينه.
 *
 * ومن مصدرٍ واحد: لو كُتب في النموذج ورُفع ههنا لَخرج حسابٌ يرفضه
 * الحفظُ، ولو كُتب ههنا ورُفع هناك لَقُصر الجوابُ عمّا يُحفَظ.
 */
const MAX_MEETINGS = 500;

/** يومٌ واحدٌ بالأجزاء من الثانية */
const DAY_MS = 24 * 60 * 60 * 1000;

/** أوّلُ اليوم بتوقيت UTC — فالمقارنةُ بالأيام لا بالساعات */
const utcDay = (value) => {
  const d = value ? new Date(value) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

/**
 * أرقامُ أيام الأسبوع من أسمائها.
 *
 * وتُقبل `['saturday']` كما تُقبل `[{ day: 'saturday' }]` — جدولُ الحلقة
 * يحمل الساعاتِ مع اليوم، وأيامُ الخطة أسماءٌ مجرّدة.
 */
function dayIndexes(days = []) {
  return [...new Set(
    (Array.isArray(days) ? days : [])
      .map((d) => DAY_INDEX[String(d && d.day ? d.day : d).toLowerCase()])
      .filter((i) => Number.isInteger(i))
  )];
}

/**
 * **أيامُ جدولِ حلقةٍ مجرّدةً من ساعاته** — ومرتَّبةً على الأسبوع.
 *
 * فجدولُ الحلقة `[{ day, time }]`، وأيامُ الخطة أسماءٌ مجرّدة. وكان
 * التجريدُ يُكتَب في موضعين (`inheritedDays` و`getStudentPlan`) بترشيحٍ
 * مكرَّر، فيُجمَع ههنا: ومن زاد ثالثاً أخذه من مصدره.
 *
 * **ويُنقّى بـ`dayIndexes`** فلا يخرج منه إلّا يومٌ يعرفه الحساب
 * ويَقبله الحفظ — فجدولٌ فيه `{ day: 7 }` أو `{ time }` بلا يومٍ
 * لا يُخرج شيئاً.
 */
function dayKeysOf(schedule = []) {
  return dayIndexes(schedule).sort((a, b) => a - b).map((i) => DAY_KEYS[i]);
}

/**
 * تواريخُ اللقاءات بالترتيب.
 *
 * **ولها حدّان: عددٌ ونهايةُ فصل** — ويقف عند أقربهما.
 *
 * وكان العددُ وحدَه هو الحدّ، فإن وُرّث عددٌ لا يسعه الفصلُ امتدّت
 * التواريخُ بعد نهايته بلا أن يقول أحدٌ شيئاً: فصلٌ من ١/١٠ إلى ١/١١
 * أيامُه ثلاثاءُ وخميس يسع تسعةَ لقاءات، فإن طُلب عشرون خرج أحدَ عشرَ
 * لقاءً عن الفصل، آخرُها بعد نهايته بشهرٍ وأسبوع — تواريخُ تُقرأ ولا
 * تصدق.
 *
 * **وبلا عددٍ تُعطي ما يسعه الفصل**، وبه يُشتقّ عددُ اللقاءات من
 * الأيام والمدى بدل أن يُكتَب بيدٍ قد تُخطئ.
 *
 * @param {Object} args
 * @param {Date|string} args.startDate بدءُ الفصل
 * @param {Date|string} [args.endDate] نهايتُه — لا يُتجاوَز، وهي معدودة
 * @param {Array} args.days أيامُ اللقاءات — نصوصٌ إنجليزية أو `{ day }`
 * @param {number} [args.count] كم لقاءً يُطلَب — وبلا نهايةٍ فهو لازم
 * @returns {Date[]} بطول `count` أو أقصر إن بلغ النهايةَ أو تعذّر الحساب
 */
function meetingDates({ startDate, endDate, days = [], count = 0 } = {}) {
  const want = Math.max(0, Math.trunc(Number(count) || 0));

  const wanted = dayIndexes(days);
  if (wanted.length === 0) return [];

  const cursor = utcDay(startDate);
  if (!cursor) return [];

  // ونهايةٌ غيرُ مقروءةٍ كلا نهاية — فلا تُحسَب حدّاً ولا تُسقط الحساب
  const stop = endDate ? utcDay(endDate) : null;

  // **ولا عددَ ولا نهاية: لا شيءَ يحدّ الدوران.** فلا يُخمَّن له حدّ
  if (want === 0 && !stop) return [];

  /**
   * **وأقصى اللقاءات حدٌّ على الدوران أيضاً، لا على الحفظ وحدَه.**
   *
   * فبلا عددٍ كان الحدُّ أيامَ المدّة وحدَها — ومدّةُ الفصل تُكتب بيدٍ.
   * فنهايةٌ في سنة ٩٩٩٩ — سهوُ إصبعٍ في حقل تاريخ — تُدوِّر الحلقةَ
   * ملايينَ المرّات وتبني مصفوفةً بحجمها، **في كلّ حفظٍ لخطة**: وهي
   * تُنادى من `meetingsFitting` في كلّ إنشاءٍ وتعديل.
   *
   * ولا يُرَدّ الطلبُ ههنا: هذا حسابٌ، وردُّ ما لا يُعقَل شأنُ من يسأل.
   * وإنّما يُقصَر الجوابُ على ما يُحفَظ أصلاً — فما زاد على `MAX_MEETINGS`
   * لا موضعَ له في خطةٍ على كلّ حال.
   */
  const limit = Math.min(want > 0 ? want : MAX_MEETINGS, MAX_MEETINGS);

  // حدُّ الدوران بالأيام: أسوأُ الحالات يومٌ واحدٌ في الأسبوع، فسبعةُ
  // أضعافِ الحدّ وأسبوعٌ زيادة. والنهايةُ أيامُها معدودة. وأيُّهما
  // أقصرُ يكفي، فلا يدور بلا نهاية
  const byLimit = limit * 7 + 7;
  const byEnd = stop
    ? Math.floor((stop.getTime() - cursor.getTime()) / DAY_MS) + 1
    : Infinity;
  const steps = Math.min(byLimit, byEnd);

  const out = [];
  for (let step = 0; step < steps; step += 1) {
    if (out.length >= limit) break;
    if (wanted.includes(cursor.getUTCDay())) out.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/**
 * **كم لقاءً يسع الفصلُ** على أيامه — صفرٌ لما لا يُحسَب.
 *
 * وبه يُقترَح العددُ على صاحب الخطة، ويُنبَّه إن كتب ما لا يسعه.
 *
 * **وأقصاه `MAX_MEETINGS`** ولو وسع الفصلُ أكثرَ: ما لا يُحفَظ لا
 * يُقترَح. ولا يكون ذلك في فصلٍ معقول — خمسُمئةِ لقاءٍ على يومين
 * تسعُ سنين — وإنّما في نهايةٍ كُتبت سهواً.
 */
function meetingsFitting({ startDate, endDate, days = [] } = {}) {
  if (!endDate) return 0;
  return meetingDates({ startDate, endDate, days }).length;
}

/** اسمُ يوم التاريخ بالعربية — و`''` لما ليس تاريخاً */
function dayName(date) {
  const d = date ? new Date(date) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return DAY_NAMES[d.getUTCDay()] || '';
}

module.exports = {
  meetingDates,
  dayKeysOf,
  meetingsFitting,
  dayIndexes,
  dayName,
  DAY_NAMES,
  DAY_KEYS,
  DAY_INDEX,
  MAX_MEETINGS
};
