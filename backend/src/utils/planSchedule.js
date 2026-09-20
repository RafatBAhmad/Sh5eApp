/**
 * توليد جدول لقاءات الخطة الدراسية.
 *
 * الفكرة التي وصفها أهل الدار: الطالب لا يُسمّع الجديد وحده في كل لقاء،
 * بل يُسمّعه ومعه ما سبقه من لقاءات الأسبوع — فيتراكم عليه ١ ثم ٢ ثم ٣
 * حتى الخامس، ثم يأتي اختبارٌ يجمع الخمس كلَّها «من أجل تثبيت الصفحات».
 * ثم يُستأنف من واحد، وعند الاختبار الثاني يجمع العشر، والثالث الخمس
 * عشرة، والرابع الجزء كلَّه — فلكلّ جزءٍ أربعة اختبارات.
 *
 * فالمولِّد هنا دالّةٌ خالصة لا تمسّ قاعدة بيانات: تأخذ إعدادات المسار
 * وتردّ صفَّ اللقاءات. وهذا مقصود — الحساب هو موضع الخطأ، فيُختبر وحده.
 */

const { surahPageRange, LAST_PAGE } = require('./surahs');

/**
 * أوائل صفحات الأجزاء في مصحف المدينة (٦٠٤ صفحة).
 *
 * لا نقسم ٦٠٤ على ٣٠ فنقول «الجزء عشرون صفحة»: الأجزاء متفاوتة (الأول
 * إحدى وعشرون صفحة والسابع تسع عشرة)، ولو قسمنا لأخطأنا حدَّ الجزء
 * فوقع الاختبار الرابع في وسط الجزء التالي.
 */
const PART_START_PAGE = [
  1, 22, 42, 62, 82, 102, 121, 142, 162, 182,
  201, 222, 242, 262, 282, 302, 322, 342, 362, 382,
  402, 422, 442, 462, 482, 502, 522, 542, 562, 582
];

/**
 * **سقفُ كلِّ وحدة** — به يُعرَف ما خرج عن مداه.
 *
 * ويُكتب ههنا لا في كلِّ قارئ: هو الحقيقةُ نفسُها، ونسختان منها
 * تفترقان يوماً ولا يُدرى أيُّهما الصواب — وهو ما يُحذَّر منه في
 * `toPageRange` أدناه وفي `surahs.js`. فمن زاد وحدةً زادها هنا.
 */
const UNIT_MAX = Object.freeze({ page: LAST_PAGE, part: 30, surah: 114 });

/**
 * **حدّا الكمية في اللقاء** — نصفُ صفحةٍ إلى عشرين.
 *
 * ودونَ النصف لا يُقبَل: ثلثُ صفحةٍ لا يراه الطالبُ في مصحفه ولا
 * يُقال في الدرس. وفوقَ العشرين لا معنى له: العشرون جزءٌ كامل — وقد
 * تزيد الأجزاءُ وتنقص (من تسعَ عشرةَ إلى ثلاثٍ وعشرين) فيقع الحدُّ
 * في وسطها، ومن أراد جزءاً بعينه فاللقاءُ يسعه بالمكيال الأوسع.
 *
 * وتُكتب هنا لا في كلِّ قارئ — والمسارُ الواحد قد يُضيّق سقفَه
 * (الحفظُ خمسٌ) فيُمرّره إلى `paceFor`.
 */
const MIN_PACE = 0.5;
const MAX_PACE = 20;

/** أول صفحة في الجزء [n] (١-٣٠) */
const partFirstPage = (n) => PART_START_PAGE[n - 1];

/** آخر صفحة في الجزء [n] (١-٣٠) */
const partLastPage = (n) => (n >= 30 ? LAST_PAGE : PART_START_PAGE[n] - 1);

