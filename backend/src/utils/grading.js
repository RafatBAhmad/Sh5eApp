/**
 * احتساب العلامة من الأخطاء.
 *
 * الشيخ في الحلقة لا يفكّر بعلامةٍ من مئة وهو يسمع؛ يعدّ ما وقع:
 *   الفتح    — توقّف الطالب فلقّنه الشيخ الكلمة أو الآية التالية
 *   التعتّة  — تردّد وتلعثم ثم مضى
 *   التنبيه  — نبّهه الشيخ على لحنٍ أو خطأ يسير فصحّحه
 * فيُدوّن العدد، ويُحتسب الباقي من مئة بأوزانٍ تضبطها الدار.
 *
 * الأوزان في إعدادات الدار لا في الشيفرة: دارٌ تشدّد في الفتح وأخرى
 * تتسامح، والقاعدة عندها لا عندنا.
 */

/** الأوزان الافتراضية — تُستعمل حين لا تضبط الدار قاعدتها */
const DEFAULT_RULES = {
  passScore: 60,
  openPenalty: 5,
  hesitationPenalty: 3,
  promptPenalty: 2,
  enabled: true,
  // حدُّ تنبيه العلامة الضعيفة (٠ = مُطفأ)
  lowScoreAlert: 60
};

/** عددٌ صحيح غير سالب، أو صفر */
const count = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * علامةٌ من مئة من عدد الأخطاء.
 *
 * @param {Object} errors {open, hesitation, prompt}
 * @param {Object} rules أوزان الدار
 * @returns {{score:number, passed:boolean, deduction:number}|null}
 *   null إن لم يُسجَّل خطأٌ ولا صفرٌ صريح — أي لم يُستعمل الاحتساب أصلاً
 */
function scoreFromErrors(errors, rules = {}) {
  if (!errors || typeof errors !== 'object') return null;

  const r = { ...DEFAULT_RULES, ...rules };
  const open = count(errors.open);
  const hesitation = count(errors.hesitation);
  const prompt = count(errors.prompt);

  // «لم يُسجَّل شيء» غير «سُجّل صفر»: الأولى لا تُحتسب، والثانية مئة
  const touched = ['open', 'hesitation', 'prompt']
    .some((k) => errors[k] !== undefined && errors[k] !== null && errors[k] !== '');
  if (!touched) return null;

  const deduction =
    open * r.openPenalty +
    hesitation * r.hesitationPenalty +
    prompt * r.promptPenalty;

  // التقريب إلى خانتين: أوزانٌ عشرية (رُبع درجة مثلاً) تُخرج في حساب
  // العشريات ٩٩٫٦٩٩٩٩٩ بدل ٩٩٫٧، فتُخزَّن علامةٌ مشوّهة
  const round2 = (n) => Math.round(n * 100) / 100;
  const score = round2(Math.max(0, Math.min(100, 100 - deduction)));
  return { score, passed: score >= r.passScore, deduction: round2(deduction) };
}

/** أخطاءٌ مُنقّاة للتخزين (أعداد صحيحة غير سالبة) */
const cleanErrors = (errors) => {
  if (!errors || typeof errors !== 'object') return undefined;
  const touched = ['open', 'hesitation', 'prompt']
    .some((k) => errors[k] !== undefined && errors[k] !== null && errors[k] !== '');
  if (!touched) return undefined;
  return {
    open: count(errors.open),
    hesitation: count(errors.hesitation),
    prompt: count(errors.prompt)
  };
};

/** قاعدة الدار مع سدّ الفراغات بالافتراضي */
const rulesOf = (institute) => ({
  ...DEFAULT_RULES,
  ...(institute?.gradingRules?.toObject
    ? institute.gradingRules.toObject()
    : institute?.gradingRules || {})
});

module.exports = { scoreFromErrors, cleanErrors, rulesOf, DEFAULT_RULES };
