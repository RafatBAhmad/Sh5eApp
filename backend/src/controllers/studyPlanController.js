const StudyPlan = require('../models/StudyPlan');
const User = require('../models/User');
const Institute = require('../models/Institute');
const Recitation = require('../models/Recitation');
const Group = require('../models/Group');
const logger = require('../utils/logger');
const { canViewStudent } = require('../utils/studentScope');

// تنقية حقول الخطة القادمة من العميل (نمنع تعيين institute/createdBy من الخارج)
const pickPlanFields = (body) => {
  const out = {};
  for (const f of ['title', 'period', 'scope', 'semesterKind', 'notes']) {
    if (body[f] !== undefined) out[f] = body[f];
  }
  if (body.targets !== undefined) {
    const t = body.targets || {};
    out.targets = {
      pages: t.pages != null && t.pages !== '' ? Number(t.pages) : null,
      parts: t.parts != null && t.parts !== '' ? Number(t.parts) : null,
      sessions: t.sessions != null && t.sessions !== '' ? Number(t.sessions) : null,
      surahs: Array.isArray(t.surahs)
        ? t.surahs.map((s) => String(s).trim()).filter(Boolean)
        : []
    };
  }
  // مسارا الجدول — كلٌّ يُنقّى حقلاً حقلاً ولا يُمرَّر كما جاء: العميل
  // لا يكتب في وثيقةٍ ما لم نسمّه نحن
  if (body.tracks !== undefined) {
    const num = (v, dflt = null) =>
      v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : dflt;
    const one = (t = {}) => ({
      enabled: !!t.enabled,
      unit: t.unit === 'part' ? 'part' : 'page',
      from: num(t.from),
      to: num(t.to),
      pagesPerMeeting: Math.max(1, Math.trunc(num(t.pagesPerMeeting, 1))),
      testsPerPart: Math.min(10, Math.max(0, Math.trunc(num(t.testsPerPart, 4)))),
      meetings: num(t.meetings),
      startFrom: t.startFrom === 'student' ? 'student' : 'plan'
    });
    const src = body.tracks || {};
    out.tracks = {
      memorize: one(src.memorize),
      review: one(src.review)
    };
  }
  for (const d of ['startDate', 'endDate']) {
    if (body[d] !== undefined) {
      out[d] = body[d] ? new Date(body[d]) : null;
    }
  }
  if (body.isActive !== undefined) out.isActive = !!body.isActive;
  return out;
};

// @desc    قائمة الخطط العامة للدار
// @route   GET /api/study-plans
// @access  Private (institute members — الطلاب يرون العامة أيضاً)
exports.listPlans = async (req, res) => {
  try {
    // scope=group&group=<id> لخطط حلقة بعينها، وإلا خطط الدار العامة
    const scope = req.query.scope === 'group' ? 'group' : 'institute';
    const filter = { institute: req.user.institute, scope };
    if (scope === 'group') {
      if (!req.query.group) {
        return res.status(400).json({
          success: false,
          message: 'حدد الحلقة (group) لعرض خططها'
        });
      }
      filter.group = req.query.group;
    }
    if (req.query.period) filter.period = req.query.period;
    if (req.query.active !== undefined) filter.isActive = req.query.active === 'true';

    const plans = await StudyPlan.find(filter)
      .sort({ period: 1, createdAt: -1 })
      .lean();

    res.status(200).json({ success: true, data: plans });
  } catch (error) {
    logger.error('Error in listPlans:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الخطط' });
  }
};

// @desc    إنشاء خطة (عامة أو فردية)
// @route   POST /api/study-plans
// @access  Private (super_admin, admin, teacher)
exports.createPlan = async (req, res) => {
  try {
    const fields = pickPlanFields(req.body);
    if (!fields.title || !fields.period) {
      return res.status(400).json({
        success: false,
        message: 'العنوان ونوع الخطة (أسبوعية/شهرية/فصلية) مطلوبان'
      });
    }

    // خطة فردية: يجب تحديد طالب يحق للمستخدم إدارته
    if (fields.scope === 'student') {
      const studentId = req.body.student;
      if (!studentId) {
        return res.status(400).json({
          success: false,
          message: 'حدد الطالب للخطة الفردية'
        });
      }
      const student = await User.findOne({
        _id: studentId,
        ...User.memberQuery(req.user.institute, 'student')
      }).select('_id');
      if (!student) {
        return res.status(404).json({ success: false, message: 'الطالب غير موجود في الدار' });
      }
      // الشيخ يخصّص لطلاب حلقاته فقط
      if (!(await canViewStudent(req, studentId))) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بهذا الطالب' });
      }
      fields.student = studentId;
      fields.semesterKind = 'any';
    } else if (fields.scope === 'group') {
      // خطة حلقة كاملة: يضعها شيخها أو إدارة الدار
      const groupId = req.body.group;
      if (!groupId) {
        return res.status(400).json({
          success: false,
          message: 'حدد الحلقة للخطة'
        });
      }
      const group = await Group.findOne({
        _id: groupId,
        institute: req.user.institute
      }).select('teacher');
      if (!group) {
        return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
      }
      if (req.user.role === 'teacher' &&
          group.teacher.toString() !== req.user._id.toString()) {
        return res.status(403).json({
          success: false,
          message: 'يمكنك وضع خطة لحلقتك أنت فقط'
        });
      }
      fields.group = groupId;
      fields.student = null;
      fields.semesterKind = 'any';
    } else {
      // الخطط العامة للمدير/المشرف فقط
      if (!['super_admin', 'admin'].includes(req.user.role)) {
        return res.status(403).json({
          success: false,
          message: 'الخطط العامة يديرها المدير أو المشرف'
        });
      }
      fields.student = null;
      fields.group = null;
    }

    if (fields.startDate && fields.endDate && fields.endDate <= fields.startDate) {
      return res.status(400).json({
        success: false,
        message: 'تاريخ النهاية يجب أن يكون بعد البداية'
      });
    }

    const plan = await StudyPlan.create({
      ...fields,
      institute: req.user.institute,
      createdBy: req.user._id
    });

    res.status(201).json({ success: true, message: 'تم إنشاء الخطة', data: plan });
  } catch (error) {
    logger.error('Error in createPlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء الخطة' });
  }
};

