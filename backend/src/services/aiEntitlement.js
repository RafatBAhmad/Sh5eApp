const mongoose = require('mongoose');
const AiUsage = require('../models/AiUsage');
const User = require('../models/User');
const logger = require('../utils/logger');

/**
 * إذنُ «شيخي AI» وخصمُه — في موضعٍ واحد.
 *
 * ولمَ موضعٌ واحد؟ لأن للذكاء بابين: بابُ HTTP خلف `requireAiAccess`،
 * وبابُ القناة الحيّة في `geminiBridge`. وكلاهما يسأل السؤالَ نفسه
 * ويخصم الخصمَ نفسه. فلو كُتب مرّتين لَتغيّرت قاعدةُ الإذن يوماً في
 * أحدهما ونُسي الآخر — فيُمنَع من HTTP من يمرّ من القناة، ولا يظهر
 * ذلك إلا لمن وقع فيه.
 */

/**
 * الملفُّ النشط: الرمزُ يمثّل مالكَ الحساب، والعملُ قد يجري باسم ملفٍّ
 * فرعيّ من ملفّاته.
 *
 * **ورصيدُ الذكاء يخصّ الوثيقة لا الحساب**: لكلّ ملفٍّ فرعيٍّ رصيدُه.
 * فلو أُخذ المالكُ دائماً لَجرى في الصوت غيرُ ما يجري في النصّ: ابنٌ
 * له رصيدٌ يُمنَع، ورصيدُ أبيه يَنقُص في جلسةٍ ليست له.
 *
 * وهذا يوافق ما يفعله `protect` في مسار HTTP بترويسة `X-Active-Profile`
 * — وهما موضعان يجب أن يتّفقا، فإن تغيّر أحدهما فليُنظَر في الآخر.
 *
 * @returns {Promise<string>} معرّفُ من يُحاسَب فعلاً
 */
async function resolveActiveProfile(ownerId, activeProfileId) {
  const owner = String(ownerId);
  // ولا يُقرأ المالكُ هنا في هذه الحال: `checkEntitlement` تقرؤه وتفحص
  // حالَه بعد قليل، فتكفي
  if (!activeProfileId || String(activeProfileId) === owner) return owner;
  // معرّفٌ فاسدٌ يرمي `CastError` لو مُرّر كما هو
  if (!mongoose.isValidObjectId(activeProfileId)) return owner;

  const [account, profile] = await Promise.all([
    User.findById(owner).select('isActive'),
    User.findById(activeProfileId).select('accountOwner isActive')
  ]);

  /**
   * حالُ **مالك الحساب** تُفحَص قبل ملفّه — كما يفعل `protect`.
   *
   * فمن جُمّد حسابُه لا يستعمله بملفٍّ فرعيٍّ بقي نشطاً. واليوم يُجمَّد
   * الأبناءُ مع الأب في `adminController`، فلا تقع هذه الحال — ولكنّ
   * الاتّكالَ على ذلك اتّكالٌ على أن كلّ طريقٍ يُكتب غداً لتجميد حسابٍ
   * سيتذكّر الأبناء. و`protect` لا تتّكل، فلا نتّكل.
   *
   * ويُعاد المالكُ لا يُرفَع خطأ: `checkEntitlement` تقرؤه فتردّه
   * بـ`inactive` — وهو الجوابُ الصحيح، ومن موضعٍ واحد.
   */
  // و«نشط» هو الصادقُ وحده — كما في `protect` سواءً بسواء. وكان
  // `!== false` فيَعُدّ الغائبَ نشطاً، والمعنيان يفترقان لو تغيّر
  // الافتراضيُّ في المخطَّط يوماً
  if (!account || !account.isActive) return owner;

  const belongs = profile && profile.isActive
    && profile.accountOwner && String(profile.accountOwner) === owner;

  // ومن ادّعى ملفّاً ليس له عاد إلى نفسه — لا يُردّ ولا يُعطى
  return belongs ? String(profile._id) : owner;
}

/**
 * هل يُؤذَن لهذا العضو؟ — يُقرأ من القاعدة لا من الرمز.
 *
 * الرمزُ يعيش ربع ساعة والرصيد يُنقَص في الأثناء، فمن أنفق رصيدَه في
 * جلسةٍ ظلّ رمزُه يقول إنه موسر.
 *
 * @returns {Promise<{ok:boolean, code?:string, user?:object, access?:object}>}
 */
