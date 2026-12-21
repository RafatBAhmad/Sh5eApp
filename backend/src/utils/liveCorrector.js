/**
 * المُقرئ الذي يقاطع — كاشفُ الخطأ لحظةً بلحظة في أثناء التلاوة.
 *
 * **ولا يحكم نموذجٌ لغويٌّ هنا كما لا يحكم في `recitationMatch`.** النموذج
 * يُهلوس ويتساهل ويختلف جوابُه في المرّتين، والمصحفُ لا يُصحَّح بالظنّ.
 * فالذي يُستعان به التعرّفُ على الصوت وحده — يحوّل التلاوةَ نصّاً — ثم
 * يُقابَل النصُّ بالنصّ هنا بحسابٍ قاطعٍ يُختبَر بلا مفتاحٍ ولا شبكة.
 *
 * والفرقُ بينه وبين `matchRecitation` أنّ ذاك يُقابل تلاوةً تمّت، وهذا
 * يُقابل تلاوةً جارية: لا يرى ما بعدَ الكلمة، وعليه أن يقرّر الآنَ
 * أيقاطع أم يسكت. **والسكوتُ أهونُ من مقاطعةٍ في غير موضعها**: من
 * قُوطِع وهو مصيبٌ فقد حفظه وثقتَه معاً، ومن أخطأ فلم يُقاطَع رأى خطأه
 * في ورقة النتيجة بعد قليل.
 *
 * ولذلك **لا يُقاطَع على كلمةٍ حتى تُؤكَّد بما بعدها**: التفريغُ الحيُّ
 * يصل متأخّراً ومقطّعاً، فالكلمةُ التي لم تصل بعدُ ليست كلمةً تُركت.
 */

const { tokenize, sameWord, normalizeWord } = require('./recitationMatch');

/**
 * كم كلمةً يُنظَر فيها أمامَ الموضع الحاليّ؟
 *
 * ثلاثٌ: من قفز فوق أكثرَ من ثلاث كلماتٍ لم يَعُدْ في المقطع، وأغلبُ
 * الظنّ أنه بدأ من موضعٍ آخر — ومن بدأ من موضعٍ آخرَ لا يُقاطَع، بل
 * يُترَك حتى تُحسَب تلاوتُه كاملةً في النهاية.
 */
const LOOK_AHEAD = 3;

/**
 * كم كلمةً تُنتظَر لتأكيد الشكّ؟
 *
 * واحدةٌ تكفي: إذا جاءت بعد المشتبَه بها كلمةٌ تقع في موضعها الصحيح
 * فقد مضى الطالبُ ولم يَعُدْ — فالخطأُ وقع. وانتظارُ أكثرَ من ذلك
 * يجعل المقاطعةَ متأخّرةً عن موضعها بآيةٍ كاملة.
 */
const CONFIRM_AFTER = 1;

/**
 * يُنشَأ لكلّ جلسة تسميع: يحفظ المطلوبَ وموضعَ الطالب منه.
 *
 * @param {string} expectedText نصُّ المقطع الذي اختاره الطالب
 */