/**
 * تسلسلُ الصفحات بالترتيب الذي يتلوها به الطالب.
 *
 * **وهذا ما كان ناقصاً في المولِّد كلِّه.** كان يفترض مدىً متّصلاً صاعداً
 * `[من … إلى]`، وكثيرٌ من طلاب الدار يحفظون **نازلاً**: من الجزء
 * الثلاثين إلى الأول. وترتيبُهم ليس عكسَ الصاعد، وإنما:
 *
 *     صاعدٌ داخل الجزء، نازلٌ بين الأجزاء
 *
 * فمن كان في الجزء ٢٨ يقرأ ٥٤٢ ثم ٥٤٣ … حتى ٥٦١، **ثم يقفز إلى ٥٢٢**
 * (أوّل الجزء ٢٧) لا إلى ٥٦٢. فالمسارُ متقطّعٌ في أرقام الصفحات ومتّصلٌ
 * في المعنى — ولا يصفه عددان.
 *
 * ولذلك صار الجدولُ يُبنى على هذا التسلسل لا على مدىً: تُرقَّم الصفحاتُ
 * بترتيب تلاوتها، ثم تُقسَّم على اللقاءات.
 *
 * @param {number} opts.firstPage الصفحة التي يبدأ منها
 * @param {number} opts.pages كم صفحةً في التسلسل
 * @param {'asc'|'desc'} opts.direction
 * @returns {number[]} أرقام الصفحات بترتيبها
 */
function pageSequence({ firstPage, pages, direction = 'asc' } = {}) {
  const first = Math.trunc(Number(firstPage));
  const count = Math.max(0, Math.trunc(Number(pages) || 0));
  if (!Number.isInteger(first) || first < 1 || first > LAST_PAGE) return [];

  const out = [];
  if (direction !== 'desc') {
    for (let p = first; p <= LAST_PAGE && out.length < count; p += 1) {
      out.push(p);
    }
    return out;
  }

  // نازلاً: يُكمل جزأه الذي هو فيه، ثم ينزل إلى أوّل الجزء الذي قبله
  let part = partOfPage(first);
  let page = first;
  while (out.length < count && part >= 1) {
    const end = partLastPage(part);
    while (page <= end && out.length < count) out.push(page++);
    part -= 1;
    if (part >= 1) page = partFirstPage(part);
  }
  return out;
}

/** رقم الجزء الذي تقع فيه الصفحة */
const partOfPage = (page) => {
  for (let n = 30; n >= 1; n--) {
    if (page >= PART_START_PAGE[n - 1]) return n;
  }
  return 1;
};

/**
 * تحويل مدى الخطة إلى صفحات — تُدخَل بالصفحة أو بالجزء أو بالسورة،
 * والحساب كلّه بالصفحات فلا يتفرّق المولِّد بحسب ما اختار الشيخ.
 *
 * **وهذا هو الموضعُ الوحيدُ الذي تُترجَم فيه الوحدة.** فمن أضاف وحدةً
 * رابعةً لم يلزمه أن يمسّ حساباً ولا اختباراً ولا توزيعاً: الجدولُ
 * كلُّه يعمل بالصفحات ولا يعرف بأيّ لسانٍ كُتبت له.
 */
