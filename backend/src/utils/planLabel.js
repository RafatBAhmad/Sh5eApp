const { surahLabel, ayahLabel } = require('./surahs');
const { surahAyahOf } = require('./ayahs');

/**
 * وصفُ مقرَّر اللقاء — يُقرأ في بطاقة اللقاء وفي كشف الحضور سواءً.
 *
 * وكان لكلٍّ وصفُه: بطاقةُ اللقاء تقول «الصفحة ٥٤٢ — المجادلة»، وكشفُ
 * الحضور يقول «الصفحة ٥٤٢» وحدها — والشيخُ يفتح الكشفَ ليُسجّل، فلا
 * يعرف ما يُسمّع حتى يفتح المصحف أو يرجع إلى شاشةٍ أخرى.
 *
 * فجُمع الوصفان في موضعٍ واحد: لا يفترقان بعد اليوم.
 */

/** أوصافُ نصفَي الصفحة كما تُقال */
const HALF_NAME = ['الأعلى', 'الأسفل'];

/**
 * **موضعُ النصف إن كان — و`null` ليس موضعاً.**
 *
 * ولا يستقيم هنا `?? undefined`: ما يُقرأ من قاعدة البيانات يعود
 * `null` لا `undefined` (هكذا تُخرج Mongoose حقلاً لم يُكتب)، وكلُّ
 * جدولٍ قُسّم بالصفحات يحمل الحقول أربعتَها فارغةً. فلو قيس بـ
 * `!== undefined` لَحُسبت **كلُّ** خطط الدار القديمة مقسومةً بالأنصاف،
 * فقُرئت «نصف صفحة ٣٤٢ ()» — بقوسٍ فارغ لا اسمَ فيه.
 *
 * فلا يُقبَل إلا صفرٌ أو واحد، وما سواهما فلا نصفَ فيه.
 */
const halfAt = (...values) => {
  for (const v of values) {
    if (v === 0 || v === 1) return v;
  }
  return null;
};

/**
 * **ومقرَّرُ نصفِ الصفحة يُقال نصفاً لا صفحة.**
 *
 * أقلُّ ما يُطلَب من طالبٍ نصفُ صفحة، فلا يُكتب له «الصفحة ٣٤٢» وهو
 * إنّما يحفظ سبعةَ أسطرٍ منها — ولا «الصفحات ٣٤٢-٣٤٣» لمن يحفظ صفحةً
 * ونصفاً، فيظنّها صفحتين.
 *
 * فيُوصَف بما يُطابقه: «نصف صفحة ٣٤٢ (الأعلى)»، و«صفحة ونصف: ٣٤٢
 * (الأسفل) – ٣٤٣».
 */
const halfRange = (item) => {
  const from = item.newFromPage || item.fromPage;
  const to = item.newToPage || item.toPage;
  const fromHalf = halfAt(item.newFromHalf, item.fromHalf);
  const toHalf = halfAt(item.newToHalf, item.toHalf);

  // نصفٌ واحدٌ في صفحةٍ واحدة
  if (from === to && fromHalf === toHalf) {
    return `نصف صفحة ${from} (${HALF_NAME[fromHalf] || ''})`;
  }
  // صفحةٌ كاملةٌ لا تُقال نصفين
  if (from === to && fromHalf === 0 && toHalf === 1) {
    return `الصفحة ${from}`;
  }
  // ومدىً يبدأ أو ينتهي بنصف: يُسمّى طرفاه بأنصافهما
  const head = fromHalf === 0 ? `${from}` : `${from} (${HALF_NAME[1]})`;
  const tail = toHalf === 1 ? `${to}` : `${to} (${HALF_NAME[0]})`;
  return `الصفحات ${head}-${tail}`;
};

/** مدى اللقاء: «الصفحة ٥٤٢» أو «الصفحات ٥٤٢-٥٤٥»، و`''` لما لا مقرَّرَ له */
const rangeOf = (item) => {
  if (!item) return '';
  const from = item.newFromPage || item.fromPage;
  const to = item.newToPage || item.toPage;
  const empty = !(Number(item.pages) > 0) && !(Number(item.units) > 0);
  if (!from || !to || empty) return '';
  // ولا يُوصَف بالأنصاف إلّا من قُسّم بها — وعلامتُه أنّ طرفيه موسومان
  const halved = halfAt(item.newFromHalf, item.fromHalf) !== null
    && halfAt(item.newToHalf, item.toHalf) !== null;
  if (halved) return halfRange(item);
  return from === to ? `الصفحة ${from}` : `الصفحات ${from}-${to}`;
};

/**
 * سورُ اللقاء — والآياتُ معها إن كانت هي المكيال.
 *
 * فمن قُسّم له بالصفحة يكفيه «المجادلة»، ومن قُسّم له بالآية لا يكفيه:
 * «الصفحة ٥٤٢ — المجادلة» لا تقول له أيَّ ستٍّ من آياتها يُسمّع.
 */
const surahsOf = (item) => {
  if (!item) return '';
  if (!(Number(item.pages) > 0) && !(Number(item.units) > 0)) return '';
  if (item.fromAyah && item.toAyah) {
    const named = ayahLabel(surahAyahOf(item.fromAyah), surahAyahOf(item.toAyah));
    if (named) return named;
  }
  return surahLabel(item.fromPage, item.toPage);
};

/**
 * الوصفُ بأجزائه في قراءةٍ واحدة: المدى، والسور، والمجموعُ بينهما.
 *
 * ومن أراد الاثنين معاً — كما يفعل كشفُ الحضور — أخذهما من هنا ولم
 * يُعِد الحساب: قراءةُ السور فيها بحثٌ في جدول الصفحات، فمضاعفتُها
 * لكل طالبٍ في الكشف عملٌ بلا ثمرة.
 */
const labelParts = (item) => {
  const range = rangeOf(item);
  if (!range) return { range: '', surahs: '', label: '' };
  const surahs = surahsOf(item);
  return { range, surahs, label: surahs ? `${range} — ${surahs}` : range };
};

/** المدى ومعه السورة: «الصفحة ٥٤٢ — المجادلة» */
const fullLabel = (item) => labelParts(item).label;

module.exports = { rangeOf, surahsOf, fullLabel, labelParts };
