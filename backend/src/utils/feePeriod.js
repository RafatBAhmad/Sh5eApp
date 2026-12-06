/**
 * **حسابُ شهور الرسوم — خالصاً بلا قاعدةٍ ولا ساعةِ خادم.**
 *
 * رسومُ الدار شهرية: لكلِّ شهرٍ مبلغُه ويومُ استحقاقه. ومن مضى يومُ
 * استحقاقِ شهرِه ولم يُتِمَّ دفعَه فهو **متأخّر**.
 *
 * ويُحسَب ههنا وحدَه لثلاثة أسباب:
 *
 *   **الشهرُ ليس ثلاثين يوماً.** فمن حسب «الشهرَ الماضي» بطرح ٣٠ يوماً
 *   أخطأ في شباط وفي كلِّ شهرٍ ذي واحدٍ وثلاثين. والعدّ ههنا بالسنة
 *   والشهر لا بالأيام.
 *
 *   **ويومُ الاستحقاقِ قد لا يقع في الشهر.** دارٌ استحقاقُها في
 *   الثلاثين: فشباطُ لا ثلاثين فيه. فيُقصَر على آخر يومٍ فيه، ولا
 *   يُترَك `new Date(2026, 1, 30)` ينزلق إلى آذار **فيصير الشهرُ غيرَ
 *   متأخّرٍ أبداً حتى ينقضي الذي بعده**.
 *
 *   **والدارُ لها توقيتُها.** فالخادمُ على UTC، ولو قيس الاستحقاقُ به
 *   لَصار الطالبُ متأخّراً قبل أن يَطلع يومُه عند أهله.
 */

/** شهرٌ مُعرَّفٌ برقمٍ واحد: `سنة×١٢ + (شهر−١)` — به تُقارَن الشهورُ وتُطرَح */
const monthOrd = (year, month) => Number(year) * 12 + (Number(month) - 1);

/** والعكس: من الرقمِ إلى `{year, month}` */
const fromOrd = (ord) => ({
  year: Math.floor(ord / 12),
  month: (ord % 12) + 1
});

/** أصحيحٌ هذا الشهر؟ — `{year, month}` بشهرٍ من ١ إلى ١٢ وسنةٍ معقولة */
const isValidMonth = (year, month) => {
  const y = Number(year);
  const m = Number(month);
  return (
    Number.isInteger(y) && y >= 2000 && y <= 2100
    && Number.isInteger(m) && m >= 1 && m <= 12
  );
};

/** كم يوماً في هذا الشهر — وشباطُ الكبيسُ معدودٌ على وجهه */
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * **يومُ استحقاقِ شهرٍ بعينه** — ويُقصَر على آخر الشهر إن تجاوزه.
 *
 * @returns {Date} منتصفُ ليلِ اليوم التالي للاستحقاق بتوقيت UTC: فما
 *          دام اليومُ قائماً فليس صاحبُه متأخّراً.
 */
const dueCutoff = (year, month, dueDay) => {
  const day = Math.min(
    Math.max(1, Math.trunc(Number(dueDay)) || 1),
    daysInMonth(year, month)
  );
  // الحدُّ أوّلُ اليوم الذي بعده: المتأخّرُ من انقضى يومُه كلُّه
  return new Date(Date.UTC(year, month - 1, day + 1));
};

/**
 * شهورُ الفصل بين تاريخين — من شهرِ البداية إلى شهرِ النهاية، شاملةً.
 *
 * @returns {Array<{year:number, month:number}>} مرتَّبةً تصاعداً، وفارغةٌ
 *          إن لم يصحَّ المدى. **والحدُّ خمسُ سنواتٍ**: مدىً مفتوحٌ أو
 *          تاريخٌ في سنة ٩٩٩٩ (سهوُ إصبعٍ في حقل تاريخ) كان يُولّد
 *          مئةَ ألفِ شهرٍ تُحسَب لكلّ طالب.
 */
const monthsBetween = (from, to) => {
  const a = from instanceof Date ? from : new Date(from);
  const b = to instanceof Date ? to : new Date(to);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return [];
  const first = monthOrd(a.getUTCFullYear(), a.getUTCMonth() + 1);
  const last = monthOrd(b.getUTCFullYear(), b.getUTCMonth() + 1);
  if (last < first) return [];
  const span = Math.min(last - first, 59);
  const out = [];
  for (let i = 0; i <= span; i += 1) out.push(fromOrd(first + i));
  return out;
};

/**
 * **حالُ شهرٍ لطالب.**
 *
 * @param {object}  input
 * @param {number}  input.due        المستحقُّ عليه في هذا الشهر
 * @param {number}  input.paid       ما دفعه منه
 * @param {Date}    input.cutoff     حدُّ التأخّر (من `dueCutoff`)
 * @param {Date}    input.now        اللحظةُ الآن
 * @returns {{state:'exempt'|'paid'|'partial'|'due'|'late', remaining:number}}
 */
const monthState = ({ due, paid, cutoff, now }) => {
  const owed = Math.max(0, Number(due) || 0);
  const got = Math.max(0, Number(paid) || 0);
  // **ولا رسمَ عليه فلا حالَ له**: المعفى ليس «مدفوعاً» ولا «متأخّراً»،
  // وخلطُه بالمدفوع يَرفع المحصَّلَ بما لم يُقبَض
  if (owed === 0) return { state: 'exempt', remaining: 0 };

  const remaining = Math.round((owed - got) * 100) / 100;
  if (remaining <= 0) return { state: 'paid', remaining: 0 };

  // **والمتأخّرُ يسبق الجزئيّ**: من دفع بعضَه ومضى يومُه فهو متأخّرٌ
  // بالباقي — ولو قيل «جزئيّ» لَسقط من قائمة من يُذكَّر
  const past = cutoff instanceof Date && now instanceof Date && now >= cutoff;
  if (past) return { state: 'late', remaining };
  return { state: got > 0 ? 'partial' : 'due', remaining };
};

/**
 * **يومُ الدار تاريخاً يُقارَن** — من `ymd` التي يردّها `zonedNow`.
 *
 * فالمقارنةُ تقويميّةٌ لا لحظيّة: «أمضى الخامسُ عند أهل الدار؟» لا
 * «أمضى عند الخادم؟». و`dueCutoff` يردّ منتصفَ ليلٍ بـUTC، فيُبنى
 * هذا مثلَه ليستويا.
 *
 * @param {string} ymd بصيغة `YYYY-MM-DD`
 * @returns {Date} و`Invalid Date` لنصٍّ لا يصحّ — و`monthState` يقرؤه
 *          «لم يمضِ» فلا يُتَّهم أحدٌ بتأخّرٍ لتعذُّرِ قراءة تاريخ
 */
const todayOf = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return new Date(NaN);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
};

module.exports = {
  todayOf,
  monthOrd,
  fromOrd,
  isValidMonth,
  daysInMonth,
  dueCutoff,
  monthsBetween,
  monthState
};
