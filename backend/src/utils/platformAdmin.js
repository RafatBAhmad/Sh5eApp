/**
 * مطوّرو/مديرو منصة التطبيق — يُحدَّدون بأرقام هواتفهم في متغير البيئة:
 *   PLATFORM_ADMIN_PHONES=+970599000000,+970598000000
 *
 * صلاحياتهم فوق كل الدور: لوحة تحكم المطوّر، إنشاء حسابات بدون كود،
 * إشعارات عامة، وإدارة اشتراكات الدور.
 */
exports.isPlatformAdmin = (user) => {
  if (!user || !user.phoneNumber) return false;
  const phones = (process.env.PLATFORM_ADMIN_PHONES || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return phones.includes(user.phoneNumber);
};
