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
const YEH = /[ىی]/g;                     // ى ی ← ي
const TEH_MARBUTA = /ة/g;                     // ة ← ه
const DIACRITICS = /[ً-ْٰـۖ-ۭ]/g;
const TATWEEL = /ـ/g;
const NON_ARABIC = /[^ء-ي\s]/g;

/**
 * تطبيعُ كلمةٍ عربية للمقارنة.
 *
 * التشكيلُ يُنزَع لأن التعرّف على الصوت لا يُخرجه، والهمزاتُ تُوحَّد لأنه
 * يخلطها. والمقصودُ **موضعُ الخطأ لا رسمُه**: من قال «إنّ» فكُتبت «ان»
 * لم يُخطئ في التلاوة، وإنما أخطأ من كتبَها. ولذلك لا يصلح هذا الحسابُ
 * حَكَماً في الرسم، وإنما في المتروك والمزيد والمبدَل.
 */
function normalizeWord(word) {
  return String(word || '')
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(ALEF, 'ا')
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

  // جدولُ المسافات: d[i][j] أقلُّ تحريرٍ يجعل أوّلَ i من المطلوب
  // مطابقاً لأوّل j ممّا تُلي
  const d = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i += 1) d[i][0] = i;
  for (let j = 0; j <= m; j += 1) d[0][j] = j;

  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const same = sameWord(want[i - 1].key, got[j - 1].key);
      d[i][j] = Math.min(
        d[i - 1][j] + 1,      // تُركت كلمة
        d[i][j - 1] + 1,      // زِيدت كلمة
        d[i - 1][j - 1] + (same ? 0 : 1)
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
      if (d[i][j] === d[i - 1][j - 1] + (same ? 0 : 1)) {
        diff.push({
          type: same ? 'ok' : 'wrong',
          index: i - 1,
          expected: want[i - 1].raw,
          actual: got[j - 1].raw
        });
        i -= 1;
        j -= 1;
        continue;
      }
    }
    if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      diff.push({
        type: 'missed',
        index: i - 1,
        expected: want[i - 1].raw,
        actual: null
      });
      i -= 1;
      continue;
    }
    diff.push({
      type: 'extra',
      index: i,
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
  sameWord
};
