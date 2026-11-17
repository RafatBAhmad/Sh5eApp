/**
 * توزيع كمية الفصل على عدد لقاءاته — ثم إعادة توزيعها كلّما تعثّر لقاء.
 *
 * هذا المولِّد عكسُ `planSchedule`: ذاك يأخذ مدىً وكميةً في اللقاء
 * فيردّ عدد اللقاءات، وهذا يأخذ **عدد اللقاءات** والكميةَ الكليّة فيردّ
 * ما يقع في كل لقاء. والفرق ليس في الحساب بل في من يملك القرار: في
 * الخطة الفصلية عددُ اللقاءات مُلزِمٌ — الفصل يبدأ في يومٍ وينتهي في
 * يوم — فالكمية هي التي تتكيّف، لا الجدول.
 *
 * ومن هنا جاءت القاعدة التي طلبتها الدار:
 *
 *   «لو التزم بعشرة لقاءات وغاب في الحادي عشر، تُقسَّم الكميةُ المتبقية
 *    على اللقاءات المتبقية لنحافظ على الخطة».
 *
 * فالغياب لا يُسقط المادّة ولا يمدّ الفصل، بل يرفع نصيبَ ما بقي من
 * لقاءات. وكذلك من سمّع الحفظ ولم يسمّع المراجعة: مسارُه المتعثّر وحده
 * يُعاد توزيعه، والآخر يمضي — ولذلك كان لكل مسارٍ جدولُه المستقل.
 */

const {
  partOfPage,
  partFirstPage,
  partLastPage,
  pageSequence,
  LAST_PAGE
} = require('./planSchedule');
const {
  pageAyahs,
  ayahsOnPage,
  pageOfAyah,
  TOTAL_AYAHS
} = require('./ayahs');

/**
 * تسلسلُ صفحات الجدول — من الإعدادات المحفوظة أو من مدىً صاعد.
 *
 * والقديمُ لا يُكسَر: جدولٌ أُسند قبل اليوم ليس فيه `direction` ولا
 * `pages`، فيُقرأ مدىً صاعداً كما كان يُقرأ — وهو ما كان.
 */
function sequenceOf(cfg = {}) {
  const { firstPage, lastPage, pages, direction, sequence } = cfg;
  // بالآيات: يُبنى تسلسلُ الصفحات أوّلاً ثم يُفرَّق آياتٍ — فالمادّةُ
  // واحدةٌ والمكيالُ وحده يدقّ
  if (cfg.unitKind === 'ayah') {
    return ayahSequence(sequenceOf({ ...cfg, unitKind: 'page' }));
  }
  // وبالأنصاف كذلك: المادّةُ واحدةٌ والمكيالُ يدقّ — كلُّ صفحةٍ نصفان
  if (cfg.unitKind === 'half') {
    return halfSequence(sequenceOf({ ...cfg, unitKind: 'page' }));
  }
  /**
   * تسلسلٌ مكتوبٌ صراحةً يسبق كلَّ اشتقاق.
   *
   * وتحتاجه دورةُ المراجعة وحدها: وعاءٌ من ٤٣ صفحةً على ٥٠ لقاءً يعود
   * على أوّله، فتتكرّر فيه الصفحة — ولا يصفه `من` و`إلى` ولا عددُ صفحات.
   */
  if (Array.isArray(sequence) && sequence.length > 0) {
    return sequence
      .map((p) => Math.trunc(Number(p)))
      .filter((p) => Number.isInteger(p) && p >= 1 && p <= LAST_PAGE);
  }

  const first = Math.trunc(Number(firstPage));
  if (!Number.isInteger(first) || first < 1 || first > LAST_PAGE) return [];

  if (direction === 'desc') {
    const count = Math.max(0, Math.trunc(Number(pages) || 0));
    return pageSequence({ firstPage: first, pages: count, direction: 'desc' });
  }
  const last = Math.trunc(Number(lastPage));
  if (Number.isInteger(last) && last >= first && last <= LAST_PAGE) {
    return pageSequence({
      firstPage: first,
      pages: last - first + 1,
      direction: 'asc'
    });
  }
  // والصاعدُ يُوصَف بطرفيه في الأصل، ويُقبَل بعددِ صفحاته أيضاً —
  // فالنازلُ لا يُوصَف إلا به، وتركُ الصاعد بلا هذا المخرج فخٌّ:
  // إعدادٌ فيه `pages` بلا `lastPage` يردّ جدولاً فارغاً بلا خبر
  const count = Math.max(0, Math.trunc(Number(pages) || 0));
  if (count === 0) return [];
  return pageSequence({ firstPage: first, pages: count, direction: 'asc' });
}

/**
 * كم صفحةً تعني «ن جزءاً» ابتداءً من صفحةٍ بعينها؟
 *
 * لا تُقسَم ٦٠٤ على ٣٠: الأجزاء متفاوتة (الأول إحدى وعشرون صفحة
 * والسابع تسع عشرة)، فيُجمع طولُ الأجزاء الفعلية ابتداءً من الجزء الذي
 * تقع فيه صفحةُ البداية. فمن يبدأ في وسط الجزء الثاني ويُطلب منه جزءٌ
 * واحد يأخذ عشرين صفحةً — قدرَ جزءٍ لا بقيّةَ جزء.
 */
