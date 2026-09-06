const mongoose = require('mongoose');
const User = require('../models/User');
const PlatformSettings = require('../models/PlatformSettings');
const logger = require('../utils/logger');
const {
  matchRecitation,
  RecitationTooLong,
  MAX_WORDS
} = require('../utils/recitationMatch');

/**
 * اشتراك «شيخي AI» ورصيدُه.
 *
 * والرصيدُ يُنقَص هنا لا في العميل: الثواني مالٌ، ومن حسبها في الهاتف
 * حسبها من شاء كيف شاء.
 */

/** أقصى ما تُنقَص جلسةٌ واحدة — حارسٌ من طلبٍ يفرّغ رصيداً بخطأ */
const MAX_SESSION_SECONDS = 3 * 60 * 60;

// @desc    حالُ اشتراكي ورصيدي — تقرؤها شاشة الاشتراك
// @route   GET /api/ai/status
// @access  Private (كل عضو — يخصّ نفسه)
exports.getStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('ai');
    if (!user) {
      return res.status(404).json({ success: false, message: 'الحساب غير موجود' });
    }

    const access = user.aiAccess();
    // رقمُ التواصل للدفع — هو نفسه الذي تُشترى به باقاتُ الدار
    const settings = await PlatformSettings.get();

    res.status(200).json({
      success: true,
      data: {
        ...access,
        creditMinutes: Math.floor(access.creditSeconds / 60),
        lastUsedAt: user.ai?.lastUsedAt || null,
        contactWhatsapp: settings.contactWhatsapp || ''
      }
    });
  } catch (error) {
    logger.error('Error in getStatus:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب حالة الاشتراك' });
  }
};

// @desc    خصمُ ما استُهلك من رصيد جلسة
// @route   POST /api/ai/consume
// @access  Private + requireAiAccess
//
// ولا يُخصَم من المشترك: اشتراكُه مدّةٌ لا عدد. وإنما يُسجَّل ما استعمل
// ليراه في شاشته وليُحاسَب عليه إن لزم.
//
// **والمدّة هنا يقولها العميل**، وهذا مقبولٌ اليوم ولا يبقى مقبولاً:
// من عدّل التطبيق أنقص ما يُبلّغ به فمدّ رصيدَه. والعلاج ليس تشديداً
// هنا بل نقلُ العدّ إلى حيث تُقاس المدّةُ حقاً — جسرُ الصوت في الخادم
// حين يُبنى: هو الذي يفتح القناة ويغلقها، فيعرف طولها بلا سؤال. فإذا
// جاء ذلك اليوم، أُغلق هذا المسار في وجه العميل ولم يبقَ إلا للجسر.
exports.consume = async (req, res) => {
  try {
    const seconds = Math.trunc(Number(req.body.seconds));
    if (!Number.isFinite(seconds) || seconds <= 0 ||
        seconds > MAX_SESSION_SECONDS) {
      return res.status(400).json({
        success: false,
        message: 'مدّة الجلسة غير صحيحة'
      });
    }

    const subscribed = req.aiAccess?.subscribed === true;

    /**
     * الخصمُ في استعلامٍ واحد ذرّي (`$inc` مع شرطٍ على الرصيد) لا
     * بقراءةٍ ثم كتابة: جلستان متزامنتان تقرآن الرصيد نفسه فتخصم كلٌّ
     * منهما منه، فيُنفَق ضعفُ ما عنده. والشرطُ يجعل الثانيةَ تفشل.
     */
    const filter = { _id: req.user._id };
    const update = {
      $inc: { 'ai.usedSeconds': seconds },
      $set: { 'ai.lastUsedAt': new Date() }
    };
    if (!subscribed) {
      filter['ai.creditSeconds'] = { $gte: seconds };
      update.$inc['ai.creditSeconds'] = -seconds;
    }

    const updated = await User.findOneAndUpdate(filter, update, { new: true })
      .select('ai');

    if (!updated) {
      // لم يعد الرصيد يكفي بين الحارس وهذه اللحظة
      return res.status(402).json({
        success: false,
        code: 'insufficient',
        message: 'لم يعد الرصيد يكفي — اشحن لتُكمل'
      });
    }

    res.status(200).json({ success: true, data: updated.aiAccess() });
  } catch (error) {
    logger.error('Error in consume:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تسجيل الاستهلاك' });
  }
};