async function checkEntitlement(userId, { graceMs = 0 } = {}) {
  const user = await User.findById(userId).select('ai isActive');
  if (!user || !user.isActive) {
    return { ok: false, code: 'inactive' };
  }
  const access = user.aiAccess();
  if (access.allowed) return { ok: true, user, access };

  /**
   * مهلةُ ما بعد الجلسة.
   *
   * **ومن أنفق آخرَ رصيده في تسميعٍ يجب أن يرى نتيجته.** فالتسميع
   * جلسةٌ صوتية تُحوّل تلاوته نصّاً — وهي المدفوعة — ثم مقابلةٌ محلّية
   * لا تُنفق على أحد. فلو نزل رصيدُه إلى الصفر بالتسوية الأخيرة (وذاك
   * ما يقع لمن استعمل رصيدَه كلَّه، وهو الاستعمالُ الطبيعيّ لا الشاذّ)
   * لَرُدّ عن المقابلة بعد لحظةٍ من دفعه ثمنَها — فيرى شاشةَ الاشتراك
   * مكانَ نتيجته.
   *
   * ولا تُمنَح هذه المهلةُ إلا لمن يطلبها من المسارات: القناةُ الحيّة
   * لا تأخذها، فليس فيها شيءٌ «دُفع ثمنُه سلفاً» — كلُّ ثانيةٍ فيها
   * تُنفق من جديد.
   */
  const lastUsedAt = user.ai?.lastUsedAt;
  if (graceMs > 0 && lastUsedAt
      && Date.now() - new Date(lastUsedAt).getTime() <= graceMs) {
    return { ok: true, user, access, grace: true };
  }

  return { ok: false, code: access.reason, access };
}

/**
 * خصمُ ثوانٍ من الرصيد — كتابةٌ واحدة ذرّية.
 *
 * والذرّيّةُ ليست ترفاً: جلستان متزامنتان تقرآن الرصيد نفسه فتخصم كلٌّ
 * منهما منه، فيُنفَق ضعفُ ما عنده. و`$max` مع `$subtract` في خطّ
 * تجميعٍ يُنزل الرصيد ولا يُنزله تحت الصفر في الكتابة نفسِها — فلا
 * قراءةٌ قبلها ولا استدراكٌ بعدها.
 *
 * ولا يُخصَم من المشترك: اشتراكُه مدّةٌ لا عدد. ويُسجَّل ما استعمل في
 * الحالين ليُرى.
 *
 * @returns {Promise<{allowed:boolean, creditSeconds:number, ...}>} الحالُ بعد الخصم
 */
async function chargeSeconds(userId, seconds, subscribed, kind = 'talk') {
  const spent = Math.max(0, Math.floor(Number(seconds) || 0));
  const now = new Date();

  const set = {
    'ai.usedSeconds': {
      $add: [{ $ifNull: ['$ai.usedSeconds', 0] }, spent]
    },
    'ai.lastUsedAt': now
  };
  if (!subscribed) {
    set['ai.creditSeconds'] = {
      $max: [0, { $subtract: [{ $ifNull: ['$ai.creditSeconds', 0] }, spent] }]
    };
  }

  const updated = await User.findByIdAndUpdate(
    userId,
    [{ $set: set }],
    { new: true }
  ).select('ai');

  // حسابٌ حُذف صاحبُه في أثناء جلسته: لا إذنَ لمن لا وجودَ له
  if (!updated) return { allowed: false, reason: 'inactive', creditSeconds: 0 };

  /**
   * وسجلُّ المحاسبة يُكتَب ولا يُنتظَر ولا يُقطَع به إذن.
   *
   * فهو لصاحب التطبيق ليرى فاتورتَه، لا للطالب. ومن جعل فشلَ كتابته
   * يقطع جلسةً قد قطع على الطالب تلاوتَه لأنّ دفتراً لم يُكتَب.
   */
  if (spent > 0) {
    AiUsage.record(userId, kind === 'recite' ? 'recite' : 'talk', {
      seconds: spent,
      calls: 0
    }).catch((error) => logger.error('AI usage record failed', {
      error: error.message
    }));
  }

  return updated.aiAccess();
}

module.exports = { checkEntitlement, chargeSeconds, resolveActiveProfile };