const toPageRange = ({ unit, from, to }) => {
  const a = Number(from);
  const b = Number(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;

  if (unit === 'part') {
    if (a < 1 || b > 30 || a > b) return null;
    return { firstPage: partFirstPage(a), lastPage: partLastPage(b) };
  }
  // والسورُ جدولُها في `surahs` لا يُكرَّر ههنا: جدولان من مئةٍ وأربع
  // عشرة يفترقان يوماً ولا يُدرى أيُّهما الصواب
  if (unit === 'surah') return surahPageRange(a, b);
  if (a < 1 || b > LAST_PAGE || a > b) return null;
  return { firstPage: a, lastPage: b };
};

/**
 * توليد جدول لقاءات مسارٍ واحد (حفظ أو مراجعة).
 *
 * @param {object} cfg
 * @param {'page'|'part'} cfg.unit         وحدة الإدخال
 * @param {number} cfg.from                أول صفحة/جزء
 * @param {number} cfg.to                  آخر صفحة/جزء
 * @param {number} cfg.pagesPerMeeting     الجديد في كل لقاء — أنصافُ صفحات:
 *   نصفٌ، أو صفحة، أو صفحةٌ ونصف. ودونَ النصف يُردّ.
 *   وكان الكسرُ مرفوضاً كلُّه بحجّة أنّ كتلة الاختبار تُقاس بالصفحات
 *   فيقع اختبارٌ بعد كلّ لقاء — وهي حجّةٌ لا تقع: الكتلةُ تُقسَم على
 *   عدد اختبارات الجزء لا على الخطوة، فتبقى أربعاً مهما صغرت.
 * @param {number} cfg.testsPerPart        اختبارات كل جزء (٤ في عُرف الدار، ٠ = بلا اختبارات)
 * @param {number|null} cfg.meetings       حدّ لقاءات الفصل (يُقصّ الجدول عنده)
 * @returns {{items: Array, totalPages: number, truncated: boolean}}
 */
function generateSchedule({
  unit = 'page',
  from,
  to,
  pagesPerMeeting = 1,
  testsPerPart = 4,
  meetings = null,
  direction = 'asc',
  resumeFrom = null
} = {}) {
  const range = toPageRange({ unit, from, to });
  if (!range) return { items: [], totalPages: 0, truncated: false };

  /**
   * **الخطوةُ تقبل النصف**: نصفُ صفحة، أو صفحة، أو صفحةٌ ونصف.
   *
   * وكانت صحيحةً لا كسرية، فأقلُّ ما يُطلَب من طالبٍ صفحةٌ كاملة —
   * ولا يجد الشيخُ ما يُعطيه المبتدئ. فصار المكيالُ نصفاً، ولا يُقبَل
   * دونه: ثلثُ صفحةٍ لا يراه الطالبُ في مصحفه ولا يُقال في الدرس.
   */
  const step = Number(pagesPerMeeting);
  const halfStep = Math.round(step * 2);
  if (!Number.isFinite(step) || halfStep < 1 || halfStep !== step * 2) {
    return { items: [], totalPages: 0, truncated: false };
  }
  // ولا يُوسَم بالأنصاف إلّا ما قُسّم بها: الصفحةُ الصحيحةُ تبقى صفحة
  const halved = !Number.isInteger(step);
  const perPart = Math.max(0, Math.trunc(Number(testsPerPart) || 0));
  const cap = Number.isFinite(Number(meetings)) && Number(meetings) > 0
    ? Math.trunc(Number(meetings))
    : null;

  const { firstPage, lastPage } = range;
  const items = [];

  /**
   * **مُستأنَفٌ داخلَ أوّلِ جزءٍ يُزار** — وللنازل قامت.
   *
   * فالصاعدُ يُستأنَف بأن يُرفَع قاعُ المدى: من أتمّ إلى ٥٥٠ يُولَّد له
   * من ٥٥١. والنازلُ لا يُستأنَف كذلك، إذ ترتيبُ زيارته ليس ترتيبَ
   * الأرقام: من كان في الجزء ٢٨ وأتمّ ٥٥٠ بقي عليه ٥٥١-٥٦١ **ثمّ
   * الجزءُ ٢٧ كلُّه** — فلو رُفع قاعُ المدى إلى ٥٥١ سقط الجزءُ ٢٧
   * صامتاً، ولو أُتمّ الجزءُ ٢٨ كلُّه صار القاعُ فوق السقف فقيل «لا
   * صفحات باقية» وجزءٌ كاملٌ لم يُجدوَل بعد.
   *
   * فالقاعُ يبقى قاعَ الخطة، ويُرفَع البدءُ **في أوّل جزءٍ يُزار وحدَه**.
   *
   * ولا يُعمَل به في الصاعد: قاعُ مداه هو مُستأنَفُه، فلا حاجةَ به
   * ولا معنى لرفعِ بدءٍ فوق آخرِ أوّلِ جزء.
   */
  const resume = Math.trunc(Number(resumeFrom));
  let skipTo = direction === 'desc'
    && Number.isFinite(resume) && resume > firstPage && resume <= lastPage
    ? resume
    : null;

  const total = lastPage - firstPage + 1
    - (skipTo
      ? Math.max(0, skipTo - Math.max(firstPage, partFirstPage(partOfPage(lastPage))))
      : 0);
  let stopped = false;

  const push = (item) => {
    if (cap && items.length >= cap) {
      stopped = true;
      return false;
    }
    items.push({ index: items.length + 1, ...item });
    return true;
  };

  /**
   * نمضي جزءاً جزءاً: حدّ الجزء هو ما يرجع إليه الاختبار وما تُستأنف
   * عنده أرقامُ الاختبارات، فلكلّ جزءٍ اختباراته الأربعة لا أكثر.
   *
   * **والنازلُ ليس عكسَ الصاعد**: صاعدٌ داخل الجزء، نازلٌ بين الأجزاء.
   * فمن حفظ ٣٠ و٢٩ ومدى خطّته [٥٢٢‑٥٦١] يبدأ من ٥٤٢ (أوّلِ الجزء ٢٨)
   * فيمضي إلى ٥٦١، **ثمّ يرجع إلى ٥٢٢** (أوّلِ الجزء ٢٧) فيمضي إلى
   * ٥٤١. ولا يُكتَب المدى معكوساً: يُكتَب كما يُكتَب كلُّ مدىً —
   * الأصغرُ فالأكبر — والاتجاهُ يُستنبَط من محفوظ الطالب.
   *
   * وكلُّ ما يتبدّل هنا **ترتيبُ زيارة الأجزاء**: كتلُ الاختبارات
   * وحدودُها وتراكمُ التسميع داخل الجزء لا يمسُّها شيء.
   */
  const desc = direction === 'desc';
  let partNo = desc ? partOfPage(lastPage) : partOfPage(firstPage);
  while (partNo >= 1 && partNo <= 30 && !stopped) {
    // والمُستأنَفُ يرفع البدءَ في أوّل جزءٍ يُزار، ثمّ يسقط أثرُه
    const partStart = Math.max(
      partFirstPage(partNo), firstPage, skipTo || 0
    );
    skipTo = null;
    const partEnd = Math.min(partLastPage(partNo), lastPage);
    if (desc ? partEnd < firstPage : partStart > lastPage) break;

    const partPages = partEnd - partStart + 1;

    // تقسيم صفحات الجزء على عدد اختباراته. والقسمة لا تستوي دائماً —
    // الجزء الأول إحدى وعشرون صفحة — فتُوزَّع البقيّة على أواخر الكتل،
    // ولا يُترك الفائض كتلةً خامسة يتبعها اختبارٌ خامس يخالف عُرف الدار.
    const blocks = [];
    if (perPart > 0) {
      const n = Math.min(perPart, Math.max(1, Math.ceil(partPages / step)));
      const base = Math.floor(partPages / n);
      const extra = partPages - base * n;
      let p = partStart;
      for (let b = 0; b < n; b++) {
        // البقيّة إلى أواخر الكتل: الاختبار الأخير أقدرُ على حملها
        const size = base + (b >= n - extra ? 1 : 0);
        blocks.push({ start: p, end: p + size - 1 });
        p += size;
      }
    } else {
      blocks.push({ start: partStart, end: partEnd });
    }

    for (let b = 0; b < blocks.length && !stopped; b++) {
      const block = blocks[b];
      let cursor = block.start;

      // والمشيُ بالأنصاف: نصفُ الصفحة `2P` لأعلاها و`2P+1` لأسفلها،
      // فالصفحةُ الصحيحةُ نصفان والخطوةُ الكسريّةُ عددٌ منها
      let half = block.start * 2;
      const blockLastHalf = block.end * 2 + 1;

      while (half <= blockLastHalf && !stopped) {
        const lastHalf = Math.min(half + halfStep - 1, blockLastHalf);
        // يُسمّع ما تراكم في الكتلة ومعه جديد هذا اللقاء
        push({
          type: 'new',
          fromPage: block.start,
          toPage: Math.floor(lastHalf / 2),
          newFromPage: Math.floor(half / 2),
          newToPage: Math.floor(lastHalf / 2),
          ...(halved
            ? {
              fromHalf: 0,
              toHalf: lastHalf % 2,
              newFromHalf: half % 2,
              newToHalf: lastHalf % 2
            }
            : {}),
          pages: Math.round(
            ((lastHalf - block.start * 2 + 1) / 2) * 100
          ) / 100,
          part: partNo
        });
        half = lastHalf + 1;
      }

      // اختبارُ الكتلة يجمع الجزء من أوّله إلى آخرها: ٥ ثم ١٠ ثم ١٥ ثم
      // الجزء كلّه — «من أجل تثبيت الصفحات»
      if (perPart > 0 && !stopped) {
        push({
          type: 'test',
          fromPage: Math.ceil(partStart),
          toPage: Math.ceil(block.end),
          pages: Math.round((block.end - partStart + 1) * 100) / 100,
          part: partNo,
          testNumber: b + 1
        });
      }
    }

    partNo += desc ? -1 : 1;
  }

  return { items, totalPages: total, truncated: stopped };
}

/**
 * مدى ما حفظه الطالب فعلاً — **وهو وعاءُ المراجعة.**
 *
 * والمراجعةُ لا تكون فيما يحفظه اليوم: يُسمّع الجديدَ حفظاً، ويُسمّع
 * ما استقرّ عنده مراجعةً. فوعاؤها ما أتمّه لا ما هو فيه.
 *
 * ويُمشى فيه بترتيب حفظه: من حفظ نازلاً بدأ مراجعتَه بالجزء الثلاثين
 * (أوّلِ ما حفظ) ثم التاسع والعشرين — بالتسلسل نفسِه الذي يُبنى به
 * جدولُ الحفظ، فلا يقفز بين الأجزاء قفزةً لا معنى لها.
 *
 * @returns {{firstPage:number, pages:number}|null} `null` لمن لا محفوظَ له
 */
function memorizedSpan(parts, direction) {
  const list = [...new Set((parts || []).map(Number))];
  const has = (n) => list.includes(n);
  let run = 0;
  while (run < 30 && has(direction === 'desc' ? 30 - run : 1 + run)) run += 1;
  if (run <= 0) return null;

  // الأجزاءُ المتتابعة بترتيب حفظها
  const juz = [];
  for (let k = 0; k < run; k += 1) {
    juz.push(direction === 'desc' ? 30 - k : 1 + k);
  }
  const pages = juz.reduce(
    (sum, n) => sum + (partLastPage(n) - partFirstPage(n) + 1),
    0
  );
  return { firstPage: partFirstPage(juz[0]), pages };
}

/**
 * تدوير الوعاء: يُعاد على أوّله حتى يبلغ العددَ المطلوب.
 *
 * والمراجعةُ تدور بطبعها في دور التحفيظ: يُراجَع المحفوظُ دورةً بعد
 * دورة، فمن أتمّ وعاءه في الأربعين استأنفه في الحادي والأربعين. وبلا
 * هذا يبقى بلا مراجعةٍ آخرَ الفصل وهو أحوجُ ما يكون إليها.
 *
 * @param {number[]} seq الوعاء
 * @param {number} pages كم صفحةً تُطلَب
 */
function cycleSequence(seq, pages) {
  const count = Math.max(0, Math.trunc(Number(pages) || 0));
  if (!Array.isArray(seq) || seq.length === 0 || count === 0) return [];
  const out = [];
  while (out.length < count) {
    out.push(...seq.slice(0, Math.min(seq.length, count - out.length)));
  }
  return out;
}

/**
 * الوعاءُ من تسلسلٍ مُدار: ما قبل أوّل عودةٍ إلى رأسه.
 *
 * ويُحتاج عند تعديل كمية الفصل بعد إسناده: التسلسلُ المحفوظ مُدارٌ على
 * الكمية القديمة، فلا يُقصّ ولا يُمدّ كما هو — بل يُستخرَج وعاؤه (محفوظُ
 * الطالب) ويُدار من جديد على الكمية الجديدة. وما لم يُدَر أصلاً لا رأسَ
 * له يُعاد إليه فيُردّ كما هو.
 *
 * @param {number[]} seq
 * @returns {number[]}
 */
function cycleVessel(seq) {
  if (!Array.isArray(seq) || seq.length === 0) return [];
  for (let i = 1; i < seq.length; i += 1) {
    if (seq[i] === seq[0]) return seq.slice(0, i);
  }
  return seq.slice();
}

/**
 * **سُلَّمُ الكميات التي تُجرَّب — وهو ما تعرضه الشاشةُ لا غير.**
 *
 * ولا يُقترَح ما لا يُعرَض: شاشةُ الخطة تعرض كمياتٍ معدودةً في صفٍّ من
 * الخيارات، والسلَّمُ فيها **مُتفاوتُ الدرجات**: أنصافٌ إلى الخمسة، ثمّ
 * ٦ و٨ و١٠ و١٥ و٢٠ في المراجعة. فلو بحث الحسابُ نصفاً نصفاً لَردَّ
 * سبعةً أو أحدَ عشرَ — **فتُكتَب في الخطة ولا يُوافقها خيارٌ معروض**،
 * فينظر الشيخُ إلى صفِّ الخيارات فلا يرى شيئاً مختاراً ولا يدري لِمَ.
 *
 * فيُمرَّر السلَّمُ من الشاشة نفسِها، فلا يُكتَب في موضعين ولا يفترقان.
 * ومن لم يُمرِّره فأنصافٌ إلى سقفه — وهو الأصلُ القديم.
 *
 * @param {number[]} [allowed] سلَّمُ الشاشة
 * @param {number} [maxPace] سقفٌ يُعمَل به حين لا سلَّم
 */
function paceLadder(allowed, maxPace) {
  if (Array.isArray(allowed)) {
    const clean = [...new Set(allowed.map(Number))]
      .filter((n) => Number.isFinite(n) && n >= MIN_PACE && n <= MAX_PACE)
      .sort((a, b) => a - b);
    // والسلَّمُ الفاسدُ بجملته يعود إلى الأنصاف، ولا يُردّ الحسابُ فارغاً
    if (clean.length) return clean;
  }
  const ceiling = Math.min(
    MAX_PACE,
    Math.max(MIN_PACE, Number(maxPace) || MAX_PACE)
  );
  const out = [];
  for (let half = MIN_PACE * 2; half <= ceiling * 2; half += 1) {
    out.push(half / 2);
  }
  return out;
}

/**
 * **الكميةُ في اللقاء التي يبلغ بها الطالبُ آخرَ المدى مع آخرِ لقاء.**
 *
 * قال صاحبُ الدار: «يقسم المادة المطلوبة على عدد اللقاءات». وظاهرُ
 * القسمة `صفحات ÷ لقاءات`، **وهو خطأ**: الاختباراتُ لقاءاتٌ أيضاً ولا
 * مقرَّرَ جديدَ فيها. فجزءٌ من عشرين صفحةً بأربعة اختبارات يحتاج
 * أربعةً وعشرين لقاءً لا عشرين — فمن قسم على العشرين خرج جدولُه أطولَ
 * من فصله بمقدار اختباراته، **ويظهر ذلك بعد فوات الفصل لا قبله**.
 *
 * ولا يُحسَب ذلك بصيغةٍ تقريبية: كتلُ الاختبارات تتبع حدودَ الأجزاء،
 * والأجزاءُ متفاوتة. فيُجرَّب المكيالُ نفسُه الذي يُبنى به الجدول —
 * نصفاً فنصفاً — ويُؤخذ **أصغرُ كميةٍ يسعها الفصل**: أصغرُها أرفقُ
 * بالطالب، وما دونها يفيض عن الفصل.
 *
 * @returns {{pagesPerMeeting:number, meetingsNeeded:number}|null}
 *   و`null` لمدىً لا يصحّ أو لقاءاتٍ لا تُعقَل
 */
function paceFor({
  unit, from, to, testsPerPart = 4, meetings, maxPace = MAX_PACE, allowed
} = {}) {
  const range = toPageRange({ unit, from, to });
  const cap = Math.trunc(Number(meetings));
  if (!range || !Number.isFinite(cap) || cap < 1) return null;

  const tries = paceLadder(allowed, maxPace);

  let fallback = null;
  for (const step of tries) {
    const r = generateSchedule({
      unit, from, to, pagesPerMeeting: step, testsPerPart, meetings: null
    });
    if (r.items.length === 0) continue;
    fallback = { pagesPerMeeting: step, meetingsNeeded: r.items.length };
    if (r.items.length <= cap) return fallback;
  }
  // ولو لم يسعه الفصلُ بأوسع مكيال رُدَّ أوسعُه: يُقال للشيخ إنّه لا
  // يكفي، ولا يُترك بلا رقم
  return fallback;
}

module.exports = {
  generateSchedule,
  paceFor,
  paceLadder,
  cycleVessel,
  pageSequence,
  cycleSequence,
  memorizedSpan,
  partFirstPage,
  partLastPage,
  partOfPage,
  toPageRange,
  PART_START_PAGE,
  UNIT_MAX,
  LAST_PAGE
};