// @desc    مقابلةُ تلاوةٍ بنصّها — كلمةً بكلمة
// @route   POST /api/ai/check-recitation
// @access  Private + requireAiAccess
//
// **ولا نموذجَ لغوياً في هذا الطريق.** التعرّفُ على الصوت يُحوّل التلاوة
// نصّاً، ثم تُقابَل هنا بحسابٍ قاطع: يُعطي الجوابَ نفسه في كل مرّة ولا
// يُهلوس. والنموذجُ يُصحّح آيةً بما ليس منها أو يتساهل مع خطأ — والمصحفُ
// لا يُصحَّح بالظنّ.
//
// **ولا يُخصَم على هذا المسار شيء، وذلك مقصود.** المدفوعُ هو الصوت:
// جلسةُ الجسر التي حوّلت التلاوةَ نصّاً، وقد حوسبت هناك بالثانية. وهذه
// مقابلةٌ محلّية لا تُنفق على أحد، فلو خُصم عليها لَدفع الطالبُ ثمنَ
// الدقيقة مرّتين. والحارسُ باقٍ مع ذلك: يدخلها من دخل البوّابة لا كلُّ أحد.
exports.checkRecitation = async (req, res) => {
  try {
    const expected = String(req.body.expected || '');
    const actual = String(req.body.actual || '');
    if (expected.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: 'حدّد النصّ المطلوب تلاوتُه'
      });
    }

    const result = matchRecitation(expected, actual);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    // نصٌّ أطولُ ممّا يُقابَل: خطأُ الطالب لا خطأُ الخادم
    if (error instanceof RecitationTooLong) {
      return res.status(400).json({
        success: false,
        code: 'too_long',
        message: `سمّعْ مقطعاً أقصر — حدُّ المقابلة ${MAX_WORDS} كلمة`
      });
    }
    logger.error('Error in checkRecitation:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّرت مقابلة التلاوة' });
  }
};

// @desc    منحُ رصيد أو اشتراك لعضو — من لوحة المطوّر
// @route   POST /api/ai/grant
// @access  Private (مطوّر المنصة)
//
// وهذا هو البابُ الوحيد الذي يدخل منه الرصيد: بلا هذا يبقى كلُّ حسابٍ
// على صفره ولا يُجرَّب الذكاءُ أصلاً — وهي العلّة التي تتكرّر في هذا
// المستودع: ميزةٌ تُبنى ولا يُفتَح لها باب.
exports.grant = async (req, res) => {
  try {
    const { userId, minutes, months } = req.body;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ success: false, message: 'معرف غير صحيح' });
    }

    const user = await User.findById(userId).select('ai name');
    if (!user) {
      return res.status(404).json({ success: false, message: 'العضو غير موجود' });
    }

    const addMinutes = Math.trunc(Number(minutes) || 0);
    const addMonths = Math.trunc(Number(months) || 0);
    if (addMinutes === 0 && addMonths === 0) {
      return res.status(400).json({
        success: false,
        message: 'حدّد دقائق أو أشهراً لمنحها'
      });
    }
    if (addMinutes < -100000 || addMinutes > 100000 ||
        addMonths < -60 || addMonths > 60) {
      return res.status(400).json({ success: false, message: 'القيمة خارج الحدّ' });
    }

    if (!user.ai) user.ai = {};
    if (addMinutes !== 0) {
      // السالب يسحب، ولا ينزل الرصيد تحت الصفر
      const next = (Number(user.ai.creditSeconds) || 0) + addMinutes * 60;
      user.ai.creditSeconds = Math.max(0, next);
    }
    if (addMonths !== 0) {
      // التمديد من اليوم أو من نهاية الاشتراك القائم — أيّهما أبعد،
      // فمن جدّد قبل انقضاء مدّته لا تضيع بقيّتُها
      const now = new Date();
      const current = user.ai.subscription?.expiresAt;
      // نسخةٌ من `now` لا `now` نفسه: `setMonth` تُعدّل الكائن في مكانه،
      // فلو أُسنِد المرجعُ نفسه لتقدّم `now` مع `base` وبقيا متساويين —
      // فيصير «انتهى» من مُنح شهراً للتوّ. ولا يظهر ذلك إلا لمن لا
      // اشتراك له أصلاً، وهو أوّلُ من يُمنَح.
      const base = current && current > now ? new Date(current) : new Date(now);
      base.setMonth(base.getMonth() + addMonths);
      user.ai.subscription = {
        status: base > now ? 'active' : 'none',
        expiresAt: base > now ? base : null
      };
    }

    await user.save();
    const access = user.aiAccess();
    logger.info('AI grant', {
      user: String(user._id), addMinutes, addMonths, by: String(req.user._id)
    });

    res.status(200).json({
      success: true,
      message: `تم المنح لـ${user.name}`,
      data: access
    });
  } catch (error) {
    logger.error('Error in grant:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر المنح' });
  }
};