function partsSpanPages(firstPage, parts, direction = 'asc') {
  const n = Math.max(0, Math.trunc(Number(parts) || 0));
  if (n === 0) return 0;
  const start = partOfPage(firstPage);
  // والاتجاهُ يُبدّل أيَّ الأجزاء تُعَدّ، لا كيف يُعَدّ الجزء: من بدأ في
  // وسط جزءٍ وطُلب منه جزءٌ أخذ قدرَ جزءٍ كاملاً — لا ما بقي من جزئه
  const step = direction === 'desc' ? -1 : 1;
  let pages = 0;
  for (let k = 0; k < n; k += 1) {
    const p = start + k * step;
    if (p > 30 || p < 1) break;
    pages += partLastPage(p) - partFirstPage(p) + 1;
  }
  return pages;
}

/**
 * مدى الفصل: كم صفحةً، وأينها آخرُ صفحةٍ فيه.
 *
 * ويُحسب بالتسلسل لا بالطرح: النازلُ ينتهي **قبل** حيث بدأ (من يبدأ في
 * ٥٤٢ وله أربعون صفحةً ينتهي في ٥٤١)، فطرحُ الطرفين يعطي عدداً سالباً.
 *
 * @returns {{pages:number, lastPage:number}|null}
 */
function termSpan({ firstPage, amount, amountUnit = 'part', direction = 'asc' } = {}) {
  const first = Math.trunc(Number(firstPage));
  if (!Number.isInteger(first) || first < 1 || first > LAST_PAGE) return null;

  const pages = amountUnit === 'part'
    ? partsSpanPages(first, amount, direction)
    : Math.max(0, Math.trunc(Number(amount) || 0));
  if (pages <= 0) return null;

  const seq = pageSequence({ firstPage: first, pages, direction });
  if (seq.length === 0) return null;
  return { pages: seq.length, lastPage: seq[seq.length - 1] };
}

/**
 * آخر صفحةٍ في كمية الفصل: من صفحة البداية، كذا صفحةً أو كذا جزءاً.
 * @returns {number|null} null إن كانت الكمية غير صالحة
 */
function lastPageFor({ firstPage, amount, amountUnit = 'part' }) {
  const first = Math.trunc(Number(firstPage));
  if (!Number.isInteger(first) || first < 1 || first > LAST_PAGE) return null;

  const pages = amountUnit === 'part'
    ? partsSpanPages(first, amount)
    : Math.max(0, Math.trunc(Number(amount) || 0));
  if (pages <= 0) return null;

  return Math.min(LAST_PAGE, first + pages - 1);
}

/**
 * تسلسلُ الآيات المقابلُ لتسلسل الصفحات.
 *
 * والصفحةُ قد تتكرّر (دورةُ المراجعة) فتتكرّر آياتُها معها — وإعادةُ
 * التوزيع تحتمل التكرار أصلاً.
 *
 * @param {number[]} pages
 * @returns {number[]} أرقامُ الآيات بالترقيم المتّصل
 */
function ayahSequence(pages) {
  const out = [];
  for (const p of pages || []) {
    const span = pageAyahs(p);
    if (!span) continue;
    for (let a = span.first; a <= span.last; a += 1) out.push(a);
  }
  return out;
}

/**
 * كسرُ الصفحة الذي تساويه آياتٌ بعينها.
 *
 * فست آياتٍ من صفحةٍ فيها ست آياتٍ صفحةٌ كاملة، وثلاثٌ منها نصفُها.
 * وبهذا تبقى «بقي كذا صفحة» صادقةً وإن قُسّم الفصل بالآيات.
 */
function pagesOfAyahs(fromAyah, toAyah) {
  const a = Math.trunc(Number(fromAyah));
  const b = Math.trunc(Number(toAyah));
  if (!Number.isInteger(a) || !Number.isInteger(b) || b < a) return 0;
  let sum = 0;
  for (let id = a; id <= b && id <= TOTAL_AYAHS; id += 1) {
    const onPage = ayahsOnPage(pageOfAyah(id));
    if (onPage > 0) sum += 1 / onPage;
  }
  // كسرانِ يكفيان: «٠٫٣٣ صفحة» تُقرأ، و«٠٫٣٣٣٣٣٣» لا تُقرأ ولا تُفيد
  return Math.round(sum * 100) / 100;
}

/**
 * **مُعرِّفُ نصف الصفحة**: `2P` لأعلاها و`2P+1` لأسفلها.
 *
 * وبه يستقيم كلُّ ما بُني على التسلسل بلا تبديل: نصفا الصفحة متتاليان
 * (`2P` ثم `2P+1`)، وأسفلُ صفحةٍ يليه أعلى التي بعدها (`2P+1` ثم
 * `2P+2`) — فشرطُ الاتّصال الذي يمنع اللقاءَ أن يعبر بين جزأين يعمل
 * على الأنصاف كما عمل على الصفحات، وهو `+1` لا غير.
 */
const halfId = (page, half) => page * 2 + (half ? 1 : 0);
const pageOfHalf = (id) => Math.floor(id / 2);
const halfIndexOf = (id) => id % 2;

/** تسلسلُ الأنصاف من تسلسل الصفحات — لكلِّ صفحةٍ أعلاها ثمّ أسفلها */
function halfSequence(pages) {
  const out = [];
  for (const p of pages) {
    out.push(halfId(p, 0), halfId(p, 1));
  }
  return out;
}

const HALF_SCALE = 'half';
const AYAH_SCALE = 'ayah';

