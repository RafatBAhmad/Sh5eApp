const mongoose = require('mongoose');
const User = require('../models/User');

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
  if (!activeProfileId || String(activeProfileId) === owner) return owner;
  // معرّفٌ فاسدٌ يرمي `CastError` لو مُرّر كما هو
  if (!mongoose.isValidObjectId(activeProfileId)) return owner;

  const profile = await User.findById(activeProfileId)
    .select('accountOwner isActive');
  const belongs = profile && profile.isActive !== false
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
async function checkEntitlement(userId) {
  const user = await User.findById(userId).select('ai isActive');
  if (!user || user.isActive === false) {
    return { ok: false, code: 'inactive' };
  }
  const access = user.aiAccess();
  if (!access.allowed) return { ok: false, code: access.reason, access };
  return { ok: true, user, access };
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
async function chargeSeconds(userId, seconds, subscribed) {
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
  return updated.aiAccess();
}

module.exports = { checkEntitlement, chargeSeconds, resolveActiveProfile };