function createCorrector(expectedText) {
  const want = tokenize(expectedText);

  /** موضعُ الكلمة التالية المنتظَرة من المطلوب */
  let at = 0;
  /** ما وصل من التفريغ ولم يُقابَل بعد */
  let heard = [];
  /**
   * آخرُ ما وصل ولم يُعلَم أتمّ أم لا.
   *
   * فالتفريغُ الحيُّ يصل قِطَعاً لا كلماتٍ تامّة: قد تصل «الرحم» ثم
   * «ـن». ولو قوبلت القطعةُ وحدَها لَحُسبت كلمةً مُبدَلةً وقُوطِع
   * الطالبُ على كلمةٍ لم يُتمّها بعد.
   */
  let tail = '';
  /** ما قيل في الخطأ مرّةً لا يُقال ثانية */
  const reported = new Set();

  /** هل انتهى المطلوب؟ */
  const done = () => at >= want.length;

  /**
   * يُستهلَك من المسموع ما أمكن، ويُردّ ما تأكّد من الأخطاء.
   *
   * @returns {Array<{type:'missed'|'wrong', index:number, expected:string,
   *   said:(string|null)}>}
   */
  function resolve() {
    const found = [];

    while (heard.length > 0 && !done()) {
      const g = heard[0];

      // ١) الكلمةُ في موضعها: يمضي الاثنان معاً
      if (sameWord(g.key, want[at].key)) {
        heard.shift();
        at += 1;
        continue;
      }

      // ٢) أتقع هذه الكلمةُ بعد قليلٍ ممّا هو مطلوب؟ فما بينهما متروك.
      //    وهذا **مؤكَّدٌ بنفسه**: الطالبُ نطق ما بعدها، فما قبلها مضى.
      let skip = 0;
      for (let k = 1; k <= LOOK_AHEAD && at + k < want.length; k += 1) {
        if (sameWord(g.key, want[at + k].key)) {
          skip = k;
          break;
        }
      }
      if (skip > 0) {
        for (let k = 0; k < skip; k += 1) {
          const index = at + k;
          if (!reported.has(index)) {
            reported.add(index);
            found.push({
              type: 'missed',
              index,
              expected: want[index].raw,
              said: null
            });
          }
        }
        heard.shift();
        at += skip + 1;
        continue;
      }

      // ٣) كلمةٌ لا تقع فيما بين يديه. ولا يُحكَم عليها حتى تصل
      //    بعدها أخرى: فقد تكون قطعةً لم تتمّ، أو كلمةً أخطأ التفريغُ
      //    في سماعها وحدَها.
      if (heard.length <= CONFIRM_AFTER) break;

      // ٣أ) **زيادةٌ لا إبدال**: إن وقع المطلوبُ بعدها بكلمةٍ أو
      //     كلمتين فهي مُقحَمة. والتفريغُ يُقحم من عنده: استعاذةً
      //     وبسملةً وتنحنحاً وصوتَ من في البيت. ولا يُقاطَع على زيادة:
      //     مقاطعةُ من لم يُخطئ أسوأُ من السكوت عن خطأ.
      let inserted = 0;
      for (let k = 1; k <= 2 && k < heard.length; k += 1) {
        if (sameWord(heard[k].key, want[at].key)) {
          inserted = k;
          break;
        }
      }
      if (inserted > 0) {
        heard.splice(0, inserted);
        continue;
      }

      // ٣ب) **أهو في موضعٍ آخرَ من المقطع؟** من بدأ من وسطه، أو عاد
      //     إلى أوّله، ليس تاركاً لما قبلَه. فيُلتمَس موضعُه في بقيّة
      //     المطلوب ويُمضى معه في صمت — وتُحسَب تلاوتُه كاملةً في
      //     ورقة النتيجة بعد الإنهاء.
      let resync = -1;
      for (let j = at + LOOK_AHEAD + 1; j < want.length; j += 1) {
        if (sameWord(g.key, want[j].key)) {
          resync = j;
          break;
        }
      }
      if (resync >= 0) {
        heard.shift();
        at = resync + 1;
        continue;
      }

      // ٣ج) **إبدالٌ مؤكَّد**: جاءت بعدها الكلمةُ التي تلي المطلوبة،
      //     فقد وضع هذه مكان تلك ومضى.
      if (sameWord(heard[1].key, want[at + 1] ? want[at + 1].key : '')) {
        const index = at;
        if (!reported.has(index)) {
          reported.add(index);
          found.push({
            type: 'wrong',
            index,
            expected: want[index].raw,
            said: g.raw
          });
        }
        heard.shift();
        at += 1;
        continue;
      }

      // ٣د) ولا شيءَ من ذلك: كلمةٌ لا يُعرَف موضعُها ولا ما أُريد بها.
      //     تُطرَح ولا يُحرَّك الموضع، ولا يُقال للطالب شيء — الحكمُ
      //     بالظنّ على كتاب الله أسوأُ من السكوت.
      heard.shift();
    }

    // ما بقي بعد انتهاء المطلوب لا يُقابَل بشيء
    if (done()) heard = [];

    return found;
  }

  return {
    /**
     * يُطعَم بما وصل من التفريغ، ويردّ ما تأكّد من الأخطاء.
     *
     * @param {string} text قطعةُ تفريغٍ كما وصلت
     */
    feed(text) {
      const raw = String(text || '');
      if (raw.length === 0) return [];

      tail += raw;
      // ما لم ينتهِ بفراغٍ فآخرُه كلمةٌ لم تتمّ: تُحجَز للقطعة التالية
      const endsOpen = !/\s$/.test(tail);
      const parts = tail.split(/\s+/).filter((p) => p.length > 0);
      tail = endsOpen ? (parts.pop() || '') : '';

      for (const part of parts) {
        const key = normalizeWord(part);
        if (key.length > 0) heard.push({ raw: part, key });
      }

      return resolve();
    },

    /**
     * يُعلَن انتهاءُ التلاوة: ما حُجز يُقابَل، ولا يُحكَم على ما بقي
     * من المطلوب — من أنهى عند الآية الثالثة لا يُقاطَع على الرابعة
     * وقد أغلق الجلسة.
     */
    end() {
      if (tail.trim().length > 0) {
        const key = normalizeWord(tail);
        if (key.length > 0) heard.push({ raw: tail.trim(), key });
        tail = '';
      }
      // عند الإنهاء لا ينتظَر تأكيدٌ من كلمةٍ لن تأتي
      const found = resolve();
      while (heard.length > 0 && !done()) {
        const g = heard.shift();
        if (sameWord(g.key, want[at].key)) {
          at += 1;
          continue;
        }
        if (!reported.has(at)) {
          reported.add(at);
          found.push({
            type: 'wrong',
            index: at,
            expected: want[at].raw,
            said: g.raw
          });
        }
        at += 1;
      }
      return found;
    },

    /** موضعُ الطالب من المقطع — للعرض لا للحكم */
    get position() {
      return at;
    },

    /** عددُ كلمات المقطع */
    get total() {
      return want.length;
    }
  };
}

module.exports = { createCorrector, LOOK_AHEAD, CONFIRM_AFTER };
