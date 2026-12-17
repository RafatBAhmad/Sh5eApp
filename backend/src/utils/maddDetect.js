/**
 * كشفُ المدود في الرسم العثماني — **بعلامة المدّ لا بالاستنباط.**
 *
 * وهذا أهمُّ ما في هذا الملفّ: نصُّ تنزيل العثماني يكتب فوق كلّ مدٍّ
 * فرعيٍّ **علامةَ المدّ** (U+0653 ٓ)، فلا يُستنبَط المدُّ من تتابع
 * الحروف والحركات. وقِيس ذلك على المصحف كلِّه: ٥٣٧٦ علامةً، تُصنَّف
 * كلُّها إلى مدٍّ بالهمز أو لازمٍ أو حرفٍ من فواتح السور، ولا يبقى
 * منها شيءٌ مجهول.
 *
 * **والمدُّ الطبيعيُّ لا علامةَ له** — وهو المراد: حركتان، وهو الأصل.
 * فما لا علامةَ عليه لا يُقاس عليه شيء.
 *
 * ولمَ لا يُستنبَط؟ لأنّ الاستنباط يحتاج معرفةَ همزة الوصل من القطع،
 * والألفِ الصامتة من المنطوقة، واللامِ الشمسية، والوقفِ من الوصل —
 * وكلُّ غلطةٍ فيه تُحسَب على الطالب خطأً لم يقع. والعلامةُ مكتوبةٌ في
 * الأصل بيد من يعرف.
 *
 * **وقد جُمع المتّصلُ والمنفصل في بابٍ واحد عمداً.** الفرقُ بينهما أنّ
 * الهمزة في الكلمة نفسها أو في التالية، وهو فرقٌ في التسمية لا في
 * المقدار: كلاهما أربعُ حركاتٍ في رواية حفصٍ من الشاطبية. والرسمُ
 * يَصِل المنادى («يَٰٓأَيُّهَا») فيصير في كلمةٍ واحدة وهو منفصلٌ
 * حكماً — فالتسميةُ تغلط والمقدارُ لا يغلط. **ولا يُقال للطالب اسمٌ
 * قد يكون خطأً.**
 */

const MADDAH = 'ٓ';
const SHADDA = 'ّ';
const SUKUN = 'ْ';
/** الدائرةُ فوق الألف: ألفٌ تُكتَب ولا تُنطَق */
const SILENT = '۟';
const ALEF = 'ا';

const HAMZA_LETTER = /[ءآأؤإئ]/;
/** الهمزةُ قد تأتي علامةً فوق الحرف أو تحته لا حرفاً مستقلاً */
const HAMZA_MARK = /[ٕٔ]/;
const MARK = /[ؗ-ًؚ-ْٖ-ٰٟۖ-ۭـ]/;
const LETTER = /[ء-غف-يٱ]/;
const HARAKA = /[ً-ْ]/;
const STOP_MARK = /[ۖ-ۭؗ-ؚ]/;

/**
 * أنواعُ المدّ كما تُعرَض — بالمقدار لا بالاسم.
 *
 * `hamza`  مدٌّ لهمزٍ بعده: أربعُ حركات (متّصلاً كان أو منفصلاً)
 * `lazim`  مدٌّ لازم: ستُّ حركات
 * `letters` حرفٌ من فواتح السور: ستٌّ، إلا العينَ فلها وجهان
 * `soft`   ما يُمَدّ بوجهين فأكثر — لا يُحكَم عليه
 */
const KINDS = {
  hamza: { harakat: 4, label: 'مدٌّ لهمزٍ بعده', judged: true },
  lazim: { harakat: 6, label: 'مدٌّ لازم', judged: true },
  letters: { harakat: 6, label: 'حرفٌ من فواتح السور', judged: true },
  soft: { harakat: null, label: 'مدٌّ بوجهين', judged: false }
};

/** حروفُ فواتح السور التي تُمَدّ ستّاً — والعينُ ليست منها */
const LETTER_MADD = new Set(['ل', 'م', 'ص', 'ك', 'س', 'ق', 'ن']);

