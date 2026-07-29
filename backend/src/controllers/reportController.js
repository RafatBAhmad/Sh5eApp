const mongoose = require('mongoose');
const Recitation = require('../models/Recitation');
const Attendance = require('../models/Attendance');
const Behavior = require('../models/Behavior');
const User = require('../models/User');
const Institute = require('../models/Institute');
const Group = require('../models/Group');
const logger = require('../utils/logger');
const { scopedStudentIds, canViewStudent } = require('../utils/studentScope');
const { resolveSemester } = require('../utils/semester');

// @desc    Student progress report: parts passed, scores, attendance
// @route   GET /api/reports/students/:id
// @access  Private (admins/teachers; students & parents for themselves/children)
exports.getStudentProgress = async (req, res) => {
  try {
    const studentId = req.params.id;

    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute, 'student')
    }).select('name memberships parentId')
      .populate('memberships.group', 'name semesterOverride');

    if (!student) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود' });
    }

    // رؤية حسب الدور: المدير/المشرف كل الطلاب، الشيخ طلابه،
    // الطالب نفسه، ولي الأمر أبناءه
    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك بعرض هذا التقرير' });
    }

    const studentObjectId = new mongoose.Types.ObjectId(studentId);

    const [recitations, attendanceAgg, behaviorRecords] = await Promise.all([
      Recitation.find({ student: studentId, status: { $in: ['completed', 'failed'] } })
        .select('parts status result scheduledDate')
        .sort({ scheduledDate: 1 })
        .lean(),
      Attendance.aggregate([
        { $match: { student: studentObjectId } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      Behavior.find({ student: studentId, institute: req.user.institute })
        .select('category points date')
        .sort({ date: 1 })
        .lean()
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

    // ملخص السلوك
    const behaviorPoints = behaviorRecords.reduce((s, b) => s + b.points, 0);
    const behaviorPositive = behaviorRecords.filter((b) => b.points > 0).length;
    const behaviorNegative = behaviorRecords.filter((b) => b.points < 0).length;

    // منحنى التقدم: عدد الأجزاء التراكمي عبر الزمن (لرسم بياني)
    const cumulativeParts = new Set();
    const curve = recitations
      .filter((r) => r.status === 'completed')
      .map((r) => {
        r.parts.forEach((p) => cumulativeParts.add(p.partNumber));
        return {
          date: r.scheduledDate,
          partsCumulative: cumulativeParts.size,
          score: r.result?.score ?? null
        };
      });

    // إعدادات الفصل الفعّالة (تجاوز الطالب > الحلقة > قاعدة الدار حسب الأجزاء)
    const membership = student.membershipFor(req.user.institute);
    const inst = await Institute.findById(req.user.institute).select('semesterRules').lean();
    const semester = resolveSemester({
      instituteRules: inst?.semesterRules,
      groupOverride: membership?.group?.semesterOverride,
      studentOverride: membership?.semesterOverride,
      juzMemorized: passedParts.size
    });

    // تواريخ الفصل الحالي + حساب اللقاءات المنقضية/المتبقية والأيام
    const termStart = inst?.semesterRules?.termStartDate || null;
    const termEnd = inst?.semesterRules?.termEndDate || null;
    semester.termStartDate = termStart;
    semester.termEndDate = termEnd;
    if (termStart && termEnd) {
      const start = new Date(termStart).getTime();
      const end = new Date(termEnd).getTime();
      const now = Date.now();
      const totalMs = Math.max(end - start, 1);
      const elapsedMs = Math.min(Math.max(now - start, 0), totalMs);
      const fraction = elapsedMs / totalMs;
      semester.daysTotal = Math.round(totalMs / (24 * 60 * 60 * 1000));
      semester.daysRemaining = Math.max(
        0, Math.ceil((end - now) / (24 * 60 * 60 * 1000)));
      semester.sessionsElapsed = Math.min(
        semester.sessions, Math.round(semester.sessions * fraction));
      semester.sessionsRemaining = Math.max(
        0, semester.sessions - semester.sessionsElapsed);
      semester.timeProgressPercent = Number((fraction * 100).toFixed(1));
    }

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
        behavior: {
          points: behaviorPoints,
          positive: behaviorPositive,
          negative: behaviorNegative,
          count: behaviorRecords.length
        },
        semester,
        curve,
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

// @desc    أبناء ولي أمر (لفتح تقرير التقدم لكل ابن)
// @route   GET /api/reports/children/:parentId
// @access  Private (المدير/المشرف لأي ولي أمر؛ ولي الأمر لنفسه)
exports.getChildren = async (req, res) => {
  try {
    const parentId = req.params.parentId;
    const role = req.user.role;

    // ولي الأمر يرى أبناءه فقط؛ الإدارة ترى أبناء أي ولي أمر في الدار
    const isSelf = req.user._id.toString() === parentId.toString();
    const isManager = role === 'super_admin' || role === 'admin' || role === 'teacher';
    if (!isSelf && !isManager) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك' });
    }

    const children = await User.find({
      parentId,
      ...User.memberQuery(req.user.institute, 'student')
    }).select('name phoneNumber avatar').lean();

    // الشيخ: نحصر النتائج على أبنائه ضمن حلقاته فقط
    let list = children;
    if (role === 'teacher') {
      const scope = await scopedStudentIds(req);
      if (!scope.all) {
        const allowed = new Set((scope.ids || []).map((id) => id.toString()));
        list = children.filter((c) => allowed.has(c._id.toString()));
      }
    }

    return res.status(200).json({
      success: true,
      data: list.map((c) => ({
        id: c._id,
        name: c.name,
        phoneNumber: c.phoneNumber,
        avatar: c.avatar || null
      }))
    });
  } catch (error) {
    logger.error('Error in getChildren:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب قائمة الأبناء' });
  }
};

// @desc    إحصائيات شاملة لفترة: أفضل الطلاب (حفظ/حضور/سلوك) + ملخص
//          مع رؤية حسب الدور (المدير/المشرف: الكل، الشيخ: طلابه،
//          الطالب: نفسه، ولي الأمر: أبناؤه)
// @route   GET /api/reports/stats?from=&to=
// @access  Private (all roles — scoped)
exports.getStats = async (req, res) => {
  try {
    const instituteId = req.user.institute;

    // نطاق التاريخ (افتراضي: آخر 30 يوماً)
    const to = req.query.to ? new Date(req.query.to) : new Date();
    const from = req.query.from
      ? new Date(req.query.from)
      : new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
    to.setHours(23, 59, 59, 999);

    // الطلاب الذين يحق للمستخدم رؤيتهم
    const scope = await scopedStudentIds(req);
    // مطابقة الطلاب: كل الدار أو مجموعة محددة
    const studentMatch = scope.all
      ? {}
      : { student: { $in: (scope.ids || []).map((id) => new mongoose.Types.ObjectId(id.toString())) } };

    // لا طلاب في نطاق المستخدم
    if (!scope.all && (scope.ids || []).length === 0) {
      return res.status(200).json({
        success: true,
        data: {
          period: { from, to },
          scope: scope.all ? 'all' : 'scoped',
          summary: { students: 0, recitations: 0, passRate: null, attendanceRate: null },
          topMemorization: [],
          topAttendance: [],
          topBehavior: []
        }
      });
    }

    const dateMatch = { scheduledDate: { $gte: from, $lte: to } };
    const attDateMatch = { date: { $gte: from, $lte: to } };
    const behDateMatch = { date: { $gte: from, $lte: to } };

    // أفضل الطلاب في الحفظ: عدد الأجزاء المُجازة في الفترة
    const topMemorizationAgg = await Recitation.aggregate([
      { $match: { institute: instituteId, status: 'completed', ...dateMatch, ...studentMatch } },
      { $unwind: '$parts' },
      { $group: { _id: '$student', parts: { $addToSet: '$parts.partNumber' } } },
      { $project: { partsCount: { $size: '$parts' } } },
      { $sort: { partsCount: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
      { $unwind: '$u' },
      { $project: { name: '$u.name', avatar: '$u.avatar', partsCount: 1 } }
    ]);

    // أفضل الطلاب في الحضور: نسبة الحضور في الفترة (بحد أدنى 3 جلسات)
    const attAgg = await Attendance.aggregate([
      { $match: { institute: instituteId, ...attDateMatch, ...studentMatch } },
      {
        $group: {
          _id: '$student',
          total: { $sum: 1 },
          present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } }
        }
      },
      { $match: { total: { $gte: 3 } } },
      { $project: { total: 1, present: 1, rate: { $multiply: [{ $divide: ['$present', '$total'] }, 100] } } },
      { $sort: { rate: -1, present: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
      { $unwind: '$u' },
      { $project: { name: '$u.name', avatar: '$u.avatar', total: 1, present: 1, rate: { $round: ['$rate', 1] } } }
    ]);

    // أفضل الطلاب في السلوك: مجموع النقاط في الفترة
    const behAgg = await Behavior.aggregate([
      { $match: { institute: instituteId, ...behDateMatch, ...studentMatch } },
      { $group: { _id: '$student', points: { $sum: '$points' } } },
      { $sort: { points: -1 } },
      { $limit: 10 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
      { $unwind: '$u' },
      { $project: { name: '$u.name', avatar: '$u.avatar', points: 1 } }
    ]);

    // ملخص عام للفترة
    const [recSummary] = await Recitation.aggregate([
      { $match: { institute: instituteId, status: { $in: ['completed', 'failed'] }, ...dateMatch, ...studentMatch } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          passed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }
        }
      }
    ]);

    const [attSummary] = await Attendance.aggregate([
      { $match: { institute: instituteId, ...attDateMatch, ...studentMatch } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } }
        }
      }
    ]);

    const studentsCount = scope.all
      ? await User.countDocuments(User.memberQuery(instituteId, 'student'))
      : (scope.ids || []).length;

    // ===== توزيع الحفظ: كم طالباً أتقن كل جزء =====
    // بلا حصر زمني — الحفظ تراكمي لا يخصّ فترة التقرير.
    const partsDistributionAgg = await Recitation.aggregate([
      { $match: { institute: instituteId, status: 'completed', ...studentMatch } },
      { $unwind: '$parts' },
      // طالب واحد قد يسمّع الجزء أكثر من مرة — نحصر الأزواج الفريدة أولاً
      { $group: { _id: { part: '$parts.partNumber', student: '$student' } } },
      { $group: { _id: '$_id.part', students: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]);
    const distMap = new Map(partsDistributionAgg.map((d) => [d._id, d.students]));
    const partsDistribution = Array.from({ length: 30 }, (_, i) => ({
      part: i + 1,
      students: distMap.get(i + 1) || 0
    }));

    // متوسط درجات النطاق خلال الفترة + مجموع الأجزاء المُتقنة تراكمياً
    const [scoreAgg, cumulativeAgg] = await Promise.all([
      Recitation.aggregate([
        {
          $match: {
            institute: instituteId,
            status: 'completed',
            'result.score': { $ne: null },
            ...studentMatch,
            ...dateMatch
          }
        },
        { $group: { _id: null, avg: { $avg: '$result.score' }, count: { $sum: 1 } } }
      ]),
      Recitation.aggregate([
        { $match: { institute: instituteId, status: 'completed', ...studentMatch } },
        { $unwind: '$parts' },
        { $group: { _id: { part: '$parts.partNumber', student: '$student' } } },
        { $count: 'total' }
      ])
    ]);
    const averageScore = scoreAgg[0]?.avg != null
      ? Number(scoreAgg[0].avg.toFixed(1))
      : null;
    // مجموع (طالب × جزء) المُتقنة — ونسبته من الطاقة الكاملة (طلاب × 30)
    const masteredPairs = cumulativeAgg[0]?.total || 0;
    const capacity = studentsCount * 30;

    // ===== أعداد الأدوار (للمدير/المشرف فقط) =====
    let roleCounts = null;
    let groupsCount = null;
    if (scope.all) {
      const [teachers, parents, admins, groups] = await Promise.all([
        User.countDocuments(User.memberQuery(instituteId, 'teacher')),
        User.countDocuments(User.memberQuery(instituteId, 'parent')),
        User.countDocuments(User.memberQuery(instituteId, ['admin', 'super_admin'])),
        Group.countDocuments({ institute: instituteId })
      ]);
      roleCounts = { students: studentsCount, teachers, parents, admins };
      groupsCount = groups;
    } else if (req.user.role === 'teacher') {
      groupsCount = await Group.countDocuments({
        institute: instituteId,
        teacher: req.user._id
      });
    }

    res.status(200).json({
      success: true,
      data: {
        period: { from, to },
        scope: scope.all ? 'all' : 'scoped',
        summary: {
          students: studentsCount,
          recitations: recSummary?.total || 0,
          passRate: recSummary?.total
            ? Number(((recSummary.passed / recSummary.total) * 100).toFixed(1))
            : null,
          attendanceRate: attSummary?.total
            ? Number(((attSummary.present / attSummary.total) * 100).toFixed(1))
            : null
        },
        topMemorization: topMemorizationAgg.map((s) => ({
          id: s._id, name: s.name, avatar: s.avatar || null, partsCount: s.partsCount
        })),
        topAttendance: attAgg.map((s) => ({
          id: s._id, name: s.name, avatar: s.avatar || null, rate: s.rate, present: s.present, total: s.total
        })),
        topBehavior: behAgg.map((s) => ({
          id: s._id, name: s.name, avatar: s.avatar || null, points: s.points
        })),
        // تفصيل حسب الدور: الشيخ يرى حلقته، المدير/المشرف يرى الدار كاملة
        breakdown: {
          role: req.user.role,
          averageScore,
          scoredRecitations: scoreAgg[0]?.count || 0,
          groups: groupsCount,
          roleCounts, // null لغير المدير/المشرف
          partsDistribution,
          mastered: {
            pairs: masteredPairs, // مجموع (طالب × جزء) مُتقن
            capacity, // الطاقة الكاملة = الطلاب × 30
            percent: capacity > 0
              ? Number(((masteredPairs / capacity) * 100).toFixed(1))
              : null
          }
        }
      }
    });
  } catch (error) {
    logger.error('Error in getStats:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الإحصائيات' });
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