/**
 * **مدى اللقاء بمكياله** — طرفاه في فضاء المكيال نفسِه لا في الصفحات.
 *
 * وهو ما يقرأ به كلُّ حاسبٍ وسومَ اللقاء، فلا يُعاد فكُّ الترميز في كلّ
 * موضعٍ فيفترق موضعان يوماً ولا يُدرى أيُّهما الصواب.
 *
 * والمكاييلُ ثلاثةٌ تُردّ إلى مقياسين: **الأنصافُ والصفحاتُ في مقياسٍ
 * واحد** — فالصفحةُ نصفان (`2P` و`2P+1`) فيستويان ويتداخلان بلا تقريب —
 * و**الآياتُ في مقياسها**، إذ لا تُردّ إلى الأنصاف إلّا بكسر.
 *
 * و`newOnly` لمن أراد جديدَ اللقاء وحدَه دون ما تراكم قبله في الكتلة:
 * فمدى التسميع في الجدول المدَويّ يبدأ من أوّل الكتلة، وليس ذلك كلُّه
 * حفظاً جديداً في هذا اللقاء.
 *
 * @returns {{scale: string, from: number, to: number}|null}
 */
const spanOf = (item, { newOnly = false } = {}) => {
  if (!item) return null;
  /**
   * **ولا مقرَّرَ فلا مدى.** اللقاءُ الفارغ — يقع حين تفيض اللقاءاتُ عن
   * المادّة — يُوسَم بموضعه كي لا يلتبس بما بعده، فطرفاه واحد. وهو
   * بعينه ترميزُ لقاءٍ له نصفُ صفحةٍ حقيقيّ، فلا يفترقان بالطرفين
   * إنّما بأنّ الفارغ لا شيءَ فيه.
   */
  if (!(Number(item.pages) > 0) && !(Number(item.units) > 0)) return null;

  const pick = (fresh, base) => (newOnly ? (fresh ?? base) : base);
  // والتحويلُ مرّةً هاهنا لا عند كلّ مقارنة: الغائبُ يصير `NaN` أو صفراً
  // فيسقط من الحرّاس، ومَن بعدُ يقارن أرقاماً لا يسأل عن نوعها
  const fromPage = Number(pick(item.newFromPage, item.fromPage));
  const toPage = Number(pick(item.newToPage, item.toPage));
  const fromHalf = pick(item.newFromHalf, item.fromHalf);
  const toHalf = pick(item.newToHalf, item.toHalf);
  const fromAyah = pick(item.newFromAyah, item.fromAyah);
  const toAyah = pick(item.newToAyah, item.toAyah);

  // والنصفُ يُقدَّم على الآية: هما اليومَ لا يجتمعان (`clearMarks`)،
  // وإنّما يجتمعان في وثيقةٍ كُتبت قبله فتُقرأ على ما كانت تُقرأ
  if (fromHalf != null && toHalf != null && fromPage >= 1 && toPage >= 1) {
    const from = halfId(fromPage, fromHalf);
    const to = halfId(toPage, toHalf);
    return to >= from ? { scale: HALF_SCALE, from, to } : null;
  }
  if (fromAyah != null && toAyah != null) {
    return Number(toAyah) >= Number(fromAyah)
      ? { scale: AYAH_SCALE, from: Number(fromAyah), to: Number(toAyah) }
      : null;
  }
  if (!(fromPage >= 1) || !(toPage >= fromPage)) return null;
  // والصفحةُ الكاملةُ نصفاها: من أعلى أوّلِها إلى أسفل آخرِها
  return { scale: HALF_SCALE, from: halfId(fromPage, 0), to: halfId(toPage, 1) };
};

/** كم صفحةً في مدىً واحد — بمكياله */
const pagesOfSpan = (span) => {
  if (!span) return 0;
  if (span.scale === AYAH_SCALE) {
    return Math.max(0, pagesOfAyahs(span.from, span.to));
  }
  return Math.max(0, (span.to - span.from + 1) / 2);
};

/**
 * **كم صفحةً في هذه المدَيات — بالمادّة لا بالتكرار.**
 *
 * فمن راجع عشرين صفحةً ثلاثَ مرّاتٍ راجع **عشرين**، لا ستّين: الشهادةُ
 * تقول ما حفظ الطالبُ وما راجع من كتاب الله، لا كم مرّةً جلس إليه.
 * ولولا هذا لكان الجدولُ المدَويُّ وحدَه يُضاعف الرقمَ أضعافاً — فلقاؤه
 * يُسمّع ما تراكم في الكتلة معه، فتُعَدُّ الصفحةُ الأولى في كلّ لقاءٍ
 * من كتلتها.
 *
 * فتُدمَج المتداخلةُ والمتلاصقةُ ثمّ تُقاس. والمقياسان لا يُدمَجان:
 * الآياتُ لا تُردّ إلى الأنصاف إلّا بكسرٍ يُفسد الدمج — ومن قُسّمت خطتُه
 * بالآيات وأخرى بالصفحات على المادّة نفسِها تُعَدّ له مرّتين، وهو
 * نادرٌ لا يُشترى بتقريبٍ يكذب على الجميع.
 */
const pagesOfSpans = (spans) => {
  let sum = 0;
  for (const scale of [HALF_SCALE, AYAH_SCALE]) {
    const sorted = (spans || [])
      .filter((s) => s && s.scale === scale)
      .sort((a, b) => a.from - b.from || a.to - b.to);
    let cur = null;
    for (const s of sorted) {
      // `+1` فالمتلاصقان مدىً واحد: نصفٌ يليه نصفٌ لا فجوةَ بينهما
      if (cur && s.from <= cur.to + 1) {
        cur.to = Math.max(cur.to, s.to);
        continue;
      }
      if (cur) sum += pagesOfSpan(cur);
      cur = { scale, from: s.from, to: s.to };
    }
    if (cur) sum += pagesOfSpan(cur);
  }
  // كسرانِ يكفيان — كما في `pagesOfAyahs`
  return Math.round(sum * 100) / 100;
};

