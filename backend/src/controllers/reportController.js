const mongoose = require('mongoose');
const Recitation = require('../models/Recitation');
const Attendance = require('../models/Attendance');
const Behavior = require('../models/Behavior');
const User = require('../models/User');
const Institute = require('../models/Institute');
const Group = require('../models/Group');
const PlanProgress = require('../models/PlanProgress');
const StudyPlan = require('../models/StudyPlan');
const logger = require('../utils/logger');
const {
  sardStatus,
  priorSardReviews,
  memorizationDirection
} = require('../utils/sardPlan');
const {
  scopedStudentIds,
  canViewStudent,
  leaderboardStudentIds
} = require('../utils/studentScope');
const { resolveSemester } = require('../utils/semester');
const { sessionContentLabel } = require('../utils/sessionLabel');
const { monthlyPlanScores } = require('../utils/planScoring');
const { spanOf, pagesOfSpans } = require('../utils/planDistribution');

// @desc    Student progress report: parts passed, scores, attendance
// @route   GET /api/reports/students/:id
// @access  Private (admins/teachers; students & parents for themselves/children)
const DAY = 24 * 60 * 60 * 1000;
/** فجوة أطول من هذه المدة بين تسميعين ناجحين تُعدّ «فترة فتور» */
const SLUMP_DAYS = 30;

/**
 * تحليل وتيرة الحفظ من التسميعات المكتملة:
 *  - منحنى شهري: كم جزءاً أنجز الطالب في كل شهر (وتراكمياً)
 *  - سرعة: متوسط الأيام بين إنجازين، وأجزاء في الشهر
 *  - فترات الفتور: الفجوات الطويلة بين إنجازين، وطول الفجوة الحالية
 *  - أفضل شهر، وعدد الأشهر المنتجة
 *
 * @param {Array} recitations تسميعات الطالب مرتّبة زمنياً (completed/failed)
 * @param {number} priorCount أجزاء محفوظة قبل التطبيق (تُضاف كأساس للمنحنى)
 */
