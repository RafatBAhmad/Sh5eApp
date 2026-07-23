/**
 * مطوّرو/مديرو منصة التطبيق — يُحدَّدون بأرقام هواتفهم في متغير البيئة:
 *   PLATFORM_ADMIN_PHONES=+970599000000,+970598000000
 *
 * صلاحياتهم فوق كل الدور: لوحة تحكم المطوّر، إنشاء حسابات بدون كود،
 * إشعارات عامة، وإدارة اشتراكات الدور.
 */
const platformAdminPhones = () =>
  (process.env.PLATFORM_ADMIN_PHONES || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

exports.isPlatformAdmin = (user) => {
  if (!user || !user.phoneNumber) return false;
  return platformAdminPhones().includes(user.phoneNumber);
};

exports.platformAdminPhones = platformAdminPhones;

// معرّفات حسابات مديري المنصة (لإرسال إشعارات الطلبات إليهم)
exports.findPlatformAdminIds = async () => {
  const phones = platformAdminPhones();
  if (phones.length === 0) return [];
  const User = require('../models/User');
  const admins = await User.find({ phoneNumber: { $in: phones } }).select('_id');
  return admins.map((a) => a._id);
};
