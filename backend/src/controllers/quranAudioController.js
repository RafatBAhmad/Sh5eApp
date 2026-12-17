const { RECITERS, DEFAULT_RECITER, AUDIO_SOURCE } = require('../data/reciters');
const { TOTAL_AYAHS } = require('../utils/ayahs');

/**
 * القرّاءُ وروابطُ تلاواتهم.
 *
 * ولمَ يُسأل الخادمُ عنها ولا تُكتب في التطبيق؟ لأنّ الصوت يُبثّ من
 * شبكةٍ عامّة خارج يدنا: قارئٌ يُسحَب أو مُضيفٌ يتبدّل، فيُصلَح هنا
 * ويسري على الناس كافّةً في ساعته — ولا يُنتظَر إصدارٌ في متجر.
 *
 * ومفتوحٌ بلا توثيق: الصوتُ مجّانيٌّ للناس كافّة كالأذكار، ولأنّ
 * الجواب لا يحمل خصوصية أحد.
 */
// @desc    القرّاء المتاحون وقوالب روابط تلاواتهم
// @route   GET /api/public/quran/reciters
// @access  Public
exports.getReciters = async (req, res) => {
  res.json({
    success: true,
    data: {
      // بها يعرف التطبيقُ أنّ ترقيمَ الروابط هو ترقيمُ أصله المرفق،
      // فلا يبثّ طلباً لآيةٍ ليست في المصحف
      totalAyahs: TOTAL_AYAHS,
      source: AUDIO_SOURCE,
      defaultReciter: DEFAULT_RECITER,
      reciters: RECITERS
    }
  });
};
