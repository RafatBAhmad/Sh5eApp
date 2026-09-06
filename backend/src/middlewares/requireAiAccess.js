const logger = require('../utils/logger');
const { checkEntitlement } = require('../services/aiEntitlement');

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
const build = (graceMs) => async (req, res, next) => {
  try {
    // القاعدةُ نفسُها التي تحرس القناة الحيّة — انظر `aiEntitlement`
    const result = await checkEntitlement(req.user._id, { graceMs });

    if (!result.ok && result.code === 'inactive') {
      return res.status(403).json({
        success: false,
        code: 'inactive',
        message: 'الحساب غير مُفعَّل'
      });
    }

    if (!result.ok) {
      const access = result.access || {};
      return res.status(402).json({
        success: false,
        code: result.code,
        message: result.code === 'expired'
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
    req.aiAccess = result.access;
    req.aiUser = result.user;
    next();
  } catch (error) {
    logger.error('Error in requireAiAccess:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر التحقّق من الاشتراك' });
  }
};

const requireAiAccess = build(0);

/**
 * حارسٌ بمهلةٍ بعد آخر جلسة.
 *
 * ولا يُستعمل إلا حيث يكون المطلوبُ **ثمرةَ** جلسةٍ دُفع ثمنُها لا
 * جلسةً جديدة — ومقابلةُ التلاوة وحدها كذلك اليوم.
 */
requireAiAccess.withGrace = (graceMs) => build(graceMs);

module.exports = requireAiAccess;
