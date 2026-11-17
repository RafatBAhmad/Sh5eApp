const { surahLabel, ayahLabel } = require('./surahs');
const { surahAyahOf, pageAyahs, pageOfAyah } = require('./ayahs');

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
  // ومن كُتب مداه بالآيات يُوصَف بها: «عبس ٩–١٠ ثمّ الصفحة ٥٨٣»
  const byAyah = ayahRangeLabel(item);
  if (byAyah) return byAyah;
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
 * **المدى بالآيات، والصفحةُ التامّةُ تُقال صفحةً.**
 *
 * فمن حفظ ثماني آياتٍ من عشرٍ يصير مقرَّرُه القادم: الآيتان الباقيتان
 * **ثمّ** الصفحة التالية. وهو مدىً متّصلٌ واحد — القرآنُ خطٌّ واحد —
 * فلو وُصف بطرفيه لَقُرئ «عبس ٩ إلى النازعات ١٥»: صادقٌ، **ولا يُفهَم**.
 * والشيخُ يقولها «آيتان ثمّ الصفحة ٥٨٣».
 *
 * فيُقسَم المدى ثلاثةَ أقسام: رأسٌ مكسورٌ (آياتٌ من صفحةٍ لم تكتمل)،
 * وصفحاتٌ تامّةٌ في الوسط، وذيلٌ مكسور. ويُقال كلٌّ بلفظه، ويُسقَط
 * ما لا وجودَ له.
 *
 * @returns {string} `''` إن لم يكن المدى بالآيات أو لم يصحّ
 */
const ayahRangeLabel = (item) => {
  const from = item && (item.newFromAyah || item.fromAyah);
  const to = item && (item.newToAyah || item.toAyah);
  if (!from || !to || to < from) return '';

  const firstPage = pageOfAyah(from);
  const lastPage = pageOfAyah(to);
  if (!firstPage || !lastPage) return '';

  const headSpan = pageAyahs(firstPage);
  const tailSpan = pageAyahs(lastPage);
  if (!headSpan || !tailSpan) return '';

  // صفحةٌ واحدةٌ تامّةٌ تُقال صفحةً، وناقصةٌ تُقال آياتِها
  if (firstPage === lastPage) {
    return from === headSpan.first && to === headSpan.last
      ? `الصفحة ${firstPage}`
      : ayahLabel(surahAyahOf(from), surahAyahOf(to));
  }

  const parts = [];
  // الرأس: إن لم يبدأ من أوّل صفحته فهو آياتٌ منها
  let wholeFrom = firstPage;
  if (from > headSpan.first) {
    parts.push(ayahLabel(surahAyahOf(from), surahAyahOf(headSpan.last)));
    wholeFrom = firstPage + 1;
  }
  // الذيل: إن لم ينتهِ بآخر صفحته فهو آياتٌ منها
  let wholeTo = lastPage;
  let tail = '';
  if (to < tailSpan.last) {
    tail = ayahLabel(surahAyahOf(tailSpan.first), surahAyahOf(to));
    wholeTo = lastPage - 1;
  }
  if (wholeTo >= wholeFrom) {
    const pages = wholeFrom === wholeTo
      ? `الصفحة ${wholeFrom}`
      : `الصفحات ${wholeFrom}-${wholeTo}`;
    // **والصفحةُ التامّةُ تُسمّى بسورتها** كما تُسمّى في سائر البطاقات —
    // «الصفحة ٥٨٣» وحدها لا يعرف منها الشيخُ ما يُسمّعه حتى يفتح المصحف
    const named = surahLabel(wholeFrom, wholeTo);
    parts.push(named ? `${pages} (${named})` : pages);
  }
  if (tail) parts.push(tail);

  return parts.filter(Boolean).join(' ثمّ ');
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
  // **ومدىً وُصف بالآيات يحمل أسماءَ سورِه في نفسه**، فلا يُذيَّل بها
  // ثانيةً — وإلّا قُرئ «النبأ ١–٨ — النبأ ١–٨»
  if (ayahRangeLabel(item)) return { range, surahs: '', label: range };
  const surahs = surahsOf(item);
  return { range, surahs, label: surahs ? `${range} — ${surahs}` : range };
};

/** المدى ومعه السورة: «الصفحة ٥٤٢ — المجادلة» */
const fullLabel = (item) => labelParts(item).label;

module.exports = { rangeOf, surahsOf, fullLabel, labelParts };
