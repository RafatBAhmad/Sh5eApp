/**
 * مطابقةُ التلاوة بالنصّ — كلمةً بكلمة.
 *
 * **ولا نموذجَ لغوياً هنا ولا يكون.** النموذج يُهلوس: يُصحّح آيةً بما
 * ليس منها، أو يتساهل مع خطأ، أو يختلف جوابُه في المرّتين على التلاوة
 * الواحدة. والمصحفُ لا يُصحَّح بالظنّ. فالذي يُستعان به على الكلام هو
 * التعرّفُ على الصوت وحده — يحوّله نصّاً — ثم يُقابَل النصُّ بالنصّ هنا
 * بحسابٍ قاطع: يُعطي الجوابَ نفسه في كل مرّة، ويُختبَر كاملاً بلا
 * مفتاحٍ ولا شبكة.
 *
 * وثلاثةُ أخطاءٍ تُعرَف: كلمةٌ تُركت، وكلمةٌ زيدت، وكلمةٌ أُبدلت بغيرها.
 * وهي عينُ ما يعدّه الشيخ في الحلقة.
 */

/** حروفُ العلّة والهمزات التي تُوحَّد قبل المقارنة */
const ALEF = /[آأإٱ]/g;      // آ أ إ ٱ ← ا
const WAW_HAMZA = /ؤ/g;                       // ؤ ← و
const YEH_HAMZA = /ئ/g;                       // ئ ← ي
const LONE_HAMZA = /ء/g;                      // ء ← تُسقَط
const YEH = /[ىی]/g;                     // ى ی ← ي
const TEH_MARBUTA = /ة/g;                     // ة ← ه
const DIACRITICS = /[ً-ْٰـۖ-ۭ]/g;
const TATWEEL = /ـ/g;
const NON_ARABIC = /[^ء-ي\s]/g;

/**
 * حدودُ ما يُقابَل في طلبٍ واحد.
 *
 * وليست هذه احتياطاً نظرياً: الحسابُ مسافةُ تحريرٍ، وكلفتُها حاصلُ ضربِ
 * الطولين. فنصّان بلا فراغاتٍ طولُ كلٍّ منهما ثمانيةُ آلاف حرفٍ يصيران
 * «كلمةً» واحدة، فتُقاس بينهما مسافةٌ في أربعةٍ وستّين مليون خانة —
 * وNode خيطٌ واحد، فيقف الخادمُ كلُّه لكلّ من ينتظر. وطلبٌ واحدٌ يكفي.
 *
 * والحدُّ الأعلى للكلمة أربعون حرفاً: ليس في العربية ما يبلغه، وما جاوزه
 * فليس كلمةً يُبحَث عن تقاربها.
 *
 * **وحدُّ الكلمات قِيس ولم يُقدَّر.** كان ألفاً وخمسمئة، فقستُه: نصّان
 * بهذا الطول أكثرُ كلماتهما مختلف يستغرقان **ستّاً وعشرين مئةَ جزءٍ من
 * الألف** — لأن كلّ خانةٍ من مليونين وربع تسقط إلى مقارنةٍ ضبابية. وNode
 * خيطٌ واحد، فتلك ثانيتان ونصفٌ يقف فيهما كلُّ من ينتظر. والحدُّ الأول
 * كان يمنع الانفجار ولا يمنع البطء.
 *
 * فصار أربعمئة: نحوُ خمس صفحاتٍ من المصحف. وما يُسمَّع في اللقاء الواحد
 * صفحةٌ أو صفحتان — نحوُ مئةٍ وسبعين كلمة — فالسعةُ ضِعفان ونصف، ومن
 * جاوزها يُقال له: قصّرْ مقطعك.
 *
 * **وأسوأُ حالٍ ممكنة أربعُ مئةِ جزءٍ من الألف وثلاثةٌ وثلاثون، لا مئةٌ
 * وتسعون.** كنتُ قِستُ بكلماتٍ من سبعة أحرف فخرج تسعون ومئة، ثم قِستُ
 * الطولَ نفسَه فتبيّن أنّ ذاك ليس الأسوأ: الحدّان — ثمانيةُ آلاف حرفٍ
 * في المسار وأربعمئة كلمةٍ هنا — يلتقيان عند كلمةٍ من تسعةَ عشرَ حرفاً
 * (٤٠٠ × ٢٠ = ٨٠٠٠)، فيبلغان معاً حدَّيهما. وما دون ذلك تُقيّده
 * الكلماتُ، وما فوقه تُقيّده الأحرف. والنصُّ القرآنيّ الحقيقيّ كلمتُه
 * نحوُ خمسة أحرف: مئةٌ وأربعون جزءاً من الألف.
 *
 * فالأربعُ مئةٍ وثلاثةٌ وثلاثون لا تُبلَغ إلا بنصٍّ مصنوعٍ لبلوغها،
 * ويحدُّ من تكراره حدُّ المسار (عشرون في الدقيقة لكلّ عضو).
 */
