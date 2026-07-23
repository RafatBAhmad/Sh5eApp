const Behavior = require('../models/Behavior');
const User = require('../models/User');
const logger = require('../utils/logger');
const { canViewStudent } = require('../utils/studentScope');
const { notify } = require('../utils/notify');

// نقاط افتراضية لكل تصنيف (يمكن تجاوزها بقيمة صريحة)
const DEFAULT_POINTS = {
  excellent: 5,
  good: 3,
  warning: -3,
  violation: -5
};

const CATEGORY_LABEL = {
  excellent: 'سلوك ممتاز',
  good: 'سلوك جيد',
  warning: 'تنبيه',
  violation: 'مخالفة'
};

// @desc    تسجيل ملاحظة سلوك لطالب
// @route   POST /api/behaviors
// @access  Private (super_admin, admin, teacher)
exports.addBehavior = async (req, res) => {
  try {
    const { studentId, category, points, note } = req.body;

    if (!DEFAULT_POINTS.hasOwnProperty(category)) {
      return res.status(400).json({ success: false, message: 'تصنيف السلوك غير صحيح' });
    }

    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute, 'student')
    }).select('name memberships parentId');
    if (!student) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود' });
    }

    // الشيخ يسجّل لطلاب حلقاته فقط
    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بتسجيل سلوك هذا الطالب' });
    }

    const membership = student.membershipFor(req.user.institute);
    const value = (typeof points === 'number') ? points : DEFAULT_POINTS[category];

    const behavior = await Behavior.create({
      student: studentId,
      institute: req.user.institute,
      group: membership?.group || null,
      category,
      points: value,
      note: note?.trim() || '',
      recordedBy: req.user._id
    });

    // إشعار الطالب ووليّ أمره (إن وُجد)
    const recipients = [studentId];
    if (student.parentId) recipients.push(student.parentId);
    notify({
      recipient: recipients,
      sender: req.user._id,
      type: 'behavior',
      title: CATEGORY_LABEL[category],
      message: note?.trim() || CATEGORY_LABEL[category]
    }).catch(() => {});

    res.status(201).json({ success: true, message: 'تم تسجيل الملاحظة', data: behavior });
  } catch (error) {
    logger.error('Error in addBehavior:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تسجيل السلوك' });
  }
};

// @desc    سجل سلوك طالب
// @route   GET /api/behaviors/student/:id
// @access  Private (role-scoped)
exports.getStudentBehavior = async (req, res) => {
  try {
    const studentId = req.params.id;
    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بعرض سجل هذا الطالب' });
    }

    const records = await Behavior.find({
      student: studentId,
      institute: req.user.institute
    })
      .populate('recordedBy', 'name')
      .sort({ date: -1 })
      .limit(100)
      .lean();

    const totalPoints = records.reduce((sum, r) => sum + r.points, 0);

    res.status(200).json({
      success: true,
      data: {
        totalPoints,
        count: records.length,
        records: records.map((r) => ({
          id: r._id,
          category: r.category,
          categoryLabel: CATEGORY_LABEL[r.category],
          points: r.points,
          note: r.note,
          date: r.date,
          recordedBy: r.recordedBy?.name || null
        }))
      }
    });
  } catch (error) {
    logger.error('Error in getStudentBehavior:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب سجل السلوك' });
  }
};

module.exports = exports;
