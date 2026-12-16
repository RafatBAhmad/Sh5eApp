/**
 * تفريغُ تلاوةٍ مُسجَّلة بتوقيتِ كلِّ كلمة.
 *
 * **وهذا غيرُ الجسر الحيّ.** الجسرُ يفرّغ ما يُقال لحظةَ قوله ولا
 * يُعطي توقيتاً، ونموذجُه لا يدعم توقيتَ الكلمات أصلاً. وبابُ التجويد
 * يقوم على الزمن: كم مكثت «جَآءَ» وكم مكثت «قَالَ» — فلا بدَّ من
 * تفريغِ ملفٍّ مُسجَّل.
 *
 * والمسار `POST /v1beta/interactions` بـ`timestamp_granularities:
 * ['word']`، فيرُدُّ لكلّ كلمةٍ `start_offset` و`end_offset`.
 *
 * **ولا مفتاحَ هنا ولا نموذجَ مكتوبٌ في الشيفرة بلا بديل**: كلاهما من
 * البيئة. وقد سبق في هذا المستودع أن اسمَ نموذجٍ خاطئاً عطّل الميزةَ
 * في صمت، فمن بدّلته جوجلُ غداً يُبدَّل بمتغيّرٍ لا بإصدارٍ في المتجر.
 */

const logger = require('../utils/logger');

const ENDPOINT = () => (process.env.GEMINI_INTERACTIONS_URL
  || 'https://generativelanguage.googleapis.com/v1beta/interactions');

const MODEL = () => (process.env.GEMINI_WORD_TRANSCRIBE_MODEL
  || 'gemini-transcribe-1');

/** حدُّ ما يُرسَل في الطلب نفسِه — وما جاوزه يحتاج Files API */
const MAX_INLINE_BYTES = 18 * 1024 * 1024;

/** مهلةُ الطلب: التفريغُ أبطأ من الطلبات العادية وأسرعُ من دقيقة */
const TIMEOUT_MS = () => {
  const raw = parseInt(process.env.GEMINI_TRANSCRIBE_TIMEOUT_MS, 10);
  return Number.isFinite(raw) && raw > 0 ? raw : 90 * 1000;
};

class TranscribeUnavailable extends Error {
  constructor(message) {
    super(message || 'تفريغُ التلاوة غير متاح الآن');
    this.name = 'TranscribeUnavailable';
  }
}

/** `"1.250s"` → ١٢٥٠ — وما لم يكن نصّاً بهذه الصيغة فلا توقيتَ له */
function offsetMs(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value * 1000;
  const match = /^(-?\d+(?:\.\d+)?)s$/.exec(String(value || '').trim());
  if (!match) return null;
  return Math.round(parseFloat(match[1]) * 1000);
}

/**
 * كلماتُ الردّ بتوقيتاتها.
 *
 * والبحثُ عن `word_info` في كل خطوةٍ وكل محتوى: شكلُ الردّ قد يزيد
 * خطوةً أو يُغيّر ترتيبَها، والكلماتُ هي المقصودة لا موضعُها في
 * الشجرة.
 */
function wordsOf(payload) {
  const out = [];
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  steps.forEach((step) => {
    const content = Array.isArray(step?.content) ? step.content : [];
    content.forEach((part) => {
      const notes = Array.isArray(part?.annotations) ? part.annotations : [];
      notes.forEach((note) => {
        if (note?.type !== 'word_info') return;
        const text = String(note.text || '').trim();
        const start = offsetMs(note.start_offset ?? note.startOffset);
        const end = offsetMs(note.end_offset ?? note.endOffset);
        if (!text || start === null || end === null) return;
        out.push({ text, startMs: start, endMs: end, ms: Math.max(0, end - start) });
      });
    });
  });
  return out;
}

/**
 * تفريغُ صوتٍ مُسجَّل إلى كلماتٍ بتوقيتاتها.
 *
 * @param {{audio:Buffer, mimeType:string, language?:string}} input
 * @returns {Promise<Array<{text:string,startMs:number,endMs:number,ms:number}>>}
 */
async function transcribeWords({ audio, mimeType, language = 'ar' }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new TranscribeUnavailable('تفريغُ التلاوة غير مُفعَّل على الخادم');
  if (!Buffer.isBuffer(audio) || audio.length === 0) {
    throw new TranscribeUnavailable('لا صوتَ في الطلب');
  }
  if (audio.length > MAX_INLINE_BYTES) {
    throw new TranscribeUnavailable('التسجيلُ أكبرُ ممّا يُرسَل — سمّعْ مقطعاً أقصر');
  }

  const body = {
    model: MODEL(),
    input: [
      {
        role: 'user',
        content: [
          {
            type: 'audio',
            data: audio.toString('base64'),
            mime_type: mimeType || 'audio/wav'
          }
        ]
      }
    ],
    generation_config: {
      transcription_config: {
        // «حرفيّاً» لا «ذكيّاً»: التنسيقُ الذكيّ يُصلح الكلامَ ويُرقّمه،
        // ونحن نُقابل بالقرآن كلمةً كلمة — فإصلاحُه إفسادٌ ها هنا
        mode: { type: 'verbatim' },
        timestamp_granularities: ['word'],
        language_codes: [language]
      }
    }
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS());
  let res;
  try {
    res = await fetch(ENDPOINT(), {
      method: 'POST',
      headers: {
        'x-goog-api-key': key,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (error) {
    logger.error('Gemini transcribe request failed', { error: error.message });
    throw new TranscribeUnavailable('تعذّر الوصولُ إلى خدمة التفريغ');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    // ولا يُسجَّل نصُّ الردّ كاملاً: قد يحمل من الطلب ما لا يُسجَّل
    logger.error('Gemini transcribe rejected', { status: res.status });
    throw new TranscribeUnavailable('رفضت خدمةُ التفريغ الطلب');
  }

  let payload;
  try {
    payload = await res.json();
  } catch (error) {
    throw new TranscribeUnavailable('ردُّ خدمة التفريغ غير مفهوم');
  }

  return wordsOf(payload);
}

module.exports = {
  transcribeWords,
  wordsOf,
  offsetMs,
  TranscribeUnavailable,
  MAX_INLINE_BYTES
};
