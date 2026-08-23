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
const CUMULATIVE = 10; // أول سرد تراكمي عند عشرة أجزاء، ثم مع كل كتلة

/** أطول تتابع من الجزء الأول: [1,2,3,7] → 3 */
function consecutiveFromFirst(parts) {
  const set = new Set(parts.map(Number));
  let n = 0;
  while (set.has(n + 1) && n < TOTAL_JUZ) n += 1;
  return n;
}

/** أطول تتابع من الجزء الثلاثين نزولاً: [30,29,28,20] → 3 */
function consecutiveFromLast(parts) {
  const set = new Set(parts.map(Number));
  let n = 0;
  while (set.has(TOTAL_JUZ - n) && n < TOTAL_JUZ) n += 1;
  return n;
}

/**
 * اتجاه حفظ الطالب: من الجزء الأول صعوداً أم من الثلاثين نزولاً.
 *
 * يُستنبط من المحفوظ نفسه فلا يحتاج إعداداً يضبطه أحد: من حفظ 30 و29 و28
 * اتجاهه نزولاً بيّن. وعند التساوي (أو لا شيء بعد) الافتراض صعوداً.
 */
function memorizationDirection(parts = []) {
  return consecutiveFromLast(parts) > consecutiveFromFirst(parts)
    ? 'desc'
    : 'asc';
}

/** مفتاح ثابت للمتطلب — يُطابق سجلّات السرد المنجزة */
const keyOf = (type, from, to) => `${type}:${from}-${to}`;

/**
 * كل متطلبات السرد المستحقة حتى جزء معيّن، بالترتيب الذي تُؤدّى به.
 * @param {number} upTo أعلى جزء متتالٍ أتمّه الطالب
 */
function requirementsUpTo(upTo, direction = 'asc') {
  const out = [];
  const desc = direction === 'desc';

  for (let m = BLOCK; m <= upTo; m += BLOCK) {
    // في الاتجاه النازل تُعدّ الكتل من الثلاثين إلى الوراء:
    // 26–30 ثم 21–25 ثم 16–20 … فتوافق ترتيب حفظه لا عكسه
    const from = desc ? TOTAL_JUZ - m + 1 : m - BLOCK + 1;
    const to = desc ? TOTAL_JUZ - m + BLOCK : m;
    out.push({
      type: 'block_review',
      from,
      to,
      key: keyOf('block_review', from, to),
      label: `سرد الأجزاء ${from}–${to} في جلسة واحدة`
    });

    // التراكمي يجمع كل ما حفظه حتى الآن: من العاشر فصاعداً مع كل كتلة
    if (m >= CUMULATIVE) {
      const cFrom = desc ? TOTAL_JUZ - m + 1 : 1;
      const cTo = desc ? TOTAL_JUZ : m;
      out.push({
        type: 'cumulative_review',
        from: cFrom,
        to: cTo,
        key: keyOf('cumulative_review', cFrom, cTo),
        label: `سرد تراكمي من الجزء ${cFrom} إلى ${cTo}`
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
function sardStatus({ memorizedParts = [], reviews = [], direction = null } = {}) {
  const dir = direction || memorizationDirection(memorizedParts);
  const memorizedUpTo = dir === 'desc'
    ? consecutiveFromLast(memorizedParts)
    : consecutiveFromFirst(memorizedParts);

  // السرود المنجزة (ناجحة) كمفاتيح للمطابقة السريعة
  const done = new Set(
    reviews
      .filter((r) => r && r.from && r.to)
      .map((r) => keyOf(r.kind, r.from, r.to))
  );

  const required = requirementsUpTo(memorizedUpTo, dir).map((r) => ({
    ...r,
    completed: done.has(r.key)
  }));

  const pending = required.filter((r) => !r.completed);
  const blockedBy = pending.length > 0 ? pending[0] : null;

  // الجزء التالي في مسار الحفظ. في الاتجاه النازل هو ما دون آخر محفوظ:
  // من حفظ 30…16 التالي عنده 15.
  //
  // المساران مستقلّان: كان السرد المستحق يُخفي الجزء التالي فيقرأ الطالب
  // تقريره ولا يدري ما يحفظ. السرد يبقى مستحقاً يُنبَّه عليه، والحفظ
  // يمضي في طريقه.
  const nextJuz = memorizedUpTo >= TOTAL_JUZ
    ? null
    : (dir === 'desc' ? TOTAL_JUZ - memorizedUpTo : memorizedUpTo + 1);

  // كم بقي على المحطة القادمة (كتلة خماسية أو تراكمي عشري)
  const nextMilestone = memorizedUpTo < TOTAL_JUZ
    ? Math.min(TOTAL_JUZ, (Math.floor(memorizedUpTo / BLOCK) + 1) * BLOCK)
    : null;

  return {
    memorizedUpTo,
    direction: dir,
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
    // مسار الحفظ: ما الجزء التالي؟ — يُعرض ولو كان عليه سردٌ مستحق
    nextMemorizationAction: nextJuz
      ? `حفظ الجزء ${nextJuz} ثم سرده كاملاً`
      : 'أتمّ الثلاثين جزءاً — بارك الله فيه',
    // مسار السرد: ما المستحق عليه الآن؟
    nextSardAction: blockedBy ? blockedBy.label : 'لا سردَ مستحقّاً الآن',
    // ماذا يفعل الطالب الآن؟ جملة واحدة تُعرض في التقرير
    nextAction: blockedBy
      ? blockedBy.label
      : (nextJuz
          ? `حفظ الجزء ${nextJuz} ثم سرده كاملاً`
          : 'أتمّ الثلاثين جزءاً — بارك الله فيه')
  };
}

/**
 * سرد ما قبل التطبيق في صورة سجلّات سرد.
 *
 * الدار تعمل قبل التطبيق: ينضم الطالب وقد سرد عشرة أجزاء في حلقته، فلو
 * بدأنا به من الصفر لأُلزم بسردها ثانيةً. تُسجَّل الإدارة الأجزاء التي
 * سردها، ونعتبر كل محطة يغطّيها ما سُجّل منجزةً.
 *
 * @param {number[]} sardedParts الأجزاء التي سردها قبل الانضمام
 * @param {string} direction اتجاه حفظه (asc/desc)
 * @returns {Array<{kind:string, from:number, to:number}>}
 */
function priorSardReviews(sardedParts = [], direction = 'asc') {
  const set = new Set(sardedParts.map(Number));
  if (set.size === 0) return [];

  return requirementsUpTo(TOTAL_JUZ, direction)
    .filter((r) => {
      for (let n = r.from; n <= r.to; n += 1) {
        if (!set.has(n)) return false;
      }
      return true;
    })
    .map((r) => ({ kind: r.type, from: r.from, to: r.to }));
}

module.exports = {
  sardStatus,
  priorSardReviews,
  requirementsUpTo,
  consecutiveFromFirst,
  consecutiveFromLast,
  memorizationDirection,
  TOTAL_JUZ,
  BLOCK,
  CUMULATIVE
};
