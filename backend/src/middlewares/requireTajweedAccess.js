const logger = require('../utils/logger');
const requireAiAccess = require('./requireAiAccess');
const { isFreeRegion } = require('../services/incomeTier');

/**
 * حارسُ تصحيح التجويد — **أوسعُ من حارس الاشتراك، ورخصةٌ ألزمت بذلك.**
 *
 * رخصةُ «معلّم القرآن» (QML 1.0 §2.3(b)) تُلزم من أخذ أجراً على الوصول
 * أن يفتح سبيلاً مجّانياً واضحاً لما يقدّمه النموذج:
 *
 *   - **تلقائياً** لسكّان الاقتصادات التي يصنّفها البنك الدولي منخفضةَ
 *     الدخل أو متوسطةَ الدخل الدنيا — بلا طلبٍ منهم ولا تحقّقٍ من
 *     حالهم.
 *   - **وبإقرارٍ ذاتيّ** لمن لا يستطيع في أيّ بلدٍ كان، بلا تحقّقٍ ولا
 *     مراجعةِ دعم.
 *
 * فمن مرّ بأحد هذين فلا يُسأل عن رصيد. وما سواهما يمرّ بالحارس
 * المعتاد.
 *
 * **والبلدُ يُؤخَذ من الجهاز لا من العنوان**: الرخصةُ تُجيز «الطرقَ
 * المعقولة تجارياً» ومنها لغةُ الجهاز ومنطقةُ المتجر، والعميلُ يرسلها.
 * ومن لم يُرسلها أو جاءت بما لا يُفهَم أُعطي المجّان: منعُ مستحقٍّ
 * مخالفةٌ للرخصة، وإعطاءُ غيرِ مستحقٍّ كرمٌ لا مخالفة.
 */
module.exports = async function requireTajweedAccess(req, res, next) {
  try {
    if (req.user?.ai?.cannotAfford === true) {
      req.tajweedFree = 'declared';
      return next();
    }

    const region = req.body?.regionCode || req.query?.regionCode
      || req.get('X-Region-Code');
    if (await isFreeRegion(region)) {
      req.tajweedFree = 'region';
      return next();
    }
  } catch (error) {
    // وعطبُ التصنيف لا يُغلق الباب: يُسجَّل ويُعطى المجّان
    logger.error('Tajweed free-access check failed', { error: error.message });
    req.tajweedFree = 'unknown';
    return next();
  }

  return requireAiAccess(req, res, next);
};
