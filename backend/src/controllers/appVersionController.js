const PlatformSettings = require('../models/PlatformSettings');
const logger = require('../utils/logger');

/**
 * «هل عندي نسخةٌ أحدث؟» — يسأله التطبيق عند كل فتح.
 *
 * التطبيق لا يعرف أن نسخةً أحدث نُشرت: المستخدم يبقى على القديمة شهوراً
 * — أو يكون أطفأ التحديث التلقائي في متجره — فيشتكي من عطبٍ أُصلح،
 * ويُسمّع على واجهةٍ تغيّرت.
 *
 * والحكم هنا لا في التطبيق: لو تُرك للتطبيق أن يقارن لما أمكن إصلاح
 * قاعدة المقارنة إلا بنسخةٍ جديدة — وهي نفسها ما نُحاول إيصاله.
 *
 * ومفتوحٌ بلا توثيق عمداً: النافذة تظهر لمن لم يدخل بعد كما تظهر لمن
 * دخل، ولأن الجواب لا يحمل خصوصية أحد.
 */
// @desc    آخر نسخة منشورة، وهل نسخة السائل أقدم منها
// @route   GET /api/app/version?platform=android|ios&build=35
// @access  Public
exports.getAppVersion = async (req, res) => {
  try {
    const platform = String(req.query.platform || '').toLowerCase() === 'ios'
      ? 'ios'
      : 'android';
    const build = Number.parseInt(req.query.build, 10);

    const settings = await PlatformSettings.get();
    const release = settings.appRelease || {};

    const latestBuild = Number(
      platform === 'ios' ? release.iosBuild : release.androidBuild
    ) || 0;
    const storeUrl =
      (platform === 'ios' ? release.iosUrl : release.androidUrl) || '';

    // لا نسخةَ منشورة، أو متجرٌ بلا رابط، أو سائلٌ لا يعرف بناءه:
    // لا نُظهر نافذةً لا يستطيع صاحبها أن يفعل شيئاً حيالها
    const updateAvailable =
      latestBuild > 0 &&
      !!storeUrl &&
      Number.isFinite(build) &&
      build > 0 &&
      build < latestBuild;

    res.status(200).json({
      success: true,
      data: {
        updateAvailable,
        latestBuild,
        versionName: release.versionName || '',
        notes: release.notes || '',
        storeUrl,
        publishedAt: release.publishedAt || null
      }
    });
  } catch (error) {
    logger.error('Error in getAppVersion:', { error: error.message });
    // لا نُفشل فتح التطبيق لأجل سؤالٍ ثانوي
    res.status(200).json({
      success: true,
      data: { updateAvailable: false }
    });
  }
};
