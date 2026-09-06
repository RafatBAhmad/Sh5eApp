const User = require('../models/User');
const logger = require('../utils/logger');

/**
 * حارسُ «شيخي AI»: لا يمرّ إلا مشتركٌ أو صاحبُ رصيد.
 *
 * ويُقرأ المستخدمُ من القاعدة ولا يُكتفى بـ`req.user`: الرمز يعيش
 * ربع ساعة، والرصيد يُنقَص في الأثناء — فمن أنفق رصيدَه في جلسةٍ ظلّ
 * رمزُه يقول إنه موسر. والذكاءُ يُكلِّف مالاً حقيقياً في كل ثانية، فلا
 * يُبنى إذنُه على نسخةٍ قديمة.
 *
 * ويُردّ **٤٠٢** لا ٤٠٣: «الدفع مطلوب» غير «ممنوع» — الأولى تفتح شاشة
 * الاشتراك، والثانية تقول لصاحبها إنه ليس أهلاً. ومعها `code` يقرؤه
 * التطبيق فيعرف أيّ رسالةٍ يعرض.
 */
const requireAiAccess = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id)
      .select('ai isActive');
    if (!user || user.isActive === false) {
      return res.status(403).json({
        success: false,
        code: 'inactive',
        message: 'الحساب غير مُفعَّل'
      });
    }

    const access = user.aiAccess();
    if (!access.allowed) {
      return res.status(402).json({
        success: false,
        code: access.reason,
        message: access.reason === 'expired'
          ? 'انتهت مدّة اشتراكك في شيخي AI — جدّده لتُكمل'
          : 'شيخي AI ميزةٌ مدفوعة — اشترك أو اشحن رصيدك لتبدأ',
        data: {
          subscribed: access.subscribed,
          creditSeconds: access.creditSeconds,
          expiresAt: access.expiresAt
        }
      });
    }

    // يُمرَّر للمسار ما حُسب هنا فلا يُحسب مرّتين
    req.aiAccess = access;
    req.aiUser = user;
    next();
  } catch (error) {
    logger.error('Error in requireAiAccess:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر التحقّق من الاشتراك' });
  }
};

module.exports = requireAiAccess;
