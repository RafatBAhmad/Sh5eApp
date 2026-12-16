/**
 * قياسُ المدّ على توقيتات الكلمات — **بإيقاع الطالب نفسِه لا بالمليّ ثانية.**
 *
 * **وهذا هو الأصلُ في البابِ كلِّه.** المدُّ يُقاس بالحركات لا بالزمن:
 * «أربعُ حركات» عند المتمهّل نصفُ ثانيةٍ وعند المسرع ربعُها، وكلاهما
 * مصيب. فمن حكم بعتبةٍ ثابتةٍ بالمليّ ثانية حسب على المتمهّل إشباعاً
 * وعلى المسرع تقصيراً، وكلاهما لم يقع.
 *
 * فتُعايَر الحركةُ من تلاوة الطالب نفسِها: تُؤخَذ كلماتُه التي لا مدَّ
 * فرعيَّ فيها، ويُقسَم زمنُ كلٍّ على حروفها، فيكون الوسيطُ زمنَ حرفٍ
 * عنده. ثم يُقاس ما فيه مدٌّ على ذلك.
 *
 * **وما يُقاس هنا الزمنُ لا الصوت.** توقيتاتُ الكلمات تقول متى بدأت
 * الكلمةُ ومتى انتهت، فتُعرَف بها المدودُ والسكتات — ولا تُعرَف بها
 * المخارجُ ولا التفخيمُ ولا الغنّة كيفاً. ومن وعد الطالبَ بتصحيح
 * مخارجه ثم لم يُنبّهه على ضادٍ نطقها دالاً فقد أساء إليه مرّتين: أخذ
 * مالَه، وتركه يظنّ تلاوتَه سليمة.
 */

/**
 * أقلُّ ما يُعايَر عليه.
 *
 * ودونه لا يُحكَم: وسيطُ خمسِ كلماتٍ ليس إيقاعاً، وحكمٌ على معايرةٍ
 * ضعيفةٍ أسوأُ من لا حكم — إذ يُقال للطالب «قصّرتَ» وهو لم يُقصّر.
 */
const MIN_SAMPLE = 8;

/**
 * ما يُتسامَح فيه قبل أن يُقال «قصّرتَ»: ثلاثةُ أرباعِ زمنِ حرف،
 * أي نحوُ حركةٍ ونصف.
 *
 * والسخاءُ مقصود: التوقيتُ الآليُّ يخطئ بعشراتِ المليّ ثانية، والوقفُ
 * والنَّفَسُ يدخلان فيه. فلا يُنبَّه إلا على تقصيرٍ بيّن.
 */
const SHORT_TOLERANCE = 0.75;

/** حروفٌ تُكتَب ولا تُنطَق، وحركاتٌ ليست حروفاً */
const MARKS = /[ؗ-ًؚ-ٰٟۖ-ۭـ]/g;
const NON_ARABIC = /[^ء-غف-يٱ]/g;

/**
 * حرفٌ يُكتَب ولا يُنطَق: عليه الدائرةُ الصغيرة، كألفِ «قَالُوٓا۟».
 *
 * ويُحذَف قبل العدّ لأنّه لا يأخذ زمناً، ومن عدَّه حسب للكلمة حرفاً
 * زائداً فقصَّر زمنَ الحرف عند صاحبها وحسب عليه مدّاً لم يُقصّره.
 */
const SILENT_LETTER = /[\u0621-\u064A\u0671]\u06DF/g;

/** عددُ حروف الكلمة المنطوقة — به يُقدَّر زمنُها */
function letterCount(word) {
  return String(word || '')
    .replace(SILENT_LETTER, '')
    .replace(MARKS, '')
    .replace(NON_ARABIC, '')
    .length;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * زمنُ حرفٍ عند هذا الطالب، من كلماته التي لا مدَّ فرعيَّ فيها.
 *
 * والوسيطُ لا المتوسّط: كلمةٌ واحدةٌ وقف عندها ليأخذ نَفَسَه تجرّ
 * المتوسّطَ كلَّه، والوسيطُ لا تحرّكه.
 *
 * @param {Array<{index:number, word:string, ms:number}>} words
 * @param {Set<number>} withMadd مواضعُ الكلمات التي فيها مدٌّ فرعيّ
 * @returns {{beat:number, sample:number}|null}
 */
function calibrate(words, withMadd) {
  const rates = [];
  words.forEach((w) => {
    if (withMadd.has(w.index)) return;
    const letters = letterCount(w.word);
    if (letters < 2 || !(w.ms > 0)) return;
    rates.push(w.ms / letters);
  });
  if (rates.length < MIN_SAMPLE) return null;
  return { beat: median(rates), sample: rates.length };
}

/**
 * ما قُصِّر من المدود.
 *
 * @param {Array<{index:number, word:string, ms:number}>} words
 *   كلماتُ التلاوة بتوقيتاتها — `index` موضعُها في نصّ المقابلة
 * @param {Array<{index:number, word:string, harakat:number|null, judged:boolean,
 *   label:string}>} madds مخرَجُ `detectMadd`
 * @returns {{calibrated:boolean, beat:number|null, sample:number,
 *   findings:Array<object>, skipped:number}}
 */
function measureMadd(words, madds) {
  const spoken = (words || []).filter((w) => w && w.ms > 0);
  const judged = (madds || []).filter((m) => m.judged && m.harakat > 2);
  const withMadd = new Set((madds || []).map((m) => m.index));

  const tempo = calibrate(spoken, withMadd);
  if (!tempo) {
    return {
      calibrated: false,
      beat: null,
      sample: spoken.length,
      findings: [],
      skipped: judged.length
    };
  }

  const byIndex = new Map(spoken.map((w) => [w.index, w]));
  const findings = [];
  let skipped = 0;

  judged.forEach((madd) => {
    const said = byIndex.get(madd.index);
    if (!said) {
      // كلمةٌ لم تُنطَق أصلاً: متروكةٌ تُحسَب في المقابلة لا هنا
      skipped += 1;
      return;
    }
    const letters = letterCount(said.word || madd.word);
    // الحركاتُ الزائدةُ على الطبيعيّ، وزمنُها: حركتان بزمنِ حرف
    const extra = (madd.harakat - 2) / 2;
    const expected = (letters + extra) * tempo.beat;
    const shortBy = expected - said.ms;

    if (shortBy > tempo.beat * SHORT_TOLERANCE) {
      findings.push({
        index: madd.index,
        word: madd.word,
        label: madd.label,
        harakat: madd.harakat,
        // بالحركات لا بالمليّ ثانية: هو ما يفهمه الطالب
        shortByHarakat: Math.round((shortBy / tempo.beat) * 2),
        expectedMs: Math.round(expected),
        actualMs: Math.round(said.ms)
      });
    }
  });

  return {
    calibrated: true,
    beat: Math.round(tempo.beat),
    sample: tempo.sample,
    findings,
    skipped
  };
}

module.exports = {
  measureMadd,
  calibrate,
  letterCount,
  median,
  MIN_SAMPLE,
  SHORT_TOLERANCE
};