const MAX_WORDS = 400;
const MAX_WORD_CHARS = 40;

/** يُرفع حين يتجاوز النصُّ ما يُقابَل — ليردّه المسار ٤٠٠ لا ٥٠٠ */
class RecitationTooLong extends Error {
  constructor() {
    super('النصّ أطول ممّا يُقابَل في مرّةٍ واحدة');
    this.name = 'RecitationTooLong';
    this.maxWords = MAX_WORDS;
  }
}

/**
 * تطبيعُ كلمةٍ عربية للمقارنة.
 *
 * التشكيلُ يُنزَع لأن التعرّف على الصوت لا يُخرجه، والهمزاتُ تُوحَّد لأنه
 * يخلطها. والمقصودُ **موضعُ الخطأ لا رسمُه**: من قال «إنّ» فكُتبت «ان»
 * لم يُخطئ في التلاوة، وإنما أخطأ من كتبَها. ولذلك لا يصلح هذا الحسابُ
 * حَكَماً في الرسم، وإنما في المتروك والمزيد والمبدَل.
 *
 * **والهمزاتُ كلُّها لا الممدودةَ وحدها**: ؤ وئ وء تُوحَّد كما تُوحَّد
 * آ وأ وإ. ولولا ذلك لَعُدّت «جاءت» و«جات» كلمتين — وهما في السمع
 * واحدة، والقصيرةُ منهما لا يُغتفَر فيها حرفٌ فتُحسَب خطأً لم يقع.
 * وإسقاطُ الهمزة المفردة يُقارب «سماء» بـ«سما»، وهو تساهلٌ مقصود:
 * الحَكَمُ في المتروك والمبدَل لا في الرسم.
 */
function normalizeWord(word) {
  return String(word || '')
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(ALEF, 'ا')
    .replace(WAW_HAMZA, 'و')
    .replace(YEH_HAMZA, 'ي')
    .replace(LONE_HAMZA, '')
    .replace(YEH, 'ي')
    .replace(TEH_MARBUTA, 'ه')
    .replace(NON_ARABIC, '')
    .trim();
}

/** تقطيعُ نصٍّ إلى كلماتٍ مطبَّعة، مع حفظ الأصل للعرض */
function tokenize(text) {
  return String(text || '')
    .split(/\s+/)
    .map((raw) => ({ raw, key: normalizeWord(raw) }))
    .filter((t) => t.key.length > 0);
}

/**
 * مسافةُ ليفنشتاين بين كلمتين — بها يُفرَّق الإبدالُ عن اللفظِ المقارب.
 *
 * ومحدودةٌ بسقف: كلمتان تتباعدان فوقه لا يُهمّ كم بالضبط، والقطعُ
 * المبكر يوفّر عملاً في مقارنةٍ تجري لكل كلمةٍ في الصفحة.
 */
function levenshtein(a, b, cap = 4) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost
      );
      if (current[j] < rowMin) rowMin = current[j];
    }
    if (rowMin > cap) return cap + 1;
    previous = current;
  }
  return previous[b.length];
}

/**
 * أهُما كلمةٌ واحدة؟
 *
 * التطابقُ التامّ بعد التطبيع، أو تقاربٌ يسيرٌ يُغتفَر لأن التعرّف على
 * الصوت يُخطئ حرفاً في الكلمة الطويلة. والقصيرةُ لا يُغتفَر فيها شيء:
 * «مِن» و«عن» بينهما حرفٌ واحد وهما كلمتان.
 */
function sameWord(a, b) {
  if (a === b) return true;
  if (a.length <= 3 || b.length <= 3) return false;
  // ما جاوز الأربعين حرفاً ليس كلمةً يُبحَث عن تقاربها — وهو الطريق
  // الذي تصير به هذه الدالّةُ مسافةً في ملايين الخانات (انظر MAX_WORD_CHARS)
  if (a.length > MAX_WORD_CHARS || b.length > MAX_WORD_CHARS) return false;
  const allowed = a.length >= 7 ? 2 : 1;
  return levenshtein(a, b, allowed) <= allowed;
}

/**
 * مقابلةُ ما تُلي بما كان ينبغي أن يُتلى.
 *
 * الخوارزمية مسافةُ تحريرٍ على مستوى الكلمات ثم تتبّعٌ عكسيّ يستخرج
 * موضعَ كل خطأ — لا مجرّدَ عددٍ: الشيخ يحتاج أن يقول «تركتَ هذه
 * الكلمة» لا «أخطأتَ ثلاثاً».
 *
 * @param {string} expected النصّ الذي كان ينبغي أن يُتلى
 * @param {string} actual ما فُهم من التلاوة
 * @returns {{
 *   total:number, correct:number, missed:Array, extra:Array, wrong:Array,
 *   score:number, diff:Array
 * }}
 */
