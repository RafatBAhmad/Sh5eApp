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

/** مدى اللقاء: «الصفحة ٥٤٢» أو «الصفحات ٥٤٢-٥٤٥»، و`''` لما لا مقرَّرَ له */
const rangeOf = (item) => {
  if (!item) return '';
  const from = item.newFromPage || item.fromPage;
  const to = item.newToPage || item.toPage;
  const empty = !(Number(item.pages) > 0) && !(Number(item.units) > 0);
  if (!from || !to || empty) return '';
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