/**
 * **مسحُ وسومِ المكاييل** — يسبق كلَّ وسمٍ جديد.
 *
 * فالمكاييلُ الثلاثة تتبادل على اللقاء الواحد: `unitKind` يُشتقّ في كلّ
 * إعادة توليدٍ من الكمية وعدد اللقاءات، فخطةٌ بالأنصاف تعود صفحاتٍ إن
 * قلّت لقاءاتُها. وكان كلُّ واسمٍ يكتب وسمَه ولا يمحو وسمَ غيره، فيبقى
 * على اللقاء وسمُ مكيالٍ لم يعد له — ووصفُه يُقرأ من الوسم لا من
 * `unitKind`: `rangeOf` تراه موسوماً بنصفٍ فتقول «الصفحات ٣٤٢
 * (الأسفل)-٣٤٥» لمدىً صار صفحاتٍ كاملة، و`surahsOf` تراه موسوماً بآيةٍ
 * فتقول «المجادلة ١–٦» لمثله.
 *
 * فيُمحى ما كان قبل أن يُكتب ما صار: لا يجتمع على لقاءٍ وسمان.
 */
const clearMarks = (item) => {
  item.fromAyah = null;
  item.toAyah = null;
  item.newFromAyah = null;
  item.newToAyah = null;
  item.fromHalf = null;
  item.toHalf = null;
  item.newFromHalf = null;
  item.newToHalf = null;
};

/** لقاءٌ فارغ: بقي في الجدول ولم يبقَ له مقرّر (أتمّ الطالب كميته مبكراً) */
const emptyAt = (item, page) => {
  clearMarks(item);
  item.fromPage = page;
  item.toPage = page;
  item.newFromPage = page;
  item.newToPage = page;
  item.pages = 0;
  item.units = 0;
  item.part = partOfPage(page);
};

/** ولقاءٌ فارغ في القسمة بالآيات: يُوسَم بموضعه كي لا يلتبس بما بعده */
const emptyAyahAt = (item, ayah) => {
  const page = pageOfAyah(ayah) || 1;
  emptyAt(item, page);
  item.fromAyah = ayah;
  item.toAyah = ayah;
  item.newFromAyah = ayah;
  item.newToAyah = ayah;
};

/** ولقاءٌ فارغ في القسمة بالأنصاف: يُوسَم بنصفه كي لا يلتبس بما بعده */
const emptyHalfAt = (item, id) => {
  emptyAt(item, pageOfHalf(id));
  item.fromHalf = halfIndexOf(id);
  item.toHalf = item.fromHalf;
  item.newFromHalf = item.fromHalf;
  item.newToHalf = item.fromHalf;
};

/**
 * ووسمُ لقاءٍ بمقرَّرِه أنصافاً: من نصفٍ إلى نصف.
 *
 * و`pages` كسرٌ — نصفٌ لكلّ وحدة — وهو ما تُقاس به السرعةُ وما بقي في
 * كلّ الشاشات. و`units` عددُ الأنصاف، وبه وحده تُقسَم المواضع.
 */
const stampHalves = (item, fromId, toId, size) => {
  clearMarks(item);
  item.fromHalf = halfIndexOf(fromId);
  item.toHalf = halfIndexOf(toId);
  item.newFromHalf = item.fromHalf;
  item.newToHalf = item.toHalf;
  item.fromPage = pageOfHalf(fromId);
  item.toPage = pageOfHalf(toId);
  item.newFromPage = item.fromPage;
  item.newToPage = item.toPage;
  item.units = size;
  item.pages = size / 2;
  item.part = partOfPage(item.toPage);
};

/** ووسمُ لقاءٍ بمقرَّرِه آياتٍ: من آيةٍ إلى آية، وصفحاتُه كسرٌ منها */
const stampAyahs = (item, fromAyah, toAyah, size) => {
  clearMarks(item);
  item.fromAyah = fromAyah;
  item.toAyah = toAyah;
  item.newFromAyah = fromAyah;
  item.newToAyah = toAyah;
  item.fromPage = pageOfAyah(fromAyah);
  item.toPage = pageOfAyah(toAyah);
  item.newFromPage = item.fromPage;
  item.newToPage = item.toPage;
  item.units = size;
  item.pages = pagesOfAyahs(fromAyah, toAyah);
  item.part = partOfPage(item.toPage);
};

/**
 * إعادة توزيع ما بقي من الكمية على ما بقي من اللقاءات.
 *
 * تُستدعى بعد كل تغيّرٍ في حال لقاء: غيابٌ سُجّل، أو تسميعٌ نُفِّذ بأقلّ
 * أو بأكثر ممّا كان مقرّراً. والمنفَّذُ لا يُمسّ — ما جرى قد جرى — وإنما
 * يُستأنف من بعد آخر صفحةٍ غُطّيت فعلاً.
 *
 * واللقاء الذي عدّله الشيخ بيده (`edited`) يحتفظ **بعدد صفحاته** ويتزحزح
 * موضعُه وحده: قرارُه في الكمية محفوظ، وموضعُه تابعٌ لما قبله بالضرورة.
 * وما فضل بعد المُعدَّلات يُقسَم على غيرها بالتساوي، والكسرُ إلى اللقاءات
 * الأولى — فيُستدرك التأخّر مبكراً لا في آخر الفصل.
 *
 * @param {Array} items لقاءات الجدول (تُعدَّل في مكانها)
 * @param {number} opts.firstPage أول صفحة في كمية الفصل
 * @param {number} opts.lastPage آخر صفحة فيها
 * @returns {{changed:number, covered:number, pagesLeft:number}}
 */