function buildPaceAnalysis(recitations, priorCount = 0) {
  const passed = recitations
    .filter((r) => r.status === 'completed' && r.parts?.length)
    .sort((a, b) => new Date(a.scheduledDate) - new Date(b.scheduledDate));

  // كل جزء يُحسب مرة واحدة عند أول إنجاز له
  const seen = new Set();
  const events = [];
  for (const r of passed) {
    const fresh = r.parts.filter((p) => !seen.has(p.partNumber));
    fresh.forEach((p) => seen.add(p.partNumber));
    if (fresh.length) {
      events.push({ date: new Date(r.scheduledDate), parts: fresh.length });
    }
  }

  // ===== المنحنى الشهري (آخر 12 شهراً) =====
  const byMonth = new Map();
  for (const e of events) {
    const key = `${e.date.getUTCFullYear()}-${String(e.date.getUTCMonth() + 1).padStart(2, '0')}`;
    byMonth.set(key, (byMonth.get(key) || 0) + e.parts);
  }
  const months = [];
  const cursor = new Date();
  cursor.setUTCDate(1);
  cursor.setUTCHours(0, 0, 0, 0);
  cursor.setUTCMonth(cursor.getUTCMonth() - 11);
  for (let i = 0; i < 12; i += 1) {
    const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
    months.push({
      month: key,
      parts: byMonth.get(key) || 0,
      year: cursor.getUTCFullYear(),
      monthNumber: cursor.getUTCMonth() + 1
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  // تراكمي يبدأ من الرصيد السابق + ما أُنجز قبل نافذة الاثني عشر شهراً
  const withinWindow = months.reduce((sum, m) => sum + m.parts, 0);
  let running = priorCount + (seen.size - withinWindow);
  for (const m of months) {
    running += m.parts;
    m.cumulative = running;
  }

  // ===== الفجوات وفترات الفتور =====
  const gaps = [];
  for (let i = 1; i < events.length; i += 1) {
    const days = Math.round((events[i].date - events[i - 1].date) / DAY);
    if (days >= SLUMP_DAYS) {
      gaps.push({
        from: events[i - 1].date,
        to: events[i].date,
        days
      });
    }
  }

  const last = events.length ? events[events.length - 1].date : null;
  const daysSinceLast = last
    ? Math.max(0, Math.round((Date.now() - last.getTime()) / DAY))
    : null;
  // الفتور الحالي: انقطاع مستمر منذ آخر إنجاز
  const currentSlumpDays =
    daysSinceLast !== null && daysSinceLast >= SLUMP_DAYS ? daysSinceLast : 0;

  // ===== السرعة =====
  const first = events.length ? events[0].date : null;
  const spanDays = first && last
    ? Math.max(1, Math.round((last - first) / DAY))
    : 0;
  const partsInApp = seen.size;
  const avgDaysBetween = events.length > 1
    ? Number((spanDays / (events.length - 1)).toFixed(1))
    : null;
  const partsPerMonth = spanDays > 0
    ? Number(((partsInApp / spanDays) * 30).toFixed(2))
    : null;

  const productiveMonths = months.filter((m) => m.parts > 0).length;
  const best = months.reduce(
    (b, m) => (m.parts > (b?.parts ?? -1) ? m : b), null);

  return {
    months,
    slumpThresholdDays: SLUMP_DAYS,
    gaps,
    longestGapDays: gaps.reduce((mx, g) => Math.max(mx, g.days), 0),
    currentSlumpDays,
    daysSinceLastPass: daysSinceLast,
    lastPassAt: last,
    firstPassAt: first,
    avgDaysBetweenParts: avgDaysBetween,
    partsPerMonth,
    productiveMonths,
    bestMonth: best && best.parts > 0
      ? { month: best.month, parts: best.parts }
      : null
  };
}

exports.getStudentProgress = async (req, res) => {
  try {
    const studentId = req.params.id;

    // أي عضو في الدار له تقرير — فالشيخ أو المشرف قد ينتسب طالباً
    // لحلقة غيره، ولا يصح أن يُحرم تقريره لأن دوره ليس «طالب»
    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute)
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

    const [
      recitations, attendanceAgg, sessionRecords, behaviorRecords, planDocs
    ] = await Promise.all([
      Recitation.find({ student: studentId, status: { $in: ['completed', 'failed'] } })
        .select('parts status result scheduledDate kind reviewRange')
        .sort({ scheduledDate: 1 })
        .lean(),
      Attendance.aggregate([
        { $match: { student: studentObjectId } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ]),
      // سجلّ اللقاءات نفسها — منه يُرسم منحنى الحفظ والمراجعة، ويعرف
      // الطالب علامته وواجبه القادم بلا أن يسأل شيخه
      Attendance.find({ student: studentObjectId })
        .select('date status session nextAssignment rating')
        .sort({ date: 1 })
        .lean(),
      Behavior.find({ student: studentId, institute: req.user.institute })
        .select('category points date')
        .sort({ date: 1 })
        .lean(),
      /**
       * **جداولُ خططه — ولم يكن للتقرير بالخطط علم.**
       *
       * فهو مبنيٌّ كلُّه على التسميعات: أجزاءٌ محفوظة، ووتيرةٌ شهرية،
       * ومسارُ سرد، ونسبةُ حضور. وذاك يقيس **الطالب**، وهذا يقيس
       * **الخطة** — ومن كان في ثلاث حلقاتٍ لم يعرف من رقمٍ واحدٍ يجمع
       * عملَه فيها جميعاً أيَّ حلقةٍ يُقصّر فيها.
       *
       * وتُقرأ من `PlanProgress` نفسِها التي يقرؤها جدولُ اللقاءات
       * بـ`pace()` نفسِها — فلا يُحسَب التقدّمُ مرّتين بطريقتين
       * فيختلف الرقمُ بين شاشةٍ وأختها ولا يُدرى أيُّهما الصواب.
       *
       * وبلا `lean`: `pace` دالّةٌ على الوثيقة تُسقطها.
       */
      PlanProgress.find({
        institute: req.user.institute,
        student: studentId,
        isActive: true
      })
        .populate('plan', 'title period scope isPrimary')
        .populate('group', 'name')
    ]);

    // المحفوظ قبل الانضمام للتطبيق (رصيد سابق سجّلته الإدارة)
    const membershipForPrior = student.membershipFor(req.user.institute);
    const priorParts = [...new Set(
      (membershipForPrior?.priorMemorization?.parts || []).map(Number)
    )].sort((a, b) => a - b);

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

    // المجموع الفعلي للمحفوظ = المسمَّع + السابق (بلا تكرار)
    const allMemorized = [...new Set([...passedParts, ...priorParts])]
      .sort((a, b) => a - b);

    const pace = buildPaceAnalysis(recitations, priorParts.length);

    // مسار السرد التدريجي: سرد الجزء، ثم كل خمسة، ثم تراكمي كل عشرة
    const passedReviews = recitations
      .filter((r) => r.status === 'completed' &&
        ['block_review', 'cumulative_review'].includes(r.kind) &&
        r.reviewRange?.from && r.reviewRange?.to)
      .map((r) => ({
        kind: r.kind,
        from: r.reviewRange.from,
        to: r.reviewRange.to
      }));
    // ما سرده قبل الانضمام يُحتسب محطاتٍ منجزة — وإلا أُلزم بسرده ثانيةً
    const priorSardParts = [...new Set(
      (membershipForPrior?.priorSard?.parts || []).map(Number)
    )].sort((a, b) => a - b);

    const sard = sardStatus({
      memorizedParts: allMemorized,
      reviews: [
        ...priorSardReviews(
          priorSardParts,
          memorizationDirection(allMemorized)
        ),
        ...passedReviews
      ]
    });

    /**
     * **ولكلّ خطّةٍ سطرُها — باسم حلقتها.**
     *
     * فمن كان في حلقتين لم يُفرَّق له بينهما إلّا باسم الحلقة: خطّتان
     * عنوانُهما «خطة الحلقة» لا يُميَّزان. وقد يبقى في الجدول اسمُ حلقةٍ
     * فارقها الطالب، فيُقرأ ولا يُخفى.
     *
     * والمسارُ يُسمّى كذلك: حفظٌ ومراجعة — فللخطة الواحدة جدولان.
     */
    const planLines = planDocs.map((d) => {
      const pace = d.pace();
      return {
        id: d._id,
        planId: d.plan ? d.plan._id : null,
        planTitle: (d.plan && d.plan.title) || '',
        // «بها يُقاس ترتيبُه الشهريّ» — علامةُ صاحب الدار
        isPrimary: !!(d.plan && d.plan.isPrimary),
        groupName: (d.group && d.group.name) || '',
        track: d.track,
        total: pace.total,
        done: pace.done,
        absent: pace.absent,
        remaining: pace.remaining,
        pagesLeft: pace.pagesLeft,
        requiredPerMeeting: pace.requiredPerMeeting,
        // وما وُضع له في اللقاء — به يُعرَف أمتأخّرٌ هو أم على قدر خطته.
        // وموضعُه `config` لا صدرُ الوثيقة، كما تقرؤه شاشةُ الجدول
        perMeeting: Number(d.config?.pagesPerMeeting) || null,
        percent: pace.total > 0
          ? Number(((pace.done / pace.total) * 100).toFixed(1))
          : 0
      };
    });

    /**
     * وترتيبُ السطور ثابت: المُعلَّمةُ أوّلاً، ثمّ باسم الحلقة، ثمّ
     * الحفظُ قبل المراجعة. وما تُخرجه القاعدةُ بطبعها لا يضبطه أحد،
     * فتتبدّل السطورُ بين فتحةٍ وأخرى بلا سبب ظاهر.
     */
    planLines.sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      const byGroup = a.groupName.localeCompare(b.groupName, 'ar');
      if (byGroup !== 0) return byGroup;
      if (a.track !== b.track) return a.track === 'memorize' ? -1 : 1;
      return a.planTitle.localeCompare(b.planTitle, 'ar');
    });

    res.status(200).json({
      success: true,
      data: {
        student: {
          id: student._id,
          name: student.name,
          group: student.membershipFor(req.user.institute)?.group || null
        },
        // تقدّمُه في كلّ خطّةٍ على حدة — وكان التقريرُ رقماً واحداً يجمع
        // عملَه في حلقاته كلِّها
        plans: planLines,
        memorization: {
          // المسمَّع داخل التطبيق
          partsPassed: [...passedParts].sort((a, b) => a - b),
          partsPassedCount: passedParts.size,
          // المحفوظ قبل الانضمام (لا تسميعات له في التطبيق)
          priorParts,
          priorPartsCount: priorParts.length,
          priorNote: membershipForPrior?.priorMemorization?.note || '',
          // ما سرده قبل الانضمام (محطاته محسوبةٌ منجزة في مسار السرد)
          priorSardParts,
          priorSardCount: priorSardParts.length,
          priorSardNote: membershipForPrior?.priorSard?.note || '',
          // المجموع الفعلي = الاثنان بلا تكرار — هو أساس النسبة
          totalMemorized: allMemorized.length,
          partsAll: allMemorized,
          totalParts: 30,
          progressPercent: Number(((allMemorized.length / 30) * 100).toFixed(1))
        },
        // تحليل الوتيرة: منحنى شهري، سرعة الحفظ، وفترات الفتور
        pace,
        // مسار السرد: ما أنجزه من محطات وما هو مطلوب منه الآن
        sard,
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
        // لقاءات الحلقة: علامة الحفظ وعلامة المراجعة لكل لقاء.
        // الغياب يبقى نقطةً بلا علامة (null) لا نقطةَ صفر — الصفر يعني
        // «سمّع فأخفق»، والغياب يعني «لم يكن هناك»، فيُقطع المنحنى عنده.
        sessions: (sessionRecords || []).map((a) => ({
          date: a.date,
          status: a.status,
          attended: ['present', 'late'].includes(a.status),
          rating: a.rating ?? null,
          memorization: {
            amount: a.session?.memorization?.amount || '',
            grade: a.session?.memorization?.grade ?? null
          },
          review: {
            amount: a.session?.review?.amount || '',
            grade: a.session?.review?.grade ?? null
          },
          nextAssignment: {
            memorization: a.nextAssignment?.memorization || '',
            review: a.nextAssignment?.review || ''
          }
        })),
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

    // الشيخ: نحصر النتائج على طلاب حلقاته — إلا إن سأل عن أبنائه هو،
    // فولاية الأمر ليست حكراً على دور «ولي أمر» ولا تُقيَّد بحلقاته
    let list = children;
    if (role === 'teacher' && !isSelf) {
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

    // نطاق لوحات الترتيب: الإدارة كل الدار، والشيخ حلقاته،
    // والطالب حلقته هو (لا كل الدار)، وولي الأمر أبناءه
    const scope = await leaderboardStudentIds(req);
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

    // ===== وتيرة الدار: أجزاء منجَزة شهرياً وطلاب متعثرون =====
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setUTCMonth(twelveMonthsAgo.getUTCMonth() - 11);
    twelveMonthsAgo.setUTCDate(1);
    twelveMonthsAgo.setUTCHours(0, 0, 0, 0);

    const partsByMonth = await Recitation.aggregate([
      {
        $match: {
          institute: instituteId,
          status: 'completed',
          scheduledDate: { $gte: twelveMonthsAgo }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$scheduledDate' },
            month: { $month: '$scheduledDate' }
          },
          parts: { $sum: { $size: { $ifNull: ['$parts', []] } } },
          students: { $addToSet: '$student' }
        }
      }
    ]);
    const partsMap = Object.fromEntries(partsByMonth.map((m) => [
      `${m._id.year}-${String(m._id.month).padStart(2, '0')}`,
      { parts: m.parts, activeStudents: m.students.length }
    ]));

    const paceMonths = [];
    const cursor = new Date(twelveMonthsAgo);
    for (let i = 0; i < 12; i += 1) {
      const key =
        `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
      paceMonths.push({
        month: key,
        year: cursor.getUTCFullYear(),
        monthNumber: cursor.getUTCMonth() + 1,
        parts: partsMap[key]?.parts || 0,
        activeStudents: partsMap[key]?.activeStudents || 0
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }

    // طلاب متعثرون: بلا تسميع ناجح منذ 30 يوماً فأكثر (أو منذ انضمامهم)
    const slumpSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const students = await User.find(
      User.memberQuery(instituteId, 'student')
    ).select('name').lean();

    const recentPass = await Recitation.aggregate([
      {
        $match: {
          institute: instituteId,
          status: 'completed',
          scheduledDate: { $gte: slumpSince }
        }
      },
      { $group: { _id: '$student' } }
    ]);
    const activeIds = new Set(recentPass.map((r) => r._id.toString()));
    const stalled = students.filter((s) => !activeIds.has(s._id.toString()));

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
        topStudents,
        // منحنى إنجاز الدار: كم جزءاً أُنجز كل شهر وكم طالباً كان نشِطاً
        pace: {
          months: paceMonths,
          totalPartsThisYear: paceMonths.reduce((a, m) => a + m.parts, 0),
          bestMonth: paceMonths.reduce(
            (b, m) => (m.parts > (b?.parts ?? -1) ? m : b), null)
        },
        // من لم يُنجز جزءاً منذ 30 يوماً — مؤشّر فتور يحتاج متابعة
        slump: {
          thresholdDays: 30,
          count: stalled.length,
          totalStudents: students.length,
          percent: students.length
            ? Number(((stalled.length / students.length) * 100).toFixed(1))
            : 0,
          students: stalled.slice(0, 20).map((s) => ({
            id: s._id,
            name: s.name
          }))
        }
      }
    });
  } catch (error) {
    logger.error('Error in getInstituteOverview:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب تقرير الدار' });
  }
};

// @desc    طالب الشهر — أوائل الدار وأوائل حلقة العضو، لا غير
// @route   GET /api/reports/awards
// @access  Private (كل عضو في الدار)
//
// نطاقان لا ثالث لهما: **الدار كلها**، و**حلقة صاحب الطلب**. الطالب لا يرى
// أوائل الحلقات الأخرى — لا شأن له بها، ولا داعي لعرض أسماء لا يعرفها.
// (الإدارة تُتابع بقية الحلقات من تقرير الدار.)
//
// ثلاث فئات في كل نطاق:
//   الحفظ        : نسبة إنجاز الطالب لخطته الشهرية — لا الإنجاز المطلق،
//                  فيستطيع صاحب الخطة الصغيرة أن يفوز إن أتمّ ما طُلب منه
//   كمية الحفظ   : عدد الأجزاء المُجازة في الشهر
//   السلوك       : مجموع نقاط السلوك في الشهر مع نسبة الحضور
exports.getMonthlyAwards = async (req, res) => {
  try {
    const instituteId = req.user.institute;

    // الشهر الميلادي الجاري: من أول يوم فيه إلى الآن
    const now = new Date();
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const to = new Date();

    const myGroups = req.user.groupIdsFor(instituteId);
    const myGroupId = myGroups[0] || null;

    const [{ scored, withoutPlan }, groups] = await Promise.all([
      monthlyPlanScores(instituteId, from, to),
      Group.find({ institute: instituteId }).select('name').lean()
    ]);
    const groupNames = Object.fromEntries(
      groups.map((g) => [g._id.toString(), g.name])
    );

    // كل طلاب الدار بأسمائهم وحلقاتهم — أساسٌ لفئتَي الكمية والسلوك
    const members = await User.find(User.memberQuery(instituteId, 'student'))
      .select('name avatar memberships')
      .lean();
    const instituteKey = instituteId.toString();
    const profile = {};
    for (const m of members) {
      const membership = (m.memberships || []).find(
        (x) => x.institute?.toString() === instituteKey
      );
      const ids = [];
      if (membership?.group) ids.push(membership.group.toString());
      for (const g of membership?.groups || []) {
        const gid = g?.toString();
        if (gid && !ids.includes(gid)) ids.push(gid);
      }
      profile[m._id.toString()] = {
        name: m.name,
        avatar: m.avatar || null,
        groupIds: ids
      };
    }
    const studentIds = members.map((m) => m._id);

    const [quantity, behaviour, attendance] = await Promise.all([
      // كمية الحفظ: الأجزاء المُجازة هذا الشهر
      Recitation.aggregate([
        {
          $match: {
            institute: instituteId,
            student: { $in: studentIds },
            status: 'completed',
            scheduledDate: { $gte: from, $lte: to }
          }
        },
        { $unwind: '$parts' },
        { $group: { _id: '$student', parts: { $addToSet: '$parts.partNumber' } } },
        { $project: { value: { $size: '$parts' } } }
      ]),
      // السلوك: مجموع النقاط (الموجبة والسالبة) هذا الشهر
      Behavior.aggregate([
        {
          $match: {
            institute: instituteId,
            student: { $in: studentIds },
            date: { $gte: from, $lte: to }
          }
        },
        { $group: { _id: '$student', points: { $sum: '$points' } } }
      ]),
      // الانضباط يُقاس بالحضور أيضاً — لا بالنقاط وحدها
      Attendance.aggregate([
        {
          $match: {
            institute: instituteId,
            student: { $in: studentIds },
            date: { $gte: from, $lte: to }
          }
        },
        {
          $group: {
            _id: '$student',
            total: { $sum: 1 },
            present: {
              $sum: {
                $cond: [{ $in: ['$status', ['present', 'late']] }, 1, 0]
              }
            }
          }
        }
      ])
    ]);

    const partsMap = Object.fromEntries(
      quantity.map((q) => [q._id.toString(), q.value])
    );
    const pointsMap = Object.fromEntries(
      behaviour.map((b) => [b._id.toString(), b.points])
    );
    const attendanceMap = Object.fromEntries(
      attendance.map((a) => [a._id.toString(), a])
    );

    const isManager = ['super_admin', 'admin'].includes(req.user.role);
    const isTeacher = req.user.role === 'teacher';
    const myId = req.user._id.toString();

    /** اسم الفائز وصورته وحلقته — بلا رقم هاتف ولا معرّف لمن لا يراسله */
    const shape = (id, extra) => {
      const p = profile[id] || {};
      const shares = (p.groupIds || []).some((g) => myGroups.includes(g));
      const canMessage = id !== myId && (isManager || isTeacher || shares);
      return {
        id: canMessage ? id : undefined,
        name: p.name || '',
        avatar: p.avatar || null,
        groupName: (p.groupIds || [])
          .map((g) => groupNames[g])
          .filter(Boolean)[0] || '',
        canMessage,
        ...extra
      };
    };

    /** أفضل ثلاثة ضمن مجموعة معرّفات */
    const topThree = (ids, valueOf, extraOf, minValue = null) =>
      ids
        .map((id) => ({ id, value: valueOf(id) }))
        .filter((e) => e.value != null && (minValue == null || e.value > minValue))
        .sort((a, b) => b.value - a.value ||
          (profile[a.id]?.name || '').localeCompare(profile[b.id]?.name || '', 'ar'))
        .slice(0, 3)
        .map((e) => shape(e.id, extraOf(e.id, e.value)));

    const planById = Object.fromEntries(scored.map((s) => [s.id, s]));

    /** الفئات الثلاث لمجموعة طلاب بعينها */
    const categoriesFor = (ids) => ({
      // الحفظ: نسبة إنجاز الخطة الشهرية
      memorization: topThree(
        ids.filter((id) => planById[id]),
        (id) => planById[id].percent,
        (id) => ({
          value: planById[id].percent,
          unit: '%',
          detail: `${planById[id].achieved} من ${planById[id].target} ${planById[id].unit}`
        })
      ),
      // كمية الحفظ: عدد الأجزاء المُجازة
      quantity: topThree(
        ids,
        (id) => partsMap[id] ?? null,
        (id, v) => ({ value: v, unit: 'جزء', detail: `${v} جزءاً هذا الشهر` }),
        0
      ),
      // السلوك والانضباط: نقاط السلوك، ونسبة الحضور تفسّرها
      behaviour: topThree(
        ids,
        (id) => pointsMap[id] ?? null,
        (id, v) => {
          const a = attendanceMap[id];
          const rate = a && a.total
            ? Math.round((a.present / a.total) * 100)
            : null;
          return {
            value: v,
            unit: 'نقطة',
            detail: rate == null ? `${v} نقطة` : `${v} نقطة • حضور ${rate}%`
          };
        },
        0
      )
    });

    const allIds = Object.keys(profile);
    const circleIds = myGroupId
      ? allIds.filter((id) => (profile[id]?.groupIds || []).includes(myGroupId))
      : [];

    res.status(200).json({
      success: true,
      data: {
        month: from,
        institute: categoriesFor(allIds),
        // حلقة صاحب الطلب وحدها — لا بقية الحلقات
        circle: myGroupId
          ? { groupId: myGroupId, groupName: groupNames[myGroupId] || '',
              ...categoriesFor(circleIds) }
          : null,
        // شفافية: كم طالباً لا خطة شهرية له فلم يدخل تقييم الحفظ
        scoredCount: scored.length,
        withoutPlan
      }
    });
  } catch (error) {
    logger.error('Error in getMonthlyAwards:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جوائز الشهر' });
  }
};

// @desc    كشف لقاءات الطالب بين تاريخين — علاماته وما طُلب منه
// @route   GET /api/reports/students/:id/log?from=&to=
// @access  Private (الطالب نفسه، ووليّه، وشيخه، وإدارة الدار)
//
// «كيف كان ابني في رمضان؟» و«ماذا طُلب منه يوم كذا؟» سؤالان لا يجيب
// عنهما منحنىً عام. هنا كشفٌ بالمدى: لكل يومٍ علامتاه وما سمّعه وما
// طُلب منه للقاء التالي — يقرؤه الطالب ووليّه كما يقرؤه الشيخ.
exports.getStudentLog = async (req, res) => {
  try {
    const studentId = req.params.id;

    // عضويّة الدار أولاً: canViewStudent تُرجع «الكلّ» للمدير والمشرف بلا
    // نظرٍ إلى دارهما، والعضو قد ينتسب لدارين — فبدونها يقرأ مشرفُ دارٍ
    // كشفَ طالبٍ في دارٍ أخرى
    const member = await User.exists({
      _id: studentId,
      ...User.memberQuery(req.user.institute)
    });
    if (!member) {
      return res.status(404).json({
        success: false,
        message: 'العضو غير موجود في الدار'
      });
    }

    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({
        success: false,
        message: 'لا تملك صلاحية عرض هذا التقرير'
      });
    }

    // المدى: الشهر المنصرم افتراضاً، وتاريخ النهاية يشمل يومه كاملاً
    const now = new Date();
    const from = req.query.from ? new Date(req.query.from) : new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    const to = req.query.to ? new Date(req.query.to) : now;
    if (isNaN(from.getTime()) || isNaN(to.getTime())) {
      return res.status(400).json({ success: false, message: 'تاريخ غير صحيح' });
    }
    if (from > to) {
      return res.status(400).json({
        success: false,
        message: 'تاريخ البداية يجب أن يسبق تاريخ النهاية'
      });
    }
    const toEnd = new Date(to);
    toEnd.setUTCHours(23, 59, 59, 999);

    const [sessions, recitations] = await Promise.all([
      Attendance.find({
        student: studentId,
        // حصانةٌ ثانية: لا تُقرأ لقاءات دارٍ أخرى ولو نفذ أحدٌ من الأولى
        institute: req.user.institute,
        date: { $gte: from, $lte: toEnd }
      })
        .select('date status session nextAssignment rating notes')
        .sort({ date: 1 })
        .lean(),
      Recitation.find({
        student: studentId,
        institute: req.user.institute,
        scheduledDate: { $gte: from, $lte: toEnd },
        status: { $in: ['completed', 'failed'] }
      })
        .select('scheduledDate kind parts passages reviewRange result')
        .sort({ scheduledDate: 1 })
        .lean()
    ]);

    const days = sessions.map((s) => ({
      date: s.date,
      status: s.status,
      attended: s.status === 'present' || s.status === 'late',
      rating: s.rating ?? null,
      memorization: {
        amount: s.session?.memorization?.amount || '',
        grade: s.session?.memorization?.grade ?? null,
        errors: s.session?.memorization?.errors || null
      },
      review: {
        amount: s.session?.review?.amount || '',
        grade: s.session?.review?.grade ?? null,
        errors: s.session?.review?.errors || null
      },
      nextAssignment: {
        memorization: s.nextAssignment?.memorization || '',
        review: s.nextAssignment?.review || ''
      },
      notes: s.notes || ''
    }));

    const graded = days.filter((d) => d.memorization.grade != null);
    const gradedReview = days.filter((d) => d.review.grade != null);
    const average = (list, key) => list.length === 0
      ? null
      : Number((list.reduce((a, d) => a + d[key].grade, 0) / list.length).toFixed(1));

    res.status(200).json({
      success: true,
      data: {
        from,
        to: toEnd,
        days,
        // جلسات التسميع المسجّلة في المدى نفسه (خارج كشف الحلقة)
        recitations: recitations.map((r) => ({
          date: r.scheduledDate,
          kind: r.kind,
          label: sessionContentLabel(r),
          passed: r.result?.passed ?? null,
          score: r.result?.score ?? null,
          grade: r.result?.grade || null,
          errors: r.result?.errors || null
        })),
        summary: {
          sessions: days.length,
          attended: days.filter((d) => d.attended).length,
          absences: days.filter((d) => !d.attended).length,
          memorizationAverage: average(graded, 'memorization'),
          reviewAverage: average(gradedReview, 'review')
        }
      }
    });
  } catch (error) {
    logger.error('Error in getStudentLog:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الكشف' });
  }
};

/**
 * شهادة آخر الفصل — كشهادة المدرسة.
 *
 * الشهادات في التطبيق كانت على الإنجاز وحده: جزءٌ سُمِّع فشهادة، وخمسةٌ
 * سُردت فدرع. وليس فيها ما يُعطى **كلَّ** طالبٍ آخر الفصل يحمله إلى
 * بيته: حضورُه وغيابُه وعلاماتُ لقاءاته وما أنجزه حفظاً ومراجعة، باسمه
 * الرباعي واسم الدار وختمها.
 *
 * وهي محسوبةٌ لا مخزَّنة: لا وثيقةَ تُنشأ ولا رقمَ يُحجز — الشهادة صورةُ
 * سجلٍّ قائم، فمتى صُحِّحت علامةٌ في الدفتر صُحِّحت فيها.
 */
// @desc    شهادة الطالب آخر الفصل: حضوره وعلاماته وما أنجزه
// @route   GET /api/reports/students/:id/term-certificate?groupId=&from=&to=
// @access  Private (الطالب نفسه، ووليّه، وشيخه، وإدارة الدار)
exports.getTermCertificate = async (req, res) => {
  try {
    const studentId = req.params.id;

    // عضويّة الدار أولاً — كما في الكشف: المشرف يرى «الكلّ» بلا نظرٍ
    // إلى داره، والعضو قد ينتسب لدارين
    // بلا lean: نقرأ حلقاته بـ groupIdsFor لا بقراءة العضويات بيدنا —
    // الحقلان (group وgroups) يُقرآن معاً هناك، والسجلات القديمة تحمل
    // الأول وحده
    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute)
    }).select('name memberships');
    if (!student) {
      return res.status(404).json({
        success: false,
        message: 'العضو غير موجود في الدار'
      });
    }
    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({
        success: false,
        message: 'لا تملك صلاحية عرض هذه الشهادة'
      });
    }

    // حلقته: المطلوبة إن حُدّدت، وإلا أُولى حلقاته
    const myGroups = student.groupIdsFor(req.user.institute);

    const wanted = req.query.groupId;
    if (wanted && !myGroups.includes(wanted)) {
      return res.status(404).json({
        success: false,
        message: 'الطالب ليس في هذه الحلقة'
      });
    }
    const group = await Group.findOne({
      _id: wanted || { $in: myGroups },
      institute: req.user.institute
    })
      .select('name teacher term')
      .populate('teacher', 'name')
      .lean();

    /**
     * مدى الفصل: ما طُلب، **فتواريخ خطة الحلقة**، فتواريخ فصل الحلقة،
     * فآخر ستة أشهر.
     *
     * وكانت الخطة غائبةً عن هذا الترتيب، فتُقرأ تواريخُ الفصل وحدها.
     * وهما مدَيان يعيشان معاً ولا شيءَ يوفّق بينهما: تُعدَّل الخطةُ
     * فيبقى الفصل، فتقرأ الشهادةُ مدىً غيرَ الذي يعمل عليه الطالب.
     * والخطةُ أولى: هي التي تُسنَد إليه، ومنها جدولُ لقاءاته.
     */
    const termPlan = group
      ? await StudyPlan.findOne({
          institute: req.user.institute,
          scope: 'group',
          group: group._id,
          period: 'term',
          isActive: true,
          startDate: { $ne: null },
          endDate: { $ne: null }
        }).select('startDate endDate').sort({ createdAt: -1 }).lean()
      : null;

    const now = new Date();
    const halfYearAgo = new Date(now.getTime() - 182 * 24 * 3600 * 1000);
    const from = req.query.from
      ? new Date(req.query.from)
      : (termPlan?.startDate || group?.term?.startDate || halfYearAgo);
    const to = req.query.to
      ? new Date(req.query.to)
      : (termPlan?.endDate || group?.term?.endDate || now);
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || from > to) {
      return res.status(400).json({ success: false, message: 'مدى غير صحيح' });
    }
    /**
     * آخرُ اللحظة في اليوم الأخير — **للاستعلام وحده.**
     *
     * وكان هو نفسُه ما تعرضه الشهادة، فتُقرأ `23:59:59.999Z` في توقيتٍ
     * شرقيَّ غرينتش فتصير فجرَ اليوم التالي: فصلٌ ينتهي في ١٥ أيلول
     * تقول الشهادةُ إنه ينتهي في ١٦. فيُفصَل الحدّان: هذا يستعلم،
     * و`to` أعلاه هو ما يُعرَض.
     */
    const toEnd = new Date(to);
    toEnd.setUTCHours(23, 59, 59, 999);

    const [institute, sessions, progresses] = await Promise.all([
      Institute.findById(req.user.institute).select('name logo').lean(),
      Attendance.find({
        student: studentId,
        institute: req.user.institute,
        ...(group ? { group: group._id } : {}),
        date: { $gte: from, $lte: toEnd }
      })
        .select('date status session')
        .sort({ date: 1 })
        .lean(),
      // الصفحات المنجزة تُقرأ من جدول الخطة لا من نصّ المقدار: الشيخ
      // يكتب «صفحة» و«صفحتين» و«٣ صفحات» فلا يُجمع نصٌّ حرّ
      PlanProgress.find({
        student: studentId,
        institute: req.user.institute
      }).select('track items').lean()
    ]);

    const meetings = sessions.map((s) => ({
      date: s.date,
      status: s.status,
      attended: s.status === 'present' || s.status === 'late',
      memorization: {
        amount: s.session?.memorization?.amount || '',
        grade: s.session?.memorization?.grade ?? null
      },
      review: {
        amount: s.session?.review?.amount || '',
        grade: s.session?.review?.grade ?? null
      }
    }));

    const average = (list) => list.length === 0
      ? null
      : Number((list.reduce((a, g) => a + g, 0) / list.length).toFixed(1));
    const memGrades = meetings
      .map((m) => m.memorization.grade).filter((g) => g != null);
    const revGrades = meetings
      .map((m) => m.review.grade).filter((g) => g != null);

    // ما أُنجز في المدى: الجديدُ من مسار الحفظ، والمعادُ من مسار
    // المراجعة ومن اختبارات التثبيت (وهي مراجعةٌ في حقيقتها)
    const inRange = (item) => {
      if (item.status !== 'done') return false;
      if (!item.doneAt) return true;
      const at = new Date(item.doneAt);
      return at >= from && at <= toEnd;
    };
    /**
     * **وما في الشهادة مادّةٌ لا تكرار**، ويُقاس بمكياله لا بطرح طرفيه.
     *
     * وكان يُطرَح الطرفانِ ويُجمَع الحاصل، فعُدّ في الشهادة عيبان:
     *
     * **الأوّل: مكيالٌ واحدٌ للمكاييل الثلاثة.** لقاءُ نصفِ صفحةٍ طرفاه
     * صفحةٌ واحدة، فيُحسَب صفحةً كاملة — ضِعفَ ما فيه؛ ومن قُسّمت خطتُه
     * بالآيات تُحسَب له آياتُ الصفحة الواحدة صفحةً تامّة. فتخرج ورقةٌ
     * تُسلَّم لأهل الطالب تقول ضِعفَ ما حفظ ابنُهم.
     *
     * **والثاني: الجمعُ يَعُدّ المادّةَ بعدد ما مُرَّ عليها.** ومدى
     * التسميع في الجدول المدَويّ يشمل ما تراكم في الكتلة، فصفحةُ الكتلة
     * الأولى تُعَدّ في كلّ لقاءٍ من لقاءاتها؛ ومسارُ المراجعة يعيد على
     * المحفوظ مرّةً بعد مرّة. فمن راجع عشرين صفحةً ثلاثاً كانت شهادتُه
     * تقول ستّين.
     *
     * فتُجمَع المدَياتُ ثمّ تُدمَج ثمّ تُقاس (`pagesOfSpans`): يُقال ما
     * حفظ الطالبُ من كتاب الله وما راجع، لا كم مرّةً جلس إليه.
     */
    const memSpans = [];
    const revSpans = [];
    for (const p of progresses) {
      for (const item of p.items || []) {
        if (!inRange(item)) continue;
        if (p.track === 'memorize' && item.type === 'new') {
          // الجديد وحده: مدى التسميع يشمل ما تراكم قبله في الكتلة
          const span = spanOf(item, { newOnly: true });
          if (span) memSpans.push(span);
        } else {
          const span = spanOf(item);
          if (span) revSpans.push(span);
        }
      }
    }
    const pagesMemorized = pagesOfSpans(memSpans);
    const pagesReviewed = pagesOfSpans(revSpans);

    res.status(200).json({
      success: true,
      data: {
        student: { id: student._id, name: student.name },
        institute: {
          name: institute?.name || '',
          // الختم: شعار الدار — تطبعه الشهادة كما يُطبع ختم المدرسة
          logo: institute?.logo || null
        },
        group: group
          ? {
              id: group._id,
              name: group.name,
              teacherName: group.teacher?.name || '',
              term: group.term || null
            }
          : null,
        term: {
          from,
          // اليومُ الأخير كما هو، لا آخرُ لحظةٍ فيه — فتلك تُقرأ يوماً
          // زائداً شرقَ غرينتش
          to,
          // انقضى الفصل؟ الشهادة تُعرض للطالب ووليّه عند انقضائه
          ended: toEnd <= now,
          // ومن أين جاء هذا المدى — فيُعرف أنّ الشهادة تتبع الخطة
          source: req.query.from || req.query.to
            ? 'custom'
            : (termPlan ? 'plan' : (group?.term?.startDate ? 'group' : 'default'))
        },
        meetings,
        summary: {
          meetings: meetings.length,
          attended: meetings.filter((m) => m.attended).length,
          absences: meetings.filter((m) => m.status === 'absent').length,
          excused: meetings.filter((m) => m.status === 'excused').length,
          late: meetings.filter((m) => m.status === 'late').length,
          memorizationAverage: average(memGrades),
          reviewAverage: average(revGrades),
          pagesMemorized,
          pagesReviewed
        }
      }
    });
  } catch (error) {
    logger.error('Error in getTermCertificate:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الشهادة' });
  }
};
