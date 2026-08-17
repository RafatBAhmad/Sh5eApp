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

  // أبناء المستخدم — ولاية الأمر ليست حكراً على دور «ولي أمر»، فالشيخ
  // والمشرف قد يكون ولي أمر ابنه، ويرى تقريره أياً كانت حلقته
  const myChildren = async () => {
    const children = await User.find({
      parentId: req.user._id,
      ...User.memberQuery(instituteId, 'student')
    }).select('_id');
    return children.map((c) => c._id);
  };

  if (role === 'super_admin' || role === 'admin') {
    return { all: true, ids: null };
  }

  if (role === 'student') {
    return { all: false, ids: [req.user._id, ...(await myChildren())] };
  }

  if (role === 'parent') {
    return { all: false, ids: await myChildren() };
  }

  if (role === 'teacher') {
    // حلقات هذا الشيخ في الدار
    const groups = await Group.find({
      institute: instituteId,
      teacher: req.user._id
    }).select('_id');
    const groupIds = groups.map((g) => g._id.toString());
    if (groupIds.length === 0) return { all: false, ids: await myChildren() };

    // منتسبو هذه الحلقات — قد ينتسب العضو لأكثر من حلقة، وقد يكون
    // المنتسب شيخاً في حلقة غيره فلا نحصر البحث بدور «طالب»
    const students = await User.find(
      User.memberQuery(instituteId)
    ).select('memberships');
    const ids = students
      .filter((s) =>
        s.groupIdsFor(instituteId).some((g) => groupIds.includes(g)))
      .map((s) => s._id);
    // + أبناؤه هو ولو كانوا في حلقة غيره
    const children = await myChildren();
    const seen = new Set(ids.map((id) => id.toString()));
    children.forEach((c) => {
      if (!seen.has(c.toString())) ids.push(c);
    });
    return { all: false, ids };
  }

  return { all: false, ids: [] };
}

// هل يحق للمستخدم رؤية بيانات هذا الطالب؟
async function canViewStudent(req, studentId) {
  // تقرير المرء عن نفسه متاح دائماً أياً كان دوره
  if (req.user._id.toString() === studentId.toString()) return true;
  const scope = await scopedStudentIds(req);
  if (scope.all) return true;
  return scope.ids.some((id) => id.toString() === studentId.toString());
}

/**
 * نطاق لوحات الترتيب (الأوائل في الحفظ والحضور والسلوك).
 * يختلف عن scopedStudentIds عمداً: الطالب يرى **ترتيب حلقته** — أسماء
 * زملائه وأرقامهم فقط، وهي معلومات يراها أصلاً في شاشة الحلقة — ولا يرى
 * طلاب الدار كلها. أما تفاصيل الطالب (تقريره وسلوكه) فتبقى على
 * scopedStudentIds الأضيق.
 */
async function leaderboardStudentIds(req) {
  const instituteId = req.user.institute;
  const role = req.user.role;

  if (role === 'super_admin' || role === 'admin') {
    return { all: true, ids: null };
  }

  if (role === 'student') {
    const groupIds = req.user.groupIdsFor(instituteId);
    if (groupIds.length === 0) return { all: false, ids: [req.user._id] };

    const mates = await User.find({
      isActive: true,
      memberships: {
        $elemMatch: {
          institute: instituteId,
          $or: [{ group: { $in: groupIds } }, { groups: { $in: groupIds } }]
        }
      }
    }).select('_id');
    return { all: false, ids: mates.map((m) => m._id) };
  }

  // الشيخ وولي الأمر: نفس نطاقهما المعتاد (حلقاته / أبناؤه)
  return scopedStudentIds(req);
}

module.exports = { scopedStudentIds, canViewStudent, leaderboardStudentIds };