function redistribute(items, cfg = {}) {
  const { firstPage } = cfg;
  const first = Math.trunc(Number(firstPage));
  /** أبالآيات يُقسَم أم بالصفحات؟ — والخوارزمية واحدة، والمكيالُ يختلف */
  const ayahMode = cfg.unitKind === 'ayah';
  /** أم بالأنصاف؟ — والخوارزميةُ هي هي، والمكيالُ نصفُ صفحة */
  const halfMode = cfg.unitKind === 'half';
  /**
   * التسلسلُ هو المرجع لا رقمُ الصفحة.
   *
   * والحسابُ كلُّه صار بـ«الترتيب» — موضعُ الصفحة في التسلسل — ثم
   * يُترجَم إلى رقم صفحةٍ عند الكتابة. وبهذا يستوي الصاعدُ والنازل:
   * الفرقُ بينهما في التسلسل وحده، والقسمةُ واحدة.
   */
  const seq = sequenceOf(cfg);
  if (seq.length === 0) {
    return { changed: 0, covered: first - 1, pagesLeft: 0 };
  }
  const total = seq.length;

  /**
   * موضعُ كل لقاءٍ في التسلسل — بالمشي على اللقاءات لا بخريطةِ صفحات.
   *
   * وكانت خريطةً `صفحة ← موضع`، وهي تنهار حين **تتكرّر الصفحة**: ودورةُ
   * المراجعة تكرّرها بالضرورة (وعاءٌ من ٤٣ صفحةً على ٥٠ لقاءً يعود على
   * أوّله). فتُعطي الخريطةُ موضعَ أوّل ظهورٍ للصفحة، فيُحسَب لقاءُ
   * الدورة الثانية كأنه في أوّل الفصل، **فيُعاد توزيعُ ما سُمّع**.
   *
   * واللقاءاتُ مرتّبةٌ بمواضعها بالضرورة — كلٌّ يبدأ حيث انتهى ما قبله —
   * فالمشيُ عليها يعطي الموضعَ يقيناً ولا يلتبس بتكرار.
   */
  /**
   * نصيبُ اللقاء بوحدة التسلسل.
   *
   * وفي الصفحات هو `pages` نفسُه ولا يُقرأ `units` أصلاً — فالحقلان
   * سواءٌ هناك، وقراءةُ الثاني تُغري بافتراقهما: يُعدّل الشيخُ الكميةَ
   * فيُكتب `pages` وحده، فيُقسَم على الأول ويُوصَف بالثاني.
   *
   * وفي الآيات `units` وحده: `pages` كسرٌ لا يُعدّ به موضع.
   *
   * **وبالأنصاف لا يُقرأ `units` المحفوظ**، وإن كان هو المكيال. لأنّ
   * المكيالَ يتبدّل على الجدول الواحد و**المنفَّذُ لا يُمسّ**: لقاءٌ
   * نُفِّذ وهو مقسومٌ بالصفحات حُفظ فيه `units` بمكيال الصفحات، فإذا
   * صار الجدولُ أنصافاً قُرئ ذلك العددُ أنصافاً — فينزاح `startOrd` بقدر
   * الفرق، ويُحسَب المغطّى غيرَ ما غُطّي. وفي مسار المراجعة الدائر تُعاد
   * الصفحةُ في التسلسل، فتُختار النسخةُ الخطأ منها فيفسد ما بقي كلُّه.
   *
   * و`pages` لا يتبدّل مكيالُه: صفحاتٌ في المكاييل الثلاثة — نصفٌ يُكتب
   * ٠٫٥ — فالأنصافُ ضِعفُه أبداً، منفَّذاً كان اللقاء أم لم يُنفَّذ.
   *
   * **ولا يُصنَع هذا بالآيات وإن لحقها الوصفُ نفسُه.** لقاءٌ نُفِّذ
   * بالصفحات ثمّ صار الجدولُ آياتٍ يحمل `units` بمكيال الصفحات كذلك —
   * لكنّ النسبة بين الصفحة والآية ليست ثابتةً كنسبة النصف: صفحةٌ فيها
   * ستُّ آياتٍ وأخرى فيها ثلاثون، فلا يُشتقّ عددُ الآيات من `pages`
   * ضرباً. واشتقاقُه من طرفَي الصفحتين (`pageAyahs`) ممكن، غير أنّ أثر
   * الفرق محصورٌ في ترجيح أقرب ظهورٍ لصفحةٍ مكرّرة — ولم أبلغ صياغةً
   * يتبدّل فيها الترجيحُ فعلاً، فلا يُغيَّر ما لا يُشهَد له.
   *
   * **وقد جُرّب هذا ثانيةً** حين صار المكيالُ يتبدّل في منتصف الجدول،
   * فظُنَّ أنّ الثغرةَ صارت عطباً — وليست. `startOrd` له استعمالٌ واحدٌ
   * (`near` في `ordOf`)، وهو الترجيحُ المذكور. **والعطبُ كان في
   * `coverOf`** وحدَها، فأُصلح هناك.
   */
  const unitsOf = (item) => {
    if (halfMode) {
      return Math.max(0, Math.round((Number(item.pages) || 0) * 2));
    }
    return Math.max(0, Math.trunc(
      Number(ayahMode ? item.units : item.pages) || 0
    ));
  };

  const startOrd = new Map();
  {
    let ord = 0;
    for (const item of [...items].sort((a, b) => a.index - b.index)) {
      startOrd.set(item.index, ord);
      ord += unitsOf(item);
    }
  }

  // ما غُطّي فعلاً: **أطولُ متتابعٍ من أول الكمية** غطّته لقاءاتٌ نُفِّذت.
  // والغياب لا يُغطّي شيئاً — وهذا هو موضع الحكم كلِّه: صفحاتُ اللقاء
  // الفائت تعود إلى الوعاء.
  //
  // ولمَ المتتابع لا أبعدُ صفحةٍ بلغها؟ لأن اللقاءات قد تُعلَّم منجزةً في
  // غير ترتيبها — يصحّح الشيخ لقاءً متأخّراً قبل ما قبله — فلو أخذنا
  // أبعدَها لعُدّ ما دونها مغطّى وهو لم يُسمَّع، **فتسقط الصفحاتُ من
  // الخطة سقوطاً لا يظهر**. والمتتابعُ يقف عند الفجوة فتعود ما وراءها
  // إلى الوعاء: غايتُه أن يُعاد توزيع صفحاتٍ سُمّعت، وذاك أهونُ من ألّا
  // تُسمَّع أصلاً.
  /**
   * موضعُ صفحةٍ بعينها — أقربُ ظهورٍ لها إلى موضع لقائها المتوقَّع.
   *
   * والتغطيةُ تُقرأ من `newFromPage`/`newToPage`: ما سُمِّع فعلاً لا ما
   * قُرِّر — فمن سمّع أقلّ عادت بقيّتُه إلى الوعاء. فلا بدّ من الصفحة.
   * وحين تتكرّر الصفحة (دورةُ المراجعة) يُرجَّح ظهورُها الأقربُ إلى
   * موضع اللقاء، فلا يُحسَب لقاءُ الدورة الثانية في أوّل الفصل.
   */
  const places = new Map();
  seq.forEach((p, i) => {
    if (!places.has(p)) places.set(p, []);
    places.get(p).push(i);
  });
  const ordOf = (page, near) => {
    const list = places.get(Number(page));
    if (!list || list.length === 0) return undefined;
    if (list.length === 1) return list[0];
    return list.reduce((best, o) =>
      Math.abs(o - near) < Math.abs(best - near) ? o : best);
  };

  // والتغطيةُ تُقرأ بالوحدة نفسِها التي يُقسَم بها: من قُسّم له بالآيات
  // تُقرأ آياتُه، وإلّا تُرجم موضعُه بصفحةٍ لا وجودَ لها في تسلسل الآيات
  const coverOf = (i) => {
    if (ayahMode) {
      const a = i.newFromAyah || i.fromAyah;
      const b = i.newToAyah || i.toAyah;
      if (a && b) return [a, b];
      /**
       * **ولقاءٌ نُفِّذ بالصفحات يُغطّي آياتِ صفحاته.**
       *
       * وكان يُردّ `[undefined, undefined]` فيسقط من `doneRanges`
       * كلَّه — أي **لا يُغطّي شيئاً**. وذلك مُحتمَلٌ ما دام المكيالُ
       * يُختار مرّةً عند الإنشاء؛ فأمّا وقد صار يتبدّل في منتصف
       * الجدول (يُسجَّل في لقاءٍ ثماني آياتٍ فيصير المكيالُ آيات)،
       * فاللقاءاتُ الماضيةُ كلُّها تسقط من التغطية دفعةً واحدة —
       * **فيُعاد على الطالب ما حفظه من أوّل الفصل**.
       */
      const from = i.newFromPage || i.fromPage;
      const to = i.newToPage || i.toPage;
      const head = pageAyahs(from);
      const tail = pageAyahs(to);
      return [head ? head.first : undefined, tail ? tail.last : undefined];
    }
    // وبالأنصاف يُبنى المعرّفُ من الصفحة ونصفِها معاً: الصفحةُ وحدها
    // تصف نصفين، فتُرجَّح بينهما ترجيحاً لا معنى له
    if (halfMode) {
      const fromPage = i.newFromPage || i.fromPage;
      const toPage = i.newToPage || i.toPage;
      const fromHalf = i.newFromHalf ?? i.fromHalf ?? 0;
      const toHalf = i.newToHalf ?? i.toHalf ?? 1;
      return [halfId(fromPage, fromHalf), halfId(toPage, toHalf)];
    }
    return [i.newFromPage || i.fromPage, i.newToPage || i.toPage];
  };

  const doneRanges = items
    .filter((i) => i.status === 'done' && unitsOf(i) !== 0)
    .map((i) => {
      const near = startOrd.get(i.index) ?? 0;
      const [a, b] = coverOf(i);
      return [ordOf(a, near), ordOf(b, near)];
    })
    .filter(([a, b]) => Number.isInteger(a) && Number.isInteger(b) && b >= a)
    .sort((x, y) => x[0] - y[0]);

  // بالترتيب لا بالصفحة: `-1` يعني لم يُغطَّ شيء
  let covered = -1;
  for (const [from, to] of doneRanges) {
    if (from > covered + 1) break;
    if (to > covered) covered = to;
  }

  /** الترتيبُ يعود رقمَ صفحةٍ ليُقرأ — وبالآيات تُردّ صفحةُ الآية */
  const at = (ord) => seq[Math.min(Math.max(0, ord), total - 1)];
  const pageAt = (ord) => {
    if (ayahMode) return pageOfAyah(at(ord));
    if (halfMode) return pageOfHalf(at(ord));
    return at(ord);
  };

  /**
   * ما بقي من الفصل بالصفحات — وإن قُسّم بالآيات.
   *
   * فالسرعةُ وما بقي يُقاسان بالصفحات في كل الشاشات، ولو رُدَّ هنا
   * عددُ الآيات لَقرأ الشيخُ «بقي ٢٤٠ صفحة» وإنّما هي أربعون.
   */
  const leftPages = (from) => {
    if (from >= total) return 0;
    // والنصفُ نصفُ صفحة: عشرون نصفاً عشرُ صفحات
    if (halfMode) return Math.round((total - from) * 50) / 100;
    if (!ayahMode) return total - from;
    // ولا يُطرَح طرفٌ من طرف: التسلسلُ يقفز بين الأجزاء ويعود على نفسه
    // في دورة المراجعة، فيُمشى عليه آيةً آية
    let sum = 0;
    for (let i = from; i < total; i += 1) {
      const onPage = ayahsOnPage(pageOfAyah(seq[i]));
      if (onPage > 0) sum += 1 / onPage;
    }
    return Math.round(sum * 100) / 100;
  };

  const pending = items
    .filter((i) => i.status === 'pending')
    .sort((a, b) => a.index - b.index);
  if (pending.length === 0) {
    return {
      changed: 0,
      covered: covered < 0 ? first - 1 : pageAt(covered),
      pagesLeft: leftPages(covered + 1)
    };
  }

  let left = Math.max(0, total - 1 - covered);

  // المُعدَّلة بيد الشيخ تحتفظ بأحجامها، والباقي يُقسَم على ما سواها
  const fixedPages = pending
    .filter((i) => i.edited)
    .reduce((sum, i) => sum + unitsOf(i), 0);
  let freePool = Math.max(0, left - fixedPages);
  let freeLeft = pending.filter((i) => !i.edited).length;

  /**
   * لقاءاتٌ أكثرُ من صفحات — **فيُفرَّق الفراغُ لا يُكدَّس.**
   *
   * خمسون لقاءً وأربعون صفحة: كانت القسمةُ إلى أعلى تعطي الأربعين
   * الأولى صفحةً لكلٍّ **وتترك العشرَ الأخيرة صفراً متتالية**. فيرى
   * الشيخُ فصلاً ينتهي قبل شهرٍ من آخره، ويرى الطالبُ عشرَ بطاقاتٍ
   * مكتوبٌ فيها «لا مقرَّر».
   *
   * والقسمةُ إلى أدنى تُفرّقها: كلُّ لقاءٍ صفحةً إلا واحداً من كلّ
   * خمسة يكون مراجعةً بلا جديد. والكسرُ يُوزَّع على الأوائل بزيادةٍ
   * واحدة، فيُستدرك التأخّر مبكراً كما كان.
   */
  const spread = freeLeft > freePool && freePool > 0;
  const spreadPages = freePool;
  const spreadSlots = freeLeft;
  let spreadAt = 0;

  // بالترتيب: أوّلُ موضعٍ لم يُغطَّ بعد
  let cursor = covered + 1;
  let changed = 0;

  for (const item of pending) {
    let size;
    if (item.edited) {
      size = Math.min(unitsOf(item), left);
    } else if (spread) {
      // التفريق: نصيبُ اللقاء فرقُ ما تراكم له عمّا تراكم لمن قبله،
      // فتقع الفراغاتُ متباعدةً — صفحةٌ وصفحةٌ وصفحةٌ وصفحةٌ ثم فراغ
      const upTo = (n) => Math.ceil((n * spreadPages) / spreadSlots);
      spreadAt += 1;
      size = Math.min(upTo(spreadAt) - upTo(spreadAt - 1), left);
    } else {
      // القسمة إلى أعلى: الكسر إلى اللقاءات الأولى فيُستدرك التأخّر مبكراً
      size = freeLeft > 0 ? Math.ceil(freePool / freeLeft) : 0;
      size = Math.min(size, left);
    }
    size = Math.min(size, total - cursor);

    /**
     * ولا يعبر اللقاءُ الواحد قفزةً بين جزأين.
     *
     * فمقرَّرُ لقاءٍ نازلٍ يبلغ ٥٦١ ثم يتلوه ٥٢٢ لا يُكتب «٥٦١–٥٢٢»:
     * الحقلان `من` و`إلى` يصفان مدىً متّصلاً، ولا مدىً هنا. فيقف اللقاءُ
     * عند حدّ الجزء ويبدأ الذي بعده من رأس الجزء التالي — وهذا أوفقُ
     * للدرس أصلاً: لا يُجمَع في تسميعٍ واحدٍ آخرُ جزءٍ وأوّلُ آخر.
     */
    for (let k = 1; k < size; k += 1) {
      if (seq[cursor + k] !== seq[cursor + k - 1] + 1) {
        size = k;
        break;
      }
    }

    /**
     * **ولا يُخصَم من الوعاء إلا ما أُسنِد فعلاً** — وهنا لا قبلَ القصّ.
     *
     * كان الخصمُ يقع قبل قصّ حدّ الجزء، فيُحسَب على اللقاء ما لم يأخذه:
     * يُقدَّر له إحدى عشرة آيةً فيُقصّ إلى ثلاث، ويُخصَم من الوعاء
     * إحدى عشرة. فينفد الوعاءُ قبل أوانه ويبقى آخرُ الفصل بلا مقرَّر —
     * ستُّ آياتٍ سقطت من ٥٣٦ في أوّل تجربة.
     *
     * ولم يظهر في القسمة بالصفحات لأنّ صفحةً في اللقاء لا تُقصّ أصلاً
     * (القصُّ يبدأ من الثانية)، فبقي مستوراً حتى دقّ المكيال.
     */
    if (!item.edited) {
      freePool = Math.max(0, freePool - size);
      freeLeft -= 1;
    }

    const stateOf = () =>
      `${item.fromPage}-${item.toPage}-${item.pages}`
      + `-${item.fromAyah || 0}-${item.toAyah || 0}`
      + `-${item.fromHalf ?? ''}-${item.toHalf ?? ''}`;
    const before = stateOf();
    if (size <= 0) {
      if (ayahMode) emptyAyahAt(item, at(cursor));
      else if (halfMode) emptyHalfAt(item, at(cursor));
      else emptyAt(item, pageAt(cursor));
    } else if (halfMode) {
      stampHalves(item, seq[cursor], seq[cursor + size - 1], size);
      cursor += size;
      left -= size;
    } else if (ayahMode) {
      stampAyahs(item, seq[cursor], seq[cursor + size - 1], size);
      cursor += size;
      left -= size;
    } else {
      // والقسمةُ بالصفحات لا وسمَ لها — فيُمحى ما كان من وسمِ غيرها
      clearMarks(item);
      const from = seq[cursor];
      const to = seq[cursor + size - 1];
      item.fromPage = from;
      item.toPage = to;
      item.newFromPage = from;
      item.newToPage = to;
      item.pages = size;
      item.units = size;
      item.part = partOfPage(to);
      cursor += size;
      left -= size;
    }
    if (before !== stateOf()) changed += 1;
  }

  return {
    changed,
    covered: covered < 0 ? first - 1 : pageAt(covered),
    pagesLeft: leftPages(covered + 1)
  };
}

