const Attendance = require('../models/Attendance');
const Group = require('../models/Group');
const User = require('../models/User');
const logger = require('../utils/logger');

const normalizeDate = (dateInput) => {
  const d = new Date(dateInput);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

// @desc    Mark attendance for a group session (bulk upsert)
// @route   POST /api/attendance
// @access  Private (super_admin, admin, teacher)
exports.markAttendance = async (req, res) => {
  try {
    const { groupId, date, records } = req.body;

    const group = await Group.findOne({ _id: groupId, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    // A teacher can only mark attendance for his own group
    if (req.user.role === 'teacher' &&
        group.teacher.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'يمكنك تسجيل الحضور لحلقتك فقط'
      });
    }

    const sessionDate = normalizeDate(date);

    // Validate that all students are members of the institute
    const studentIds = records.map((r) => r.studentId);
    // منتسبو هذه الحلقة — قد يكون بينهم شيخ انتسب طالباً لحلقة غيره
    const validStudents = await User.find({
      _id: { $in: studentIds },
      ...User.inGroupQuery(req.user.institute, groupId)
    }).select('_id');
    const validIds = new Set(validStudents.map((s) => s._id.toString()));

    const operations = records
      .filter((r) => validIds.has(r.studentId))
      .map((r) => ({
        updateOne: {
          filter: { student: r.studentId, group: groupId, date: sessionDate },
          update: {
            $set: {
              status: r.status,
              notes: r.notes,
              // تقييم الجلسة بالنجوم (1..5) — null يمسح التقييم
              rating: [1, 2, 3, 4, 5].includes(Number(r.rating))
                ? Number(r.rating)
                : null,
              institute: req.user.institute,
              markedBy: req.user._id
            }
          },
          upsert: true
        }
      }));

    if (operations.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'لا توجد سجلات حضور صالحة'
      });
    }

    const result = await Attendance.bulkWrite(operations);

    res.status(200).json({
      success: true,
      message: 'تم تسجيل الحضور بنجاح',
      data: {
        marked: result.upsertedCount + result.modifiedCount + result.matchedCount
      }
    });
  } catch (error) {
    logger.error('Error in markAttendance:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تسجيل الحضور' });
  }
};

// @desc    Get attendance records (filter by group/student/date range)
// @route   GET /api/attendance
// @access  Private
exports.getAttendance = async (req, res) => {
  try {
    const { groupId, studentId, startDate, endDate, page, limit } = req.query;

    const query = { institute: req.user.institute };

    if (req.user.role === 'student') {
      query.student = req.user._id;
    } else if (req.user.role === 'parent') {
      const children = await User.find({ parentId: req.user._id }).select('_id');
      query.student = { $in: children.map((c) => c._id) };
    } else {
      if (studentId) query.student = studentId;
      if (groupId) query.group = groupId;
    }

    if (startDate || endDate) {
      query.date = {};
      if (startDate) query.date.$gte = normalizeDate(startDate);
      if (endDate) query.date.$lte = normalizeDate(endDate);
    }

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 50, 1), 200);

    const [total, records] = await Promise.all([
      Attendance.countDocuments(query),
      Attendance.find(query)
        .populate('student', 'name')
        .populate('group', 'name')
        .sort({ date: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      count: records.length,
      data: records,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in getAttendance:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب سجلات الحضور' });
  }
};

// @desc    Get a group's attendance sheet for a specific date
// @route   GET /api/attendance/sheet?groupId=&date=
// @access  Private (super_admin, admin, teacher)
exports.getAttendanceSheet = async (req, res) => {
  try {
    const { groupId, date } = req.query;

    const group = await Group.findOne({ _id: groupId, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    const sessionDate = normalizeDate(date || new Date());

    const [students, existingRecords] = await Promise.all([
      // كل منتسبي الحلقة (قد ينتسب العضو لأكثر من حلقة)
      User.find(User.inGroupQuery(req.user.institute, groupId))
        .select('name avatar')
        .sort({ name: 1 })
        .lean(),
      Attendance.find({ group: groupId, date: sessionDate }).lean()
    ]);

    const recordMap = Object.fromEntries(
      existingRecords.map((r) => [r.student.toString(), r])
    );

    const sheet = students.map((s) => ({
      student: s,
      status: recordMap[s._id.toString()]?.status || null,
      notes: recordMap[s._id.toString()]?.notes || null,
      rating: recordMap[s._id.toString()]?.rating ?? null
    }));

    res.status(200).json({
      success: true,
      data: {
        group: { id: group._id, name: group.name },
        date: sessionDate,
        students: sheet
      }
    });
  } catch (error) {
    logger.error('Error in getAttendanceSheet:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب كشف الحضور' });
  }
};
