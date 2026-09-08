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

const DAY_INDEX = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6
};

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
 * تواريخُ اللقاءات بالترتيب.
 *
 * @param {Object} args
 * @param {Date|string} args.startDate بدءُ الفصل
 * @param {Array} args.days أيامُ الحلقة — نصوصٌ إنجليزية أو `{ day }`
 * @param {number} args.count كم لقاءً يُطلَب
 * @returns {Date[]} بطول `count` أو أقصر إن تعذّر الحساب
 */
function meetingDates({ startDate, days = [], count = 0 } = {}) {
  const want = Math.max(0, Math.trunc(Number(count) || 0));
  if (want === 0) return [];

  // تُقبل `['saturday']` كما تُقبل `[{ day: 'saturday' }]` — جدولُ الحلقة
  // يحمل الساعاتِ مع اليوم، ومن يستدعيها قد يُمرّر الأيامَ مجرّدة
  const wanted = [...new Set(
    (Array.isArray(days) ? days : [])
      .map((d) => DAY_INDEX[String(d && d.day ? d.day : d).toLowerCase()])
      .filter((i) => Number.isInteger(i))
  )];
  if (wanted.length === 0) return [];

  const start = startDate ? new Date(startDate) : null;
  if (!start || Number.isNaN(start.getTime())) return [];

  const cursor = new Date(Date.UTC(
    start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()
  ));

  const out = [];
  // حدُّ الدوران: أسوأُ الحالات يومٌ واحدٌ في الأسبوع، فسبعةُ أضعافِ
  // العدد وأسبوعٌ زيادة تكفي ولا تدور بلا نهاية
  const limit = want * 7 + 7;
  for (let step = 0; step < limit && out.length < want; step += 1) {
    if (wanted.includes(cursor.getUTCDay())) out.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/** اسمُ يوم التاريخ بالعربية — و`''` لما ليس تاريخاً */
function dayName(date) {
  const d = date ? new Date(date) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return DAY_NAMES[d.getUTCDay()] || '';
}

module.exports = { meetingDates, dayName, DAY_NAMES, DAY_INDEX };
