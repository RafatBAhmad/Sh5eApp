/**
 * ما استهلكه «شيخي AI» — **لصاحب التطبيق لا للطالب.**
 *
 * فالطالبُ يرى رصيدَه في `GET /api/ai/status`، وهذا يرى الفاتورة: كم
 * دقيقةً أنفقها الناسُ كلُّهم هذا الشهر، وكم تُقدَّر بالدولار، ومن
 * أكثرُهم استهلاكاً. ومن لم يرَ هذا لم يعرف أرابحٌ هو في بيعه أم خاسر
 * إلا حين تصله الفاتورة.
 */

const AiUsage = require('../models/AiUsage');
const PlatformSettings = require('../models/PlatformSettings');
const logger = require('../utils/logger');
const muaalem = require('../services/muaalemService');

/** ما يُعرَض من الشهور — سنةٌ كاملة تكفي للمقارنة */
const MAX_MONTHS = 12;

/** كم من الأعضاء يُعرَض في صدر القائمة */
const TOP_USERS = 10;

const KINDS = ['recite', 'talk', 'tajweed'];

/** دولاراتٌ من ثوانٍ، بسعرِ دقيقةٍ مضبوطٍ في الإعدادات */
const cost = (seconds, perMinute) =>
  Math.round(((seconds / 60) * (Number(perMinute) || 0)) * 10000) / 10000;

// @desc    استهلاكُ شيخي AI بالشهور وبالأعضاء
// @route   GET /api/ai/usage
// @access  Private (مطوّر المنصة)
exports.getUsage = async (req, res) => {
  try {
    const settings = await PlatformSettings.get();
    const rates = settings.aiCostPerMinute || {};

    const months = await AiUsage.aggregate([
      {
        $group: {
          _id: '$month',
          reciteSeconds: { $sum: '$recite.seconds' },
          talkSeconds: { $sum: '$talk.seconds' },
          tajweedSeconds: { $sum: '$tajweed.seconds' },
          tajweedCalls: { $sum: '$tajweed.calls' },
          users: { $sum: 1 }
        }
      },
      { $sort: { _id: -1 } },
      { $limit: MAX_MONTHS }
    ]);

    const thisMonth = AiUsage.monthKey();

    const shaped = months.map((m) => {
      const parts = {
        recite: cost(m.reciteSeconds, rates.recite),
        talk: cost(m.talkSeconds, rates.talk),
        tajweed: cost(m.tajweedSeconds, rates.tajweed)
      };
      return {
        month: m._id,
        current: m._id === thisMonth,
        users: m.users,
        minutes: {
          recite: Math.round(m.reciteSeconds / 60),
          talk: Math.round(m.talkSeconds / 60),
          tajweed: Math.round(m.tajweedSeconds / 60)
        },
        tajweedCalls: m.tajweedCalls,
        cost: {
          ...parts,
          // والمجموعُ يُحسَب هنا لا في التطبيق: حسابُ المال في موضعٍ
          // واحدٍ لا في اثنين يختلفان يوماً
          total: Math.round((parts.recite + parts.talk + parts.tajweed) * 10000)
            / 10000
        }
      };
    });

    /**
     * وصدرُ القائمة من الشهر الجاري لا من العمر كلِّه: من أسرف في
     * رمضان الماضي لا يُطارَد اليوم، والمقصودُ من يُنفق الآن.
     */
    const top = await AiUsage.aggregate([
      { $match: { month: thisMonth } },
      {
        $addFields: {
          totalSeconds: {
            $add: [
              { $ifNull: ['$recite.seconds', 0] },
              { $ifNull: ['$talk.seconds', 0] },
              { $ifNull: ['$tajweed.seconds', 0] }
            ]
          }
        }
      },
      { $sort: { totalSeconds: -1 } },
      { $limit: TOP_USERS },
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'person'
        }
      },
      {
        $project: {
          _id: 0,
          user: 1,
          name: { $ifNull: [{ $first: '$person.name' }, 'عضوٌ محذوف'] },
          totalSeconds: 1,
          recite: '$recite.seconds',
          talk: '$talk.seconds',
          tajweed: '$tajweed.seconds'
        }
      }
    ]);

    res.status(200).json({
      success: true,
      data: {
        month: thisMonth,
        costPerMinute: {
          recite: rates.recite,
          talk: rates.talk,
          tajweed: rates.tajweed
        },
        months: shaped,
        top: top.map((t) => ({
          user: String(t.user),
          name: t.name,
          minutes: Math.round((t.totalSeconds || 0) / 60),
          cost: Math.round((
            cost(t.recite || 0, rates.recite)
            + cost(t.talk || 0, rates.talk)
            + cost(t.tajweed || 0, rates.tajweed)
          ) * 10000) / 10000
        }))
      }
    });
  } catch (error) {
    logger.error('Error in getUsage:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب الاستهلاك' });
  }
};

