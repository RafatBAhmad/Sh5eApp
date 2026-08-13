const Institute = require('../models/Institute');
const PlatformSettings = require('../models/PlatformSettings');
const User = require('../models/User');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const { purgeInstitute, deleteAccount } = require('../services/accountDeletion');

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** معرّفات مدير الدار ومشرفيها */
const managerIds = async (instituteId) => {
  const managers = await User.find(
    User.memberQuery(instituteId, ['super_admin', 'admin'])
  ).select('_id').lean();
  return managers.map((m) => m._id);
};

/**
 * ١) تنبيه قرب انتهاء الاشتراك (قبل N أيام، مرة واحدة لكل اشتراك).
 */
async function notifyExpiringSoon(settings) {
  const now = new Date();
  const horizon = new Date(now.getTime() + settings.expiryNoticeDays * DAY_MS);

  const soon = await Institute.find({
    'subscription.status': 'active',
    'subscription.expiresAt': { $gt: now, $lte: horizon },
    // لم يُرسل تنبيه لهذا الاشتراك بعد (يُصفَّر عند كل تفعيل)
    'subscription.expiryNoticeSentAt': null,
    approvalStatus: 'approved'
  }).select('name subscription');

  for (const inst of soon) {
    const days = Math.max(0, Math.ceil((inst.subscription.expiresAt - now) / DAY_MS));
    const ids = await managerIds(inst._id);
    for (const uid of ids) {
      notify({
        recipient: uid,
        type: 'general',
        title: 'اشتراك الدار ينتهي قريباً',
        message: `اشتراك دار «${inst.name}» ينتهي بعد ${days} ` +
          `${days === 1 ? 'يوم' : 'أيام'}. يُرجى التجديد لتجنّب توقّف الخدمة.`,
        data: { instituteId: inst._id.toString(), screen: 'subscription' }
      }).catch(() => {});
    }
    inst.subscription.expiryNoticeSentAt = now;
    await inst.save();
    logger.info(`Subscription expiry notice sent for institute ${inst._id} (${days}d)`);
  }
  return soon.length;
}

/**
 * ٢) الاشتراكات المنتهية: تُنقل إلى مهلة السماح (grace) وتُعلَم مدرائها.
 */
async function startGracePeriods(settings) {
  const now = new Date();
  const expired = await Institute.find({
    'subscription.status': 'active',
    'subscription.expiresAt': { $ne: null, $lte: now },
    'subscription.graceUntil': null,
    approvalStatus: 'approved'
  }).select('name subscription');

  for (const inst of expired) {
    const graceUntil = new Date(now.getTime() + settings.graceHours * HOUR_MS);
    inst.subscription.status = 'grace';
    inst.subscription.graceUntil = graceUntil;
    await inst.save();

    const hours = settings.graceHours;
    const ids = await managerIds(inst._id);
    for (const uid of ids) {
      notify({
        recipient: uid,
        type: 'general',
        title: 'انتهى اشتراك الدار',
        message: `انتهى اشتراك دار «${inst.name}». لديك مهلة ${hours} ساعة ` +
          'للتجديد قبل تجميد الدار.',
        data: { instituteId: inst._id.toString(), screen: 'subscription' }
      }).catch(() => {});
    }
    logger.warn(`Institute ${inst._id} entered grace period until ${graceUntil.toISOString()}`);
  }
  return expired.length;
}

/**
 * ٣) انتهت المهلة بلا تجديد → تجميد تلقائي.
 */
