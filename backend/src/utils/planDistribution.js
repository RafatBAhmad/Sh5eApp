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
  LAST_PAGE
} = require('./planSchedule');

/**
 * كم صفحةً تعني «ن جزءاً» ابتداءً من صفحةٍ بعينها؟
 *
 * لا تُقسَم ٦٠٤ على ٣٠: الأجزاء متفاوتة (الأول إحدى وعشرون صفحة
 * والسابع تسع عشرة)، فيُجمع طولُ الأجزاء الفعلية ابتداءً من الجزء الذي
 * تقع فيه صفحةُ البداية. فمن يبدأ في وسط الجزء الثاني ويُطلب منه جزءٌ
 * واحد يأخذ عشرين صفحةً — قدرَ جزءٍ لا بقيّةَ جزء.
 */
function partsSpanPages(firstPage, parts) {
  const n = Math.max(0, Math.trunc(Number(parts) || 0));
  if (n === 0) return 0;
  const start = partOfPage(firstPage);
  let pages = 0;
  for (let k = 0; k < n; k += 1) {
    const p = start + k;
    if (p > 30) break;
    pages += partLastPage(p) - partFirstPage(p) + 1;
  }
  return pages;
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

/** لقاءٌ فارغ: بقي في الجدول ولم يبقَ له مقرّر (أتمّ الطالب كميته مبكراً) */
const emptyAt = (item, page) => {
  item.fromPage = page;
  item.toPage = page;
  item.newFromPage = page;
  item.newToPage = page;
  item.pages = 0;
  item.part = partOfPage(page);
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
function redistribute(items, { firstPage, lastPage } = {}) {
  const first = Math.trunc(Number(firstPage));
  const last = Math.trunc(Number(lastPage));
  if (!Number.isInteger(first) || !Number.isInteger(last) || last < first) {
    return { changed: 0, covered: first - 1, pagesLeft: 0 };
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
  const doneRanges = items
    .filter((i) => i.status === 'done' && Number(i.pages) !== 0)
    .map((i) => [
      Number(i.newFromPage || i.fromPage),
      Number(i.newToPage || i.toPage)
    ])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b >= a)
    .sort((x, y) => x[0] - y[0]);

  let covered = first - 1;
  for (const [from, to] of doneRanges) {
    if (from > covered + 1) break;
    if (to > covered) covered = to;
  }

  const pending = items
    .filter((i) => i.status === 'pending')
    .sort((a, b) => a.index - b.index);
  if (pending.length === 0) {
    return { changed: 0, covered, pagesLeft: Math.max(0, last - covered) };
  }

  let left = Math.max(0, last - covered);

  // المُعدَّلة بيد الشيخ تحتفظ بأحجامها، والباقي يُقسَم على ما سواها
  const fixedPages = pending
    .filter((i) => i.edited)
    .reduce((sum, i) => sum + Math.max(0, Math.trunc(Number(i.pages) || 0)), 0);
  let freePool = Math.max(0, left - fixedPages);
  let freeLeft = pending.filter((i) => !i.edited).length;

  let cursor = Math.min(covered + 1, LAST_PAGE);
  let changed = 0;

  for (const item of pending) {
    let size;
    if (item.edited) {
      size = Math.min(Math.max(0, Math.trunc(Number(item.pages) || 0)), left);
    } else {
      // القسمة إلى أعلى: الكسر إلى اللقاءات الأولى فيُستدرك التأخّر مبكراً
      size = freeLeft > 0 ? Math.ceil(freePool / freeLeft) : 0;
      size = Math.min(size, left);
      freePool = Math.max(0, freePool - size);
      freeLeft -= 1;
    }

    const before = `${item.fromPage}-${item.toPage}-${item.pages}`;
    if (size <= 0) {
      emptyAt(item, Math.min(cursor, LAST_PAGE));
    } else {
      const to = Math.min(cursor + size - 1, LAST_PAGE);
      item.fromPage = cursor;
      item.toPage = to;
      item.newFromPage = cursor;
      item.newToPage = to;
      item.pages = to - cursor + 1;
      item.part = partOfPage(to);
      cursor = to + 1;
      left -= item.pages;
    }
    if (before !== `${item.fromPage}-${item.toPage}-${item.pages}`) changed += 1;
  }

  return { changed, covered, pagesLeft: Math.max(0, last - covered) };
}

/**
 * بناء جدول فصلٍ كامل: عددُ لقاءاتٍ معلوم، وكميةٌ تُقسَم عليها.
 *
 * @param {number} opts.firstPage أول صفحة
 * @param {number} opts.lastPage آخر صفحة
 * @param {number} opts.meetings عدد لقاءات الفصل
 * @returns {{items:Array, totalPages:number}}
 */
function buildMeetings({ firstPage, lastPage, meetings } = {}) {
  const count = Math.trunc(Number(meetings) || 0);
  const first = Math.trunc(Number(firstPage));
  const last = Math.trunc(Number(lastPage));
  if (count < 1 || !Number.isInteger(first) || !Number.isInteger(last) ||
      first < 1 || last > LAST_PAGE || last < first) {
    return { items: [], totalPages: 0 };
  }

  const items = [];
  for (let n = 1; n <= count; n += 1) {
    items.push({
      index: n,
      type: 'new',
      fromPage: first,
      toPage: first,
      newFromPage: first,
      newToPage: first,
      pages: 0,
      part: partOfPage(first),
      status: 'pending',
      edited: false
    });
  }
  redistribute(items, { firstPage: first, lastPage: last });
  return { items, totalPages: last - first + 1 };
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
  partsSpanPages,
  meetingsPerWeek
};