/**
 * بناء جدول فصلٍ كامل: عددُ لقاءاتٍ معلوم، وكميةٌ تُقسَم عليها.
 *
 * @param {number} opts.firstPage أول صفحة
 * @param {number} opts.lastPage آخر صفحة
 * @param {number} opts.meetings عدد لقاءات الفصل
 * @param {'page'|'half'|'ayah'} [opts.unitKind] بأيّ مكيالٍ تُقسَم الكمية
 * @returns {{items:Array, totalPages:number, totalUnits:number}}
 */
function buildMeetings(cfg = {}) {
  const count = Math.trunc(Number(cfg.meetings) || 0);
  const first = Math.trunc(Number(cfg.firstPage));
  const seq = sequenceOf(cfg);
  if (count < 1 || seq.length === 0) {
    return { items: [], totalPages: 0, totalUnits: 0 };
  }
  const ayahMode = cfg.unitKind === 'ayah';
  const halfMode = cfg.unitKind === 'half';
  const firstAyah = ayahMode ? seq[0] : null;
  // موضعُ البداية بالصفحة، أيَّ مكيالٍ كان — فالبطاقةُ تُقرأ بالصفحة
  const startPage = ayahMode
    ? (pageOfAyah(firstAyah) || first)
    : (halfMode ? pageOfHalf(seq[0]) : first);

  const items = [];
  for (let n = 1; n <= count; n += 1) {
    items.push({
      index: n,
      type: 'new',
      fromPage: startPage,
      toPage: startPage,
      newFromPage: startPage,
      newToPage: startPage,
      ...(ayahMode
        ? {
            fromAyah: firstAyah,
            toAyah: firstAyah,
            newFromAyah: firstAyah,
            newToAyah: firstAyah
          }
        : {}),
      ...(halfMode
        ? { fromHalf: 0, toHalf: 0, newFromHalf: 0, newToHalf: 0 }
        : {}),
      pages: 0,
      units: 0,
      part: partOfPage(startPage),
      status: 'pending',
      edited: false
    });
  }
  redistribute(items, cfg);
  // `totalPages` يبقى بالصفحات في المكاييل كلِّها: عليه تُبنى «كمية الفصل»
  const totalPages = ayahMode
    ? items.reduce((s, i) => s + (Number(i.pages) || 0), 0)
    : (halfMode ? seq.length / 2 : seq.length);
  return {
    items,
    totalPages: Math.round(totalPages * 100) / 100,
    totalUnits: seq.length
  };
}