// @desc    تحديث خطة
// @route   PUT /api/study-plans/:id
// @access  Private (super_admin, admin, teacher لخطط طلابه)
exports.updatePlan = async (req, res) => {
  try {
    const plan = await StudyPlan.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'الخطة غير موجودة' });
    }

    // الشيخ لا يعدّل الخطط العامة، ويعدّل الفردية لطلابه فقط
    if (!['super_admin', 'admin'].includes(req.user.role)) {
      if (plan.scope !== 'student' || !plan.student) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك' });
      }
      if (!(await canViewStudent(req, plan.student))) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بهذا الطالب' });
      }
    }

    Object.assign(plan, pickPlanFields(req.body));
    if (plan.startDate && plan.endDate && plan.endDate <= plan.startDate) {
      return res.status(400).json({
        success: false,
        message: 'تاريخ النهاية يجب أن يكون بعد البداية'
      });
    }
    await plan.save();

    res.status(200).json({ success: true, message: 'تم تحديث الخطة', data: plan });
  } catch (error) {
    logger.error('Error in updatePlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الخطة' });
  }
};

// @desc    حذف خطة
// @route   DELETE /api/study-plans/:id
// @access  Private (super_admin, admin)
exports.deletePlan = async (req, res) => {
  try {
    const plan = await StudyPlan.findOneAndDelete({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'الخطة غير موجودة' });
    }
    res.status(200).json({ success: true, message: 'تم حذف الخطة' });
  } catch (error) {
    logger.error('Error in deletePlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الخطة' });
  }
};

// @desc    خطة طالب الفعّالة: الفردية إن وُجدت، وإلا العامة حسب نوع فصله
// @route   GET /api/study-plans/student/:id
// @access  Private (الإدارة/الشيخ لطلابه، الطالب لنفسه، ولي الأمر لأبنائه)
exports.getStudentPlan = async (req, res) => {
  try {
    const studentId = req.params.id;

    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك' });
    }

    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute, 'student')
    }).select('name memberships');
    if (!student) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود' });
    }

    // نوع فصل الطالب يُحدَّد بعدد أجزائه المُتقنة مقابل حدّ الدار
    const inst = await Institute.findById(req.user.institute)
      .select('semesterRules').lean();
    const threshold = inst?.semesterRules?.thresholdJuz ?? 15;

    const passed = await Recitation.aggregate([
      { $match: { student: student._id, status: 'completed' } },
      { $unwind: '$parts' },
      { $group: { _id: '$parts.partNumber' } },
      { $count: 'total' }
    ]);
    const juzMemorized = passed[0]?.total || 0;
    const semesterKind = juzMemorized >= threshold ? 'atOrAbove' : 'below';

    const studentGroup = student.membershipFor(req.user.institute)?.group || null;

    const [individual, groupPlans, general] = await Promise.all([
      StudyPlan.find({
        institute: req.user.institute,
        scope: 'student',
        student: studentId,
        isActive: true
      }).sort({ createdAt: -1 }).lean(),
      studentGroup
        ? StudyPlan.find({
            institute: req.user.institute,
            scope: 'group',
            group: studentGroup,
            isActive: true
          }).sort({ period: 1 }).lean()
        : Promise.resolve([]),
      StudyPlan.find({
        institute: req.user.institute,
        scope: 'institute',
        isActive: true,
        semesterKind: { $in: [semesterKind, 'any'] }
      }).sort({ period: 1 }).lean()
    ]);

    res.status(200).json({
      success: true,
      data: {
        student: { id: student._id, name: student.name },
        juzMemorized,
        threshold,
        semesterKind,
        // الأولوية: فردية ← حلقة ← دار
        effective: individual.length > 0
          ? 'individual'
          : (groupPlans.length > 0 ? 'group' : 'general'),
        individualPlans: individual,
        groupPlans,
        generalPlans: general
      }
    });
  } catch (error) {
    logger.error('Error in getStudentPlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب خطة الطالب' });
  }
};
