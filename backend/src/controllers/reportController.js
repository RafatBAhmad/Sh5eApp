const mongoose = require('mongoose');
const Recitation = require('../models/Recitation');
const Attendance = require('../models/Attendance');
const User = require('../models/User');
const logger = require('../utils/logger');

// @desc    Student progress report: parts passed, scores, attendance
// @route   GET /api/reports/students/:id
// @access  Private (admins/teachers; students & parents for themselves/children)
exports.getStudentProgress = async (req, res) => {
  try {
    const studentId = req.params.id;

    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute, 'student')
    }).select('name memberships parentId').populate('memberships.group', 'name');

    if (!student) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود' });
    }

    // Access control: students see themselves; parents see their children
    if (req.user.role === 'student' && studentId !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بعرض هذا التقرير' });
    }
    if (req.user.role === 'parent' &&
        (!student.parentId || student.parentId.toString() !== req.user._id.toString())) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بعرض هذا التقرير' });
    }

    const studentObjectId = new mongoose.Types.ObjectId(studentId);

    const [recitations, attendanceAgg] = await Promise.all([
      Recitation.find({ student: studentId, status: { $in: ['completed', 'failed'] } })
        .select('parts status result scheduledDate')
        .sort({ scheduledDate: 1 })
        .lean(),
      Attendance.aggregate([
        { $match: { student: studentObjectId } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ])
    ]);

    // Unique parts the student has passed
    const passedParts = new Set();
    let totalScore = 0;
    let scoredCount = 0;
    let passedCount = 0;
    let failedCount = 0;

    for (const r of recitations) {
      if (r.status === 'completed') {
        passedCount += 1;
        r.parts.forEach((p) => passedParts.add(p.partNumber));
      } else {
        failedCount += 1;
      }
      if (r.result && typeof r.result.score === 'number') {
        totalScore += r.result.score;
        scoredCount += 1;
      }
    }

    const attendance = Object.fromEntries(attendanceAgg.map((a) => [a._id, a.count]));
    const totalSessions = Object.values(attendance).reduce((a, b) => a + b, 0);

    res.status(200).json({
      success: true,
      data: {
        student: {
          id: student._id,
          name: student.name,
          group: student.membershipFor(req.user.institute)?.group || null
        },
        memorization: {
          partsPassed: [...passedParts].sort((a, b) => a - b),
          partsPassedCount: passedParts.size,
          totalParts: 30,
          progressPercent: Number(((passedParts.size / 30) * 100).toFixed(1))
        },
        recitations: {
          total: recitations.length,
          passed: passedCount,
          failed: failedCount,
          averageScore: scoredCount > 0 ? Number((totalScore / scoredCount).toFixed(1)) : null
        },
        attendance: {
          present: attendance.present || 0,
          absent: attendance.absent || 0,
          late: attendance.late || 0,
          excused: attendance.excused || 0,
          rate: totalSessions > 0
            ? Number((((attendance.present || 0) / totalSessions) * 100).toFixed(1))
            : null
        },
        history: recitations.map((r) => ({
          date: r.scheduledDate,
          parts: r.parts.map((p) => p.partNumber),
          passed: r.status === 'completed',
          grade: r.result?.grade || null,
          score: r.result?.score ?? null
        }))
      }
    });
  } catch (error) {
    logger.error('Error in getStudentProgress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب تقرير الطالب' });
  }
};

// @desc    Institute overview report (monthly recitations & pass rate)
// @route   GET /api/reports/overview
// @access  Private (super_admin, admin)
exports.getInstituteOverview = async (req, res) => {
  try {
    const instituteId = req.user.institute;
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    sixMonthsAgo.setDate(1);

    const monthly = await Recitation.aggregate([
      {
        $match: {
          institute: instituteId,
          status: { $in: ['completed', 'failed'] },
          scheduledDate: { $gte: sixMonthsAgo }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$scheduledDate' },
            month: { $month: '$scheduledDate' }
          },
          total: { $sum: 1 },
          passed: {
            $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] }
          }
        }
      },
      { $sort: { '_id.year': 1, '_id.month': 1 } }
    ]);

    // Top students by parts passed
    const topStudents = await Recitation.aggregate([
      { $match: { institute: instituteId, status: 'completed' } },
      { $unwind: '$parts' },
      {
        $group: {
          _id: '$student',
          parts: { $addToSet: '$parts.partNumber' }
        }
      },
      { $project: { partsCount: { $size: '$parts' } } },
      { $sort: { partsCount: -1 } },
      { $limit: 10 },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'student'
        }
      },
      { $unwind: '$student' },
      { $project: { name: '$student.name', partsCount: 1 } }
    ]);

    res.status(200).json({
      success: true,
      data: {
        monthly: monthly.map((m) => ({
          year: m._id.year,
          month: m._id.month,
          total: m.total,
          passed: m.passed,
          passRate: Number(((m.passed / m.total) * 100).toFixed(1))
        })),
        topStudents
      }
    });
  } catch (error) {
    logger.error('Error in getInstituteOverview:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب تقرير الدار' });
  }
};