/**
 * عدد اللقاءات الأسبوعية اللازمة لتغطية لقاءات الفصل في مدّته.
 *
 * هذا ما يراه شيخ الحلقة بعد أن يضع العدد الكلي: «عشرون لقاءً في عشرة
 * أسابيع ← لقاءان في الأسبوع»، فيختار يوميهما. والقسمة إلى أعلى:
 * لقاءٌ ونصفٌ في الأسبوع لا يُجدوَل، ولأن يفرغ مبكراً خيرٌ من أن يُدركه
 * آخر الفصل ولمّا يُتمّ.
 */
function meetingsPerWeek({ startDate, endDate, totalMeetings } = {}) {
  const total = Math.trunc(Number(totalMeetings) || 0);
  const start = startDate ? new Date(startDate) : null;
  const end = endDate ? new Date(endDate) : null;
  if (total < 1 || !start || !end || Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) || end <= start) {
    return null;
  }
  const days = Math.round((end - start) / 86400000) + 1;
  const weeks = Math.max(1, days / 7);
  return {
    weeks: Math.round(weeks * 10) / 10,
    perWeek: Math.min(7, Math.max(1, Math.ceil(total / weeks)))
  };
}

module.exports = {
  buildMeetings,
  redistribute,
  lastPageFor,
  termSpan,
  partsSpanPages,
  meetingsPerWeek,
  ayahSequence,
  pagesOfAyahs,
  halfSequence,
  spanOf,
  pagesOfSpan,
  pagesOfSpans,
  halfId,
  pageOfHalf,
  halfIndexOf
};
