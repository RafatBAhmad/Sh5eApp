// يحسب إعدادات الفصل الفعّالة لطالب حسب الأولوية:
// تجاوز الطالب > تجاوز الحلقة > القاعدة الافتراضية للدار (حسب عدد الأجزاء المحفوظة).
//
// @param instituteRules  Institute.semesterRules
// @param groupOverride   Group.semesterOverride (أو null)
// @param studentOverride membership.semesterOverride (أو null)
// @param juzMemorized    عدد الأجزاء التي أتمّها الطالب
function resolveSemester({ instituteRules, groupOverride, studentOverride, juzMemorized = 0 }) {
  const rules = instituteRules || {};
  const threshold = rules.thresholdJuz ?? 15;
  const above = juzMemorized >= threshold;

  let months = above ? (rules.atOrAboveMonths ?? 2) : (rules.belowMonths ?? 4);
  let sessions = above ? (rules.atOrAboveSessions ?? 12) : (rules.belowSessions ?? 24);
  let source = 'institute'; // مصدر القيمة الفعّالة

  if (groupOverride && (groupOverride.months != null || groupOverride.sessions != null)) {
    if (groupOverride.months != null) months = groupOverride.months;
    if (groupOverride.sessions != null) sessions = groupOverride.sessions;
    source = 'group';
  }

  if (studentOverride && (studentOverride.months != null || studentOverride.sessions != null)) {
    if (studentOverride.months != null) months = studentOverride.months;
    if (studentOverride.sessions != null) sessions = studentOverride.sessions;
    source = 'student';
  }

  return { months, sessions, juzMemorized, threshold, source };
}

module.exports = { resolveSemester };
