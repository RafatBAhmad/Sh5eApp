const Group = require('../models/Group');
const User = require('../models/User');

// مجموعة الطلاب التي يحق للمستخدم الحالي رؤية إحصائياتهم/سلوكهم:
// - المدير والمشرف (super_admin/admin): كل طلاب الدار
// - الشيخ (teacher): طلاب حلقاته فقط
// - الطالب (student): نفسه فقط
// - ولي الأمر (parent): أبناؤه فقط
// تُعيد { ids: [ObjectId], all: bool } — all=true يعني كل طلاب الدار (بلا حصر)
async function scopedStudentIds(req) {
  const instituteId = req.user.institute;
  const role = req.user.role;

  if (role === 'super_admin' || role === 'admin') {
    return { all: true, ids: null };
  }

  if (role === 'student') {
    return { all: false, ids: [req.user._id] };
  }

  if (role === 'parent') {
    const children = await User.find({
      parentId: req.user._id,
      ...User.memberQuery(instituteId, 'student')
    }).select('_id');
    return { all: false, ids: children.map((c) => c._id) };
  }

  if (role === 'teacher') {
    // حلقات هذا الشيخ في الدار
    const groups = await Group.find({
      institute: instituteId,
      teacher: req.user._id
    }).select('_id');
    const groupIds = groups.map((g) => g._id.toString());
    if (groupIds.length === 0) return { all: false, ids: [] };

    // طلاب هذه الحلقات (عبر عضويتهم في الدار)
    const students = await User.find(
      User.memberQuery(instituteId, 'student')
    ).select('memberships');
    const ids = students
      .filter((s) => {
        const m = s.membershipFor(instituteId);
        return m && m.group && groupIds.includes(m.group.toString());
      })
      .map((s) => s._id);
    return { all: false, ids };
  }

  return { all: false, ids: [] };
}

// هل يحق للمستخدم رؤية بيانات هذا الطالب؟
async function canViewStudent(req, studentId) {
  const scope = await scopedStudentIds(req);
  if (scope.all) return true;
  return scope.ids.some((id) => id.toString() === studentId.toString());
}

module.exports = { scopedStudentIds, canViewStudent };