/** أوّلُ حرفٍ منطوقٍ في كلمة، بعد تخطّي علامات الوقف */
function opensWithHamza(word) {
  if (!word) return false;
  const bare = word.replace(/^[ۖ-ۭ]+/, '');
  return HAMZA_LETTER.test(bare[0] || '') || HAMZA_MARK.test(bare[1] || '');
}

/**
 * نوعُ مدٍّ واحد: تُقرأ الكلمةُ من بعد العلامة، فإن لُقي همزٌ فأربع،
 * وإن لُقي ساكنٌ أو مشدّدٌ فستّ، وإن انتهت الكلمةُ نُظر فيما بعدها.
 *
 * @param {string} word الكلمة بالرسم العثماني
 * @param {number} at موضعُ علامة المدّ فيها
 * @param {string[]} after الكلمات التي تليها
 */
function kindAt(word, at, after) {
  for (let j = at + 1; j < word.length; j += 1) {
    const ch = word[j];
    if (HAMZA_MARK.test(ch) || HAMZA_LETTER.test(ch)) return 'hamza';
    if (MARK.test(ch)) continue;
    if (!LETTER.test(ch)) continue;

    // حركاتُ هذا الحرف، ثم ما يليه
    let k = j + 1;
    let marks = '';
    while (k < word.length && MARK.test(word[k])) {
      marks += word[k];
      k += 1;
    }
    if (HAMZA_MARK.test(word[k] || '')) return 'hamza';
    if (marks.includes(SHADDA) || marks.includes(SUKUN)) return 'lazim';

    // ألفٌ صامتة: تُتخطّى كأن لم تكن
    if (ch === ALEF && (marks.includes(SILENT) || k >= word.length)) {
      j = k - 1;
      continue;
    }

    /**
     * حرفٌ بلا حركةٍ يليه مشدَّد: لامٌ شمسيةٌ أُدغمت — ومدُّه لازم.
     * («ءَآلذَّكَرَيْنِ»: ألفٌ ممدودة، ثم لامٌ ساكتة، ثم ذالٌ مشدّدة.)
     */
    if (!HARAKA.test(marks)) {
      let n = k;
      while (n < word.length && !LETTER.test(word[n])) n += 1;
      let m = n + 1;
      let nextMarks = '';
      while (m < word.length && MARK.test(word[m])) {
        nextMarks += word[m];
        m += 1;
      }
      if (nextMarks.includes(SHADDA)) return 'lazim';
    }
    break;
  }

  // انتهت الكلمةُ ولم يُلقَ شيء
  let next = after[0] || '';
  if (STOP_MARK.test(next[0] || '')) next = after[1] || '';
  if (opensWithHamza(next)) return 'hamza';

  // كلمةٌ بلا حركاتٍ البتّة: حرفٌ من فواتح السور يُنادى باسمه
  if (!HARAKA.test(word)) {
    let j = at - 1;
    while (j > 0 && !LETTER.test(word[j])) j -= 1;
    return LETTER_MADD.has(word[j]) ? 'letters' : 'soft';
  }

  return 'soft';
}

/**
 * مدودُ مقطعٍ من المصحف، كلمةً كلمة.
 *
 * @param {string[]} words كلماتُ المقطع بالرسم العثماني
 * @returns {Array<{index:number, word:string, kind:string, harakat:number|null,
 *   label:string, judged:boolean}>}
 */
function detectMadd(words) {
  const list = Array.isArray(words) ? words.filter(Boolean) : [];
  const found = [];
  list.forEach((word, index) => {
    for (let i = 1; i < word.length; i += 1) {
      if (word[i] !== MADDAH) continue;
      const kind = kindAt(word, i, list.slice(index + 1));
      const spec = KINDS[kind];
      found.push({
        index,
        word,
        kind,
        harakat: spec.harakat,
        label: spec.label,
        judged: spec.judged
      });
    }
  });
  return found;
}

module.exports = { detectMadd, KINDS, MADDAH };