/**
 * موضعُ الكلمة في المتلوّ — `actualIndex`.
 *
 * وهو ما يربط المقابلةَ بالتوقيت: بابُ التجويد يحتاج أن يعرف كم مكثت
 * الكلمةُ المعيّنة، والتوقيتُ يأتي مرقَّماً بترتيب ما نُطِق لا بترتيب
 * ما كان ينبغي أن يُتلى. فلولا هذا الرقمُ لَما عُرف أيُّ توقيتٍ لأيّ
 * كلمةٍ متى تُرك شيءٌ أو زِيد.
 */
function matchRecitation(expected, actual) {
  const want = tokenize(expected);
  const got = tokenize(actual);

  const n = want.length;
  const m = got.length;

  if (n === 0) {
    return {
      total: 0, correct: 0, missed: [], extra: [], wrong: [],
      score: 0, diff: []
    };
  }

  // يُردّ ولا يُقتطَع: من اقتُطع نصُّه رأى كلماتٍ «متروكة» لم يتركها،
  // فظنّ أنه أخطأ وهو مُصيب — وذاك أسوأُ من أن يُقال له «قصّرْ مقطعك»
  if (n > MAX_WORDS || m > MAX_WORDS) throw new RecitationTooLong();

  /**
   * جدولُ المسافات مسطَّحاً في مصفوفةٍ نمطيّة: `d[i * w + j]` أقلُّ
   * تحريرٍ يجعل أوّلَ i من المطلوب مطابقاً لأوّل j ممّا تُلي.
   *
   * ولمَ نمطيّةً مسطَّحة؟ لأن الجدول المُصفوف من مصفوفاتٍ عادية يأخذ
   * ثماني بايتاتٍ للخانة وترويسةً لكل صفّ: عند الحدّ الأعلى يبلغ نحوَ
   * مئة وثمانين ميغابايت في الطلب الواحد. وهذه بايتان للخانة —
   * والمسافةُ لا تتجاوز عددَ الكلمات فتسع في `Uint16`.
   */
  const w = m + 1;
  const d = new Uint16Array((n + 1) * w);
  for (let i = 0; i <= n; i += 1) d[i * w] = i;
  for (let j = 0; j <= m; j += 1) d[j] = j;

  for (let i = 1; i <= n; i += 1) {
    const row = i * w;
    const prev = row - w;
    for (let j = 1; j <= m; j += 1) {
      const same = sameWord(want[i - 1].key, got[j - 1].key);
      d[row + j] = Math.min(
        d[prev + j] + 1,          // تُركت كلمة
        d[row + j - 1] + 1,       // زِيدت كلمة
        d[prev + j - 1] + (same ? 0 : 1)
      );
    }
  }

  // التتبّعُ العكسي: منه تُعرف مواضعُ الأخطاء لا عددُها
  const diff = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const same = sameWord(want[i - 1].key, got[j - 1].key);
      if (d[i * w + j] === d[(i - 1) * w + j - 1] + (same ? 0 : 1)) {
        diff.push({
          type: same ? 'ok' : 'wrong',
          index: i - 1,
          actualIndex: j - 1,
          expected: want[i - 1].raw,
          actual: got[j - 1].raw
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }
    if (i > 0 && d[i * w + j] === d[(i - 1) * w + j] + 1) {
      diff.push({
        type: 'missed',
        index: i - 1,
        actualIndex: null,
        expected: want[i - 1].raw,
        actual: null
      });
      i -= 1;
      continue;
    }
    diff.push({
      type: 'extra',
      index: i,
      actualIndex: j - 1,
      expected: null,
      actual: got[j - 1].raw
    });
    j -= 1;
  }
  diff.reverse();

  const missed = diff.filter((x) => x.type === 'missed');
  const extra = diff.filter((x) => x.type === 'extra');
  const wrong = diff.filter((x) => x.type === 'wrong');
  const correct = diff.filter((x) => x.type === 'ok').length;

  /**
   * العلامةُ من مئة: نسبةُ ما أُصيب من المطلوب، تُخصَم منها الزيادات.
   *
   * والزيادةُ تُخصَم ولا تُهمَل: من زاد في كتاب الله كمن نقص. ولكنها
   * تُقاس على المطلوب لا على المتلوّ، وإلا لَخفّ وزنُها كلّما أكثر.
   */
  // و`raw` تنزل تحت الصفر عمداً قبل أن تُقصّ: من زاد عشرين كلمةً على
  // أربعٍ أصابها فحسابُه سالب، ثم يُقصّ عند الصفر — فليست هذه غفلةً عن
  // إشارةٍ لم تُحسَب
  const raw = ((correct - extra.length) / n) * 100;
  const score = Math.max(0, Math.round(raw * 100) / 100);

  return {
    total: n,
    correct,
    missed,
    extra,
    wrong,
    score,
    diff
  };
}

module.exports = {
  matchRecitation,
  normalizeWord,
  tokenize,
  levenshtein,
  sameWord,
  RecitationTooLong,
  MAX_WORDS,
  MAX_WORD_CHARS
};
