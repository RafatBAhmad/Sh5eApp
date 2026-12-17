/**
 * تحليلُ التجويد — المرحلةُ السادسة، وهي المدفوعةُ وحدَها مع التسميع.
 *
 * **وما يُقاس هنا ثلاثةُ أشياء لا رابعَ لها اليوم: المدُّ، والمدُّ،
 * والمدّ.** يُكشَف من علامته المكتوبة في الرسم العثماني، ويُقاس بزمنه
 * من توقيتاتِ كلماتِ التلاوة، ويُنبَّه على ما قُصِّر منه.
 *
 * **ولا يُقاس هنا مخرجٌ ولا تفخيمٌ ولا غنّة.** التوقيتُ يقول متى بدأت
 * الكلمةُ ومتى انتهت ولا يقول كيف نُطقت، ومن وعد الطالبَ بتصحيح
 * مخارجه ثم سكت عن ضادٍ نطقها دالاً فقد أخذ مالَه وتركه يظنّ تلاوتَه
 * سليمة. فالردُّ يُصرّح بما قِيسَ (`measures`) ليبنيَ التطبيقُ عليه
 * كلامَه، ولا يُقال للطالب «تجويدُك سليم» وإنما «مدودُك سليمة».
 */

const logger = require('../utils/logger');
const AiUsage = require('../models/AiUsage');
const { uthmaniWords } = require('../utils/quranText');
const { detectMadd } = require('../utils/maddDetect');
const { measureMadd } = require('../utils/maddTiming');
const {
  matchRecitation,
  RecitationTooLong
} = require('../utils/recitationMatch');
const {
  transcribeWords,
  TranscribeUnavailable
} = require('../services/geminiTranscribe');

/** ما يُحلَّل في الطلب الواحد — حارسُ كلفةٍ لا حدُّ تلاوة */
const MAX_AYAHS = 20;

/** أقصى ما يُفكُّ ترميزُه: نحوُ خمسِ دقائق من ١٦ ك.هرتز أحاديّ */
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

/** ترويسةُ WAV، تُطرَح قبل تقدير طول الصوت */
const WAV_HEADER_BYTES = 44;

/** ما يُقاس اليومَ من أبواب التجويد — يُصرَّح به ولا يُترك للظنّ */
const MEASURES = ['madd'];

// @desc    قياسُ مدود التلاوة المُسجَّلة
// @route   POST /api/ai/tajweed
// @access  Private (اشتراك «شيخي AI»)
exports.analyze = async (req, res) => {
  try {
    const surah = Number(req.body.surah);
    const from = Number(req.body.from);
    const to = Number(req.body.to);

    if (to - from + 1 > MAX_AYAHS) {
      return res.status(400).json({
        success: false,
        code: 'too_long',
        message: `حلِّلْ ${MAX_AYAHS} آيةً فأقلّ في المرّة`
      });
    }

    let audio;
    try {
      audio = Buffer.from(String(req.body.audio || ''), 'base64');
    } catch (error) {
      audio = Buffer.alloc(0);
    }
    if (audio.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'أرفِقْ تسجيلَ التلاوة'
      });
    }
    if (audio.length > MAX_AUDIO_BYTES) {
      return res.status(413).json({
        success: false,
        code: 'audio_too_large',
        message: 'التسجيلُ طويلٌ على التحليل — حلِّلْ مقطعاً أقصر'
      });
    }

    let want;
    try {
      want = uthmaniWords(surah, from, to);
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }

    const spoken = await transcribeWords({
      audio,
      mimeType: String(req.body.mimeType || 'audio/wav')
    });

    /**
     * ويُسجَّل المُنفَق بعد التفريغ لا قبله: ما رُفض لم يُحاسَب عليه.
     *
     * والثواني تُقدَّر من حجم الملفّ (١٦ ك.هرتز، عيّنةٌ في بايتين):
     * جوجل تُحاسِب على طول الصوت، والمسجّلُ في التطبيق واحدٌ معلومُ
     * الصيغة. ولو أُخذت من آخر توقيتٍ في الردّ لَنقص ما سكت فيه آخرَ
     * التلاوة، وهو محسوبٌ في الفاتورة.
     */
    const audioSeconds = Math.max(
      0,
      Math.round((audio.length - WAV_HEADER_BYTES) / (16000 * 2))
    );
    AiUsage.record(req.user._id, 'tajweed', { seconds: audioSeconds })
      .catch((error) => logger.error('AI usage record failed', {
        error: error.message
      }));

    if (spoken.length === 0) {
      return res.status(200).json({
        success: true,
        data: {
          measures: MEASURES,
          calibrated: false,
          beat: null,
          sample: 0,
          madds: 0,
          judged: 0,
          skipped: 0,
          findings: [],
          note: 'لم يُفهَم من التسجيل كلام'
        }
      });
    }

    /**
     * المقابلةُ على كلماتِ التفريغ نفسِها لا على نصِّه.
     *
     * فترقيمُ التوقيتات بترتيب ما نُطق، فلو قُوبل النصُّ المتّصلُ
     * وفُصّل بمُفصِّلٍ آخر لَزاد أو نقص كلمةٌ فانزاح كلُّ توقيتٍ بعدها
     * عن صاحبه — ويُقال للطالب «قصّرتَ» في كلمةٍ لم يقل فيها شيئاً.
     */
    const match = matchRecitation(
      want.join(' '),
      spoken.map((w) => w.text).join(' ')
    );

    /**
     * كلماتُ المقطع بزمنها، مرقَّمةً بترتيب المصحف.
     *
     * **والعثمانيُّ هو الذي يُقاس لا ما فُهم من التلاوة**: عددُ الحروف
     * منه يُقدَّر زمنُ الكلمة، والتفريغُ قد يكتب «قالوا» بلا ألفٍ
     * صامتةٍ ولا مدّ.
     */
    const timed = [];
    match.diff.forEach((step) => {
      if (step.type === 'missed' || step.type === 'extra') return;
      const said = spoken[step.actualIndex];
      if (!said || !(said.ms > 0)) return;
      timed.push({ index: step.index, word: want[step.index], ms: said.ms });
    });

    const madds = detectMadd(want);
    const measured = measureMadd(timed, madds);

    res.status(200).json({
      success: true,
      data: {
        measures: MEASURES,
        calibrated: measured.calibrated,
        beat: measured.beat,
        sample: measured.sample,
        madds: madds.length,
        judged: madds.filter((m) => m.judged && m.harakat > 2).length,
        skipped: measured.skipped,
        findings: measured.findings,
        // علامةُ المقابلة تُردّ ليعرف التطبيقُ أنّ ضعفَها سببُ قلّةِ
        // ما قِيسَ — لا ليُعرَض مرّتين
        matchScore: match.score
      }
    });
  } catch (error) {
    if (error instanceof TranscribeUnavailable) {
      return res.status(503).json({
        success: false,
        code: 'transcribe_unavailable',
        message: error.message
      });
    }
    if (error instanceof RecitationTooLong) {
      return res.status(400).json({
        success: false,
        code: 'too_long',
        message: 'المقطعُ أطولُ ممّا يُقابَل'
      });
    }
    logger.error('Error in tajweed analyze:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تحليلُ التجويد' });
  }
};

exports.MAX_AYAHS = MAX_AYAHS;
exports.MAX_AUDIO_BYTES = MAX_AUDIO_BYTES;
exports.MEASURES = MEASURES;