exports.KINDS = KINDS;
exports.MAX_MONTHS = MAX_MONTHS;

/**
 * أحيّةٌ خدمةُ تصحيح التجويد؟
 *
 * **وهذا الفحصُ وُلد من عطلٍ حقيقيّ**: ضُبطت المتغيّراتُ كلُّها
 * صواباً وبقيت الميزةُ تقول «تعذّر الوصول»، ولم يكن لصاحب المنصّة
 * سبيلٌ إلى السبب إلّا أن يسمّع ثم يقرأ سجلَّ الخادم. فصار يُفحَص
 * الوصلُ من اللوحة في ثانية.
 *
 * ولا يُنادى هنا مسارُ التصحيح: هو يحتاج صوتاً ويحجز النموذج. بل
 * تُنادى صفحةُ التوثيق وحدَها، فإن ردّت فالوصلُ قائم.
 */
exports.checkTajweedService = async (req, res) => {
  if (!muaalem.configured()) {
    return res.json({
      success: true,
      data: {
        configured: false,
        ok: false,
        message: 'MUAALEM_URL غير مضبوط — التجويد يرجع إلى قياس المدود'
      }
    });
  }

  const started = Date.now();
  try {
    const reply = await muaalem.ping();
    return res.json({
      success: true,
      data: {
        configured: true,
        ok: reply.ok,
        status: reply.status,
        ms: Date.now() - started,
        message: reply.ok
          ? 'الخدمةُ تردّ'
          : `الخدمةُ ردّت بحالة ${reply.status}`
      }
    });
  } catch (error) {
    const code = muaalem.codeOf(error);
    /*
     * **ويُسأل نظامُ الأسماء حين لا يُعرَف الاسم.**
     *
     * «العنوانُ لا يُعرَف» وحدَها تُجلس صاحبَ الخادم أمام احتمالاتٍ لا
     * يفرّق بينها: أخطأ في الاسم؟ أم الشبكةُ الداخليةُ مغلقة؟ أم
     * **الخدمةُ ساقطةٌ فلا سجلَّ لها أصلاً** — وهذا أكثرُها وقوعاً،
     * إذ لا يُسجَّل في Railway اسمُ خدمةٍ ليس لها نشرٌ يعمل.
     */
    let dns = null;
    if (code === 'ENOTFOUND') {
      try {
        dns = await muaalem.diagnose();
      } catch (_) {
        dns = null;
      }
    }

    const tail = dns && dns.error
      ? ` — ${dns.error}. وأكثرُ ما يكون ذلك من خدمةٍ لا تعمل الآن: `
        + `راجِعْ نشرَ الخدمة، لا العنوانَ وحدَه`
      : '';

    return res.json({
      success: true,
      data: {
        configured: true,
        ok: false,
        ms: Date.now() - started,
        code,
        dns,
        message: `${muaalem.reasonOf(error)}${tail}`
      }
    });
  }
};
