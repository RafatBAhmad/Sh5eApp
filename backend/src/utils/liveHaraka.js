/**
 * مقاطعةُ الحركة — المُقرئ يسمع الحركةَ لا الكلمةَ وحدَها.
 *
 * **ولِمَ محرّكٌ ثانٍ أصلاً؟** لأنّ تفريغَ Gemini يردُّ كلماتٍ بلا
 * تشكيل، و`normalizeWord` تُسقط ما بقي منه. فمن قال ضمّةً مكان فتحةٍ
 * لا تراه المقابلةُ النصّية البتّة — وليس ذلك عيباً فيها، وإنما هو
 * حدُّ ما يملكه نصٌّ بلا حركات. والحركةُ تُسمَع ولا تُقرأ، فحَكَمُها
 * نموذجٌ صوتيٌّ: `quran-muaalem` (انظر `muaalemService`).
 *
 * **وهو لا يعمل على مجرى الصوت وإنما على ملفٍّ تامّ.** فالتلاوةُ
 * تُقطَّع عند وقفات الطالب (وهي عينُ ما تُقطَع عنده أدوارُ التفريغ)،
 * ويُرسَل كلُّ مقطعٍ حين يتمّ. ولذلك **تأتي مقاطعةُ الحركة بعد وقفتك
 * لا عند الحرف نفسِه**: نحوَ ثانيتين لمقطع خمس ثوانٍ.
 *
 * وثلاثةُ قيودٍ تحكم متى يُنادى، وكلُّها كلفةٌ تُدفَع بالحوسبة:
 *
 * 1. **واحدٌ في الطريق لا أكثر**: من وقف ثلاثاً في ثانيتين لم تُفتَح
 *    له ثلاثُ تحليلات. والمقطعُ الذي يسقط لا يُعوَّض — التلاوةُ تمضي.
 * 2. **ولا يُرسَل مقطعٌ أقصرُ من [MIN_MS]**: تنحنحٌ أو نَفَسٌ لا نصَّ
 *    فيه، والمحرّكُ يبحث عنه في المصحف فلا يجده.
 * 3. **ولا أطولُ من [MAX_MS]**: حدُّ الخدمة نفسِها خمسَ عشرةَ ثانية،
 *    فيُؤخَذ آخرُ ما فيه لا أوّلُه — آخرُ ما تلاه أقربُ إلى موضعه.
 */

/** أقصرُ مقطعٍ يستحقّ تحليلاً */
const MIN_MS = 1200;

/** وأطولُ ما تقبله الخدمة */
const MAX_MS = 15000;

/** أنواعُ الخطأ التي يُقاطَع عليها هنا */
const KINDS = new Set(['tashkeel', 'letter']);

/**
 * ترويسةُ WAV لعيّناتٍ خامّ ١٦ بت أحاديّة.
 *
 * **ولا تُكتب بالأرقام السحرية**: حقولُ الترويسة محسوبةٌ من المعدّل
 * وعددِ القنوات، فمن بدّل المعدّلَ يوماً لم يَبْقَ عنده ملفٌّ يُقرأ
 * بسرعةٍ أخرى بلا أن يدري لِمَ صار الصوتُ غليظاً.
 */
function wav(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);   // PCM
  header.writeUInt16LE(1, 22);   // قناةٌ واحدة
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32);   // طولُ الإطار
  header.writeUInt16LE(16, 34);  // بتّاتُ العيّنة
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * يُنشَأ لكلّ جلسةِ تسميعٍ يُراد فيها سماعُ الحركة.
 *
 * @param {object} deps
 * @param {(input:{audio:Buffer, mimeType:string}) => Promise<object>}
 *   deps.analyze مُنادي الخدمة — يُحقَن ليُختبَر هذا بلا شبكةٍ ولا نموذج
 * @param {(error:object) => void} deps.onError يُنادى بأوّل خطأٍ في المقطع
 * @param {(error:Error) => void} [deps.onFail] يُنادى إن سقط التحليل
 * @param {number} [deps.sampleRate]
 */
function createHarakaWatcher({ analyze, onError, onFail, sampleRate = 16000 }) {
  let chunks = [];
  let bytes = 0;
  let busy = false;
  let closed = false;
  /** ما قيل من الأخطاء مرّةً لا يُقال ثانية */
  const told = new Set();

  const msOf = (size) => (size / 2 / sampleRate) * 1000;

  return {
    /** عيّناتُ الطالب كما تمضي إلى التفريغ */
    feed(pcm) {
      if (closed || !Buffer.isBuffer(pcm) || pcm.length === 0) return;
      chunks.push(pcm);
      bytes += pcm.length;
      // ولا يُحتفَظ بأكثرَ ممّا يُرسَل: المقطعُ الطويل يُقصّ من أوّله
      while (bytes > (MAX_MS / 1000) * sampleRate * 2 && chunks.length > 1) {
        bytes -= chunks[0].length;
        chunks.shift();
      }
    },

    /**
     * انتهى مقطعٌ عند وقفة الطالب: يُرسَل إن استحقّ.
     *
     * @returns {boolean} أأُرسِل؟ — للاختبار ولقراءة السبب
     */
    cut() {
      const taken = Buffer.concat(chunks, bytes);
      chunks = [];
      bytes = 0;
      if (closed || busy) return false;
      if (msOf(taken.length) < MIN_MS) return false;

      busy = true;
      // ويُنادى هنا لا في `then`: التأجيلُ يجعل النداءَ يقع بعد
      // `cut` بدورةٍ كاملة، فلا يُعرَف من الخارج أأُرسل أم لا
      let pending;
      try {
        pending = analyze({ audio: wav(taken, sampleRate), mimeType: 'audio/wav' });
      } catch (error) {
        busy = false;
        if (!closed && typeof onFail === 'function') onFail(error);
        return false;
      }
      Promise.resolve(pending)
        .then((result) => {
          if (closed) return;
          const found = (result && Array.isArray(result.errors)
            ? result.errors
            : []).filter((e) => KINDS.has(e && e.kind));
          for (const one of found) {
            const key = `${one.kind}:${one.word}:${one.expected}:${one.said}`;
            if (told.has(key)) continue;
            told.add(key);
            // **أوّلُ خطأٍ لا كلُّها**: الشاشةُ تعرض واحدةً وتنتظر
            // «تابِعْ»، وإرسالُ عشرةٍ يملأ الطابورَ بما لن يُرى
            onError(one);
            break;
          }
        })
        .catch((error) => {
          if (!closed && typeof onFail === 'function') onFail(error);
        })
        .finally(() => { busy = false; });
      return true;
    },

    close() {
      closed = true;
      chunks = [];
      bytes = 0;
    }
  };
}

module.exports = { createHarakaWatcher, wav, MIN_MS, MAX_MS, KINDS };
