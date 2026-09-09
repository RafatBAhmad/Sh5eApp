/**
 * **أسطرُ صفحة المصحف — وبها يُقسَم نصفُها.**
 *
 * أقلُّ ما يُطلَب من طالبٍ في لقاءٍ نصفُ صفحة. والنصفُ لا يستقيم بعدٍّ
 * أعمى: صفحاتُ المصحف المدنيّ خمسةَ عشرَ سطراً، إلّا ما بدأت فيه سورةٌ
 * فيأخذ بانرُ اسمها سطراً وبسملتُها سطراً — فتبقى ثلاثةَ عشر. وسورةُ
 * التوبة وحدها بلا بسملة، فصفحتُها أربعةَ عشر.
 *
 * فنصفُ صفحة المؤمنين (٣٥٠) سبعةُ أسطرٍ ثمّ ستّة، لا سبعةٌ ونصف.
 *
 * **ولا جدولَ جديداً لهذا**: بدايةُ كلّ سورة تُشتقّ من `SURAH_FIRST_AYAH`
 * و`pageOfAyah` — وهما عندنا. فما يُحسَب لا يُحفَظ، ولا يُضاف إلى
 * الحزمة ما يُستنبَط منها.
 */

const { SURAH_FIRST_AYAH, pageOfAyah, LAST_PAGE } = require('./ayahs');

/** أسطرُ الصفحة الكاملة في المصحف المدنيّ */
const FULL_LINES = 15;

/** سورةُ التوبة — الوحيدةُ التي لا بسملةَ في أوّلها */
const AT_TAWBAH = 9;

/**
 * الصفحةُ التي تبدأ فيها كلُّ سورة — يُبنى مرّةً عند أوّل نداء.
 *
 * ويُبنى كسولاً لا عند تحميل الوحدة: أكثرُ من يستورد هذا الملفّ لا
 * يسأل عن سطرٍ قطّ، فلا يُدفَع الثمنُ إلّا لمن سأل.
 */
let startsByPage = null;

function surahStartsOn(page) {
  if (!startsByPage) {
    startsByPage = new Map();
    SURAH_FIRST_AYAH.forEach((globalAyah, index) => {
      if (!globalAyah) return;
      const p = pageOfAyah(globalAyah);
      if (!startsByPage.has(p)) startsByPage.set(p, []);
      // الفهرسُ صفريّ والسورُ تُعَدّ من واحد
      startsByPage.get(p).push(index + 1);
    });
  }
  return startsByPage.get(page) || [];
}

/**
 * أسطرُ الصفحة التي تُكتب فيها الآيات.
 *
 * وتُخصَم لكلّ سورةٍ تبدأ في الصفحة سطراها — الاسمُ والبسملة — إلّا
 * التوبةَ فسطرٌ واحد. وقد تبدأ في الصفحة سورتان أو ثلاث في أواخر
 * المصحف، فيُخصَم لكلٍّ نصيبُها.
 *
 * والصفحتان الأولى والثانية مزخرفتان في إطارٍ لا يسعُ خمسةَ عشرَ سطراً،
 * فما يُحسَب لهما تقديرٌ لا قياس — ولا يُخطَّط بنصف صفحةٍ عليهما عادةً.
 */
function linesOnPage(page) {
  const p = Math.trunc(Number(page));
  if (!Number.isInteger(p) || p < 1 || p > LAST_PAGE) return 0;
  const deduction = surahStartsOn(p)
    .reduce((sum, surah) => sum + (surah === AT_TAWBAH ? 1 : 2), 0);
  return Math.max(1, FULL_LINES - deduction);
}

/**
 * نصفا الصفحة بأسطرهما: الأعلى يأخذ الزائدَ عند الوتر.
 *
 * فثلاثةَ عشرَ سطراً تنقسم سبعةً ثمّ ستّة — والأعلى أَولى بالزائد: هو
 * الذي يُبدأ به، ومن حفظ سبعةً ثمّ ستّاً أهونُ عليه من عكسه.
 */
function halvesOfPage(page) {
  const lines = linesOnPage(page);
  if (lines === 0) return { top: 0, bottom: 0, lines: 0 };
  const top = Math.ceil(lines / 2);
  return { top, bottom: lines - top, lines };
}

/**
 * وصفُ نصفٍ بعينه: «الأعلى» أو «الأسفل»، وكم سطراً فيه.
 * @param {number} page الصفحة
 * @param {0|1} half صفرٌ للأعلى وواحدٌ للأسفل
 */
function halfOf(page, half) {
  const { top, bottom, lines } = halvesOfPage(page);
  const isTop = Number(half) === 0;
  return {
    page: Math.trunc(Number(page)),
    half: isTop ? 0 : 1,
    label: isTop ? 'الأعلى' : 'الأسفل',
    lines: isTop ? top : bottom,
    pageLines: lines
  };
}

/**
 * **تقويمُ كميةِ اللقاء إلى أنصافٍ صحيحة.**
 *
 * تُقرأ من الشيخ أو من طلبٍ قديم، فتُقوَّم إلى أقرب نصفٍ ولا تُبتَر:
 * `Math.trunc` كانت تُسقط النصفَ فتعود ٠٫٥ صفحةً كاملة — أي ضِعفَ ما
 * أراد. ودونَ النصف لا يُقبَل: ثلثُ صفحةٍ لا يراه الطالبُ في مصحفه.
 *
 * @param {*} value ما جاء
 * @param {number} [fallback] ما يُرجَع إليه إن لم يصحّ — والأصلُ صفحة
 */
const halfSteps = (value, fallback = 1) => {
  // والحدُّ واحدٌ للطريقين: كان التقويمُ يُطبَّق على المُعطى وحدَه دون
  // ما يُرجَع إليه، فيمرّ من الباب الثاني ما رُدَّ من الأوّل — ولو كان
  // المرجَعُ ٠٫١ لعاد صفراً: خطةٌ بلا مقرَّرٍ أصلاً
  const clamp = (x) => Math.min(20, Math.max(0.5, Math.round(x * 2) / 2));
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    const f = Number(fallback);
    return Number.isFinite(f) && f > 0 ? clamp(f) : 1;
  }
  return clamp(n);
};

module.exports = {
  FULL_LINES,
  AT_TAWBAH,
  halfSteps,
  linesOnPage,
  halvesOfPage,
  halfOf,
  surahStartsOn
};
