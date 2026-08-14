/**
 * محرك السرد التدريجي (المراجعة التراكمية).
 *
 * القاعدة التي تسير عليها الدار:
 *   ١) الطالب يسمّع آيات/صفحات حتى يُتمّ جزءاً، ثم **يسرد الجزء** كاملاً.
 *      إن نجح انتقل للجزء التالي.
 *   ٢) عند إتمام كل **خمسة أجزاء متتالية** يلزمه سرد الخمسة في جلسة واحدة.
 *   ٣) عند كل **عشرة أجزاء** يلزمه — بعد سرد الكتلة الخماسية — سردٌ تراكمي
 *      من الجزء الأول إلى العاشر (ثم 1→20 عند العشرين، وهكذا).
 *
 * مثال: يُنهي 10 → يسرد 6-10 (كتلة) ثم 1-10 (تراكمي) ثم ينتقل للحادي عشر.
 *
 * المتطلب المستحق يحجب الانتقال للجزء التالي حتى يجتازه.
 */

const TOTAL_JUZ = 30;
const BLOCK = 5; // كل خمسة أجزاء → سرد كتلة
const CUMULATIVE = 10; // كل عشرة أجزاء → سرد تراكمي من الأول

/** أطول تتابع من الجزء الأول: [1,2,3,7] → 3 */
function consecutiveFromFirst(parts) {
  const set = new Set(parts.map(Number));
  let n = 0;
  while (set.has(n + 1) && n < TOTAL_JUZ) n += 1;
  return n;
}

/** مفتاح ثابت للمتطلب — يُطابق سجلّات السرد المنجزة */
const keyOf = (type, from, to) => `${type}:${from}-${to}`;

/**
 * كل متطلبات السرد المستحقة حتى جزء معيّن، بالترتيب الذي تُؤدّى به.
 * @param {number} upTo أعلى جزء متتالٍ أتمّه الطالب
 */
function requirementsUpTo(upTo) {
  const out = [];
  for (let m = BLOCK; m <= upTo; m += BLOCK) {
    out.push({
      type: 'block_review',
      from: m - BLOCK + 1,
      to: m,
      key: keyOf('block_review', m - BLOCK + 1, m),
      label: `سرد الأجزاء ${m - BLOCK + 1}–${m} في جلسة واحدة`
    });
    if (m % CUMULATIVE === 0) {
      out.push({
        type: 'cumulative_review',
        from: 1,
        to: m,
        key: keyOf('cumulative_review', 1, m),
        label: `سرد تراكمي من الجزء 1 إلى ${m}`
      });
    }
  }
  return out;
}

/**
 * حالة السرد للطالب.
 *
 * @param {Object} args
 * @param {number[]} args.memorizedParts الأجزاء المُتقنة (تسميع + محفوظ سابق)
 * @param {Array}  args.reviews سجلّات سرد ناجحة: [{ kind, from, to }]
 * @returns {Object} حالة مفصّلة تُعرض في تقرير الطالب
 */
function sardStatus({ memorizedParts = [], reviews = [] } = {}) {
  const memorizedUpTo = consecutiveFromFirst(memorizedParts);

  // السرود المنجزة (ناجحة) كمفاتيح للمطابقة السريعة
  const done = new Set(
    reviews
      .filter((r) => r && r.from && r.to)
      .map((r) => keyOf(r.kind, r.from, r.to))
  );

  const required = requirementsUpTo(memorizedUpTo).map((r) => ({
    ...r,
    completed: done.has(r.key)
  }));

  const pending = required.filter((r) => !r.completed);
  const blockedBy = pending.length > 0 ? pending[0] : null;

  // الجزء التالي المسموح بحفظه — محجوب ما دام هناك سرد مستحق
  const nextJuz = blockedBy
    ? null
    : (memorizedUpTo < TOTAL_JUZ ? memorizedUpTo + 1 : null);

  // كم بقي على المحطة القادمة (كتلة خماسية أو تراكمي عشري)
  const nextMilestone = memorizedUpTo < TOTAL_JUZ
    ? Math.min(TOTAL_JUZ, (Math.floor(memorizedUpTo / BLOCK) + 1) * BLOCK)
    : null;

  return {
    memorizedUpTo,
    totalJuz: TOTAL_JUZ,
    blockSize: BLOCK,
    cumulativeEvery: CUMULATIVE,
    // كل المتطلبات حتى الآن مع حالة كل منها
    milestones: required,
    completedCount: required.length - pending.length,
    pending,
    // المتطلب الذي يحجب التقدّم الآن (null = الطريق سالك)
    blockedBy,
    isBlocked: !!blockedBy,
    nextJuz,
    nextMilestone,
    partsToNextMilestone: nextMilestone ? nextMilestone - memorizedUpTo : null,
    // ماذا يفعل الطالب الآن؟ جملة واحدة تُعرض في التقرير
    nextAction: blockedBy
      ? blockedBy.label
      : (nextJuz
          ? `حفظ الجزء ${nextJuz} ثم سرده كاملاً`
          : 'أتمّ الثلاثين جزءاً — بارك الله فيه')
  };
}

module.exports = {
  sardStatus,
  requirementsUpTo,
  consecutiveFromFirst,
  TOTAL_JUZ,
  BLOCK,
  CUMULATIVE
};