async function suspendAfterGrace() {
  const now = new Date();
  const lapsed = await Institute.find({
    'subscription.status': 'grace',
    'subscription.graceUntil': { $ne: null, $lte: now }
  }).select('name subscription');

  for (const inst of lapsed) {
    inst.subscription.status = 'suspended';
    inst.subscription.suspendReason = 'expired';
    await inst.save();

    const ids = await managerIds(inst._id);
    for (const uid of ids) {
      notify({
        recipient: uid,
        type: 'general',
        title: 'تم تجميد الدار',
        message: `تم تجميد دار «${inst.name}» لعدم التجديد. ` +
          'تواصل مع إدارة التطبيق لإعادة التفعيل.',
        data: { instituteId: inst._id.toString(), screen: 'subscription' }
      }).catch(() => {});
    }
    logger.warn(`Institute ${inst._id} suspended after grace period`);
  }
  return lapsed.length;
}

/**
 * ٤) الدور المجدولة للحذف وانقضت مهلتها → حذف نهائي لها ولبياناتها.
 * نحذف السجلات المرتبطة أولاً ثم ننزع عضويات المستخدمين ثم الدار نفسها.
 */
async function purgeScheduledDeletions() {
  const now = new Date();
  const due = await Institute.find({
    'deletion.scheduledFor': { $ne: null, $lte: now }
  }).select('name');

  for (const inst of due) {
    const id = inst._id;
    try {
      // نفس منطق الحذف المستخدم عند حذف المستخدم لحسابه (مصدر واحد للحقيقة)
      await purgeInstitute(id);
      logger.warn(`Institute ${id} («${inst.name}») purged after deletion grace period`);
    } catch (error) {
      logger.error(`Failed to purge institute ${id}:`, { error: error.message });
    }
  }
  return due.length;
}

/**
 * ٥) الحسابات المجدولة للحذف وانقضت مهلتها → حذف نهائي لها ولبياناتها.
 * (يُجدولها مطوّر المنصة من لوحة التحكم، والمهلة قابلة للإلغاء خلالها)
 */
async function purgeScheduledAccounts() {
  const now = new Date();
  const due = await User.find({
    'deletion.scheduledFor': { $ne: null, $lte: now }
  }).select('_id name').lean();

  let purged = 0;
  for (const user of due) {
    try {
      await deleteAccount(user._id);
      purged += 1;
    } catch (error) {
      logger.error(`Failed to purge account ${user._id}:`, {
        error: error.message
      });
    }
  }
  return purged;
}

/** تشغيل دورة كاملة — تُستدعى من المؤقّت أو يدوياً في الاختبارات */
async function runSubscriptionCycle() {
  try {
    const settings = await PlatformSettings.get();
    const [notified, graced, suspended, purged, accounts] = [
      await notifyExpiringSoon(settings),
      await startGracePeriods(settings),
      await suspendAfterGrace(),
      await purgeScheduledDeletions(),
      await purgeScheduledAccounts()
    ];
    if (notified || graced || suspended || purged || accounts) {
      logger.info('Subscription cycle done',
        { notified, graced, suspended, purged, accounts });
    }
  } catch (error) {
    logger.error('Subscription cycle failed:', { error: error.message });
  }
}

/**
 * بدء المؤقّت الدوري (كل ساعة افتراضياً).
 * نستخدم setInterval بلا حزم إضافية؛ ودقّة الساعة كافية لمهل بالأيام/الساعات.
 * unref حتى لا يمنع المؤقّت إنهاء العملية (مهم للاختبارات).
 */
function startSubscriptionJob({ intervalMs = HOUR_MS, runNow = true } = {}) {
  if (process.env.NODE_ENV === 'test') return null;
  if (runNow) {
    // تأخير بسيط ليكتمل اتصال قاعدة البيانات أولاً
    setTimeout(() => runSubscriptionCycle(), 10 * 1000).unref?.();
  }
  const timer = setInterval(runSubscriptionCycle, intervalMs);
  timer.unref?.();
  logger.info(`Subscription job started (every ${Math.round(intervalMs / 60000)} min)`);
  return timer;
}

module.exports = {
  startSubscriptionJob,
  runSubscriptionCycle,
  // للاختبارات
  notifyExpiringSoon,
  startGracePeriods,
  suspendAfterGrace,
  purgeScheduledDeletions,
  purgeScheduledAccounts
};
