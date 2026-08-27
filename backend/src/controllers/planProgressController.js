const mongoose = require('mongoose');
const StudyPlan = require('../models/StudyPlan');
const PlanProgress = require('../models/PlanProgress');
const Group = require('../models/Group');
const User = require('../models/User');
const Recitation = require('../models/Recitation');
const logger = require('../utils/logger');
const { canViewStudent } = require('../utils/studentScope');
const {
  generateSchedule,
  partOfPage,
  partLastPage
} = require('../utils/planSchedule');

const TRACKS = ['memorize', 'review'];

/**
 * من يملك تعديل جدول طالب؟
 *
 * المدير والمشرف في كل الدار، والشيخ في حلقاته — وهو المقصود بقولهم
 * «للشيخ القدرة أن يعدّل الكمية»: من يجلس معه في اللقاء هو أعلم الناس
 * بما يطيقه، فلا يُحال على الإدارة في كل تعديل.
 */
const canEdit = async (user, progress) => {
  if (['super_admin', 'admin'].includes(user.role)) return true;
  if (user.role !== 'teacher') return false;
  const taught = await Group.find({
    institute: user.institute,
    teacher: user._id
  }).select('_id').lean();
  const ids = taught.map((g) => g._id.toString());
  if (progress.group && ids.includes(progress.group.toString())) return true;
  // الجدول قد يكون بلا حلقة (خطّة فردية) — فيُنظر إلى انتساب الطالب
  const student = await User.findById(progress.student).select('memberships groups');
  if (!student) return false;
  const enrolled = student.groupIdsFor
    ? student.groupIdsFor(user.institute)
    : [];
  return enrolled.some((g) => ids.includes(g.toString()));
};

/**
 * آخر صفحةٍ أتمّها الطالب — منها يبدأ جدوله إن اختِيرت البداية «من موضعه».
 *
 * سجلّ التسميع كان بالأجزاء وحدها قبل هذه الميزة، فنقرأ الاثنين: مدى
 * الصفحات إن وُجد (تسميعُ الجدول)، وإلا آخر جزءٍ أُتمّ نأخذ آخر صفحةٍ
 * فيه. وبلا هذا كان من له تاريخٌ في الدار يُستأنف جدولُه من أوّل
 * المصحف كأنه لم يحفظ شيئاً.
 */
const lastPageFor = async (institute, studentId) => {
  const done = await Recitation.find({
    institute,
    student: studentId,
    status: 'completed'
  }).select('pageTo parts result').lean();

  let last = 0;
  for (const r of done) {
    const p = Number(r.pageTo);
    if (Number.isInteger(p) && p >= 1 && p <= 604) last = Math.max(last, p);
    // الجزء لا يُعدّ محفوظاً إلا إن نجح فيه
    if (r.result?.passed === false) continue;
    for (const part of r.parts || []) {
      const n = Number(part?.partNumber);
      if (Number.isInteger(n) && n >= 1 && n <= 30) {
        last = Math.max(last, partLastPage(n));
      }
    }
  }
  return last > 0 ? last : null;
};

/** بناء إعدادات التوليد لطالبٍ بعينه من إعدادات المسار */
const configFor = async (plan, track, studentId) => {
  const cfg = (plan.tracks && plan.tracks[track]) || {};
  if (!cfg.enabled) return null;

  const out = {
    unit: cfg.unit || 'page',
    from: cfg.from,
    to: cfg.to,
    pagesPerMeeting: cfg.pagesPerMeeting || 1,
    testsPerPart: cfg.testsPerPart == null ? 4 : cfg.testsPerPart,
    meetings: cfg.meetings || null
  };

  // «من موضع كل طالب»: يُستأنف من بعد آخر ما أتمّه، فمن دخل متأخراً لا
  // يُرمى في وسط الجدول ولا يُعاد إلى ما حفظه
  if (cfg.startFrom === 'student') {
    const last = await lastPageFor(plan.institute, studentId);
    if (last && last < 604) {
      out.unit = 'page';
      out.from = last + 1;
      // المدى الأعلى يبقى كما وضعته الخطة (بالصفحات)
      if (cfg.unit === 'part') {
        out.to = partLastPage(Math.min(30, Math.max(1, Number(cfg.to) || 30)));
      }
      if (out.from > out.to) return null;
    }
  }
  return out;
};

// @desc    معاينة جدول قبل إسناده — لا تُكتب شيئاً
// @route   POST /api/plan-progress/preview
// @access  Private (super_admin, admin, teacher)
exports.previewSchedule = async (req, res) => {
  try {
    const b = req.body || {};
    const result = generateSchedule({
      unit: b.unit === 'part' ? 'part' : 'page',
      from: Number(b.from),
      to: Number(b.to),
      pagesPerMeeting: Number(b.pagesPerMeeting) || 1,
      testsPerPart: b.testsPerPart == null ? 4 : Number(b.testsPerPart),
      meetings: b.meetings ? Number(b.meetings) : null
    });
    if (result.items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'راجع المدى والكمية — الكمية صفحاتٌ صحيحة (١ فأكثر)'
      });
    }
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    logger.error('Error in previewSchedule:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في توليد الجدول' });
  }
};

// @desc    إسناد جدول الخطة إلى طالب أو إلى طلاب حلقة
// @route   POST /api/plan-progress/assign
// @access  Private (super_admin, admin, teacher)
exports.assignPlan = async (req, res) => {
  try {
    const { planId, studentIds, groupId } = req.body;
    const plan = await StudyPlan.findOne({
      _id: planId,
      institute: req.user.institute
    });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'الخطة غير موجودة' });
    }

    // الشيخ يُسند لطلاب حلقاته وحدهم
    let targets = [];
    if (Array.isArray(studentIds) && studentIds.length) {
      targets = studentIds.map((s) => s.toString());
    } else if (groupId) {
      const group = await Group.findOne({
        _id: groupId,
        institute: req.user.institute
      }).select('_id teacher').lean();
      if (!group) {
        return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
      }
      // inGroupQuery لا استعلامٌ مكتوبٌ بيد: الانتساب مكتوبٌ في حقلين
      // (`group` القديم و`groups` الجديد) داخل عضوية الدار نفسها، وقراءتهما
      // خارج $elemMatch تُطابق عضويةَ دارٍ أخرى
      const inGroup = await User.find(
        User.inGroupQuery(req.user.institute, group._id, ['student'])
      ).select('_id').lean();
      targets = inGroup.map((u) => u._id.toString());
    }
    if (targets.length === 0) {
      return res.status(400).json({ success: false, message: 'حدد طالباً واحداً على الأقل' });
    }

    if (req.user.role === 'teacher') {
      const taught = await Group.find({
        institute: req.user.institute,
        teacher: req.user._id
      }).select('_id').lean();
      const ids = taught.map((g) => g._id.toString());
      const students = await User.find({ _id: { $in: targets } })
        .select('memberships groups');
      const outside = students.filter((s) => {
        const enrolled = s.groupIdsFor
          ? s.groupIdsFor(req.user.institute)
          : [];
        return !enrolled.some((g) => ids.includes(g.toString()));
      });
      if (outside.length) {
        return res.status(403).json({
          success: false,
          message: 'بعض من اخترتهم خارج حلقاتك'
        });
      }
    }

    const created = [];
    const skipped = [];
    for (const track of TRACKS) {
      for (const studentId of targets) {
        const cfg = await configFor(plan, track, studentId);
        if (!cfg) continue;
        const { items } = generateSchedule(cfg);
        if (items.length === 0) {
          skipped.push({ studentId, track, reason: 'مدى غير صالح' });
          continue;
        }
        // إعادة الإسناد لا تدهس جدولاً جارياً: من له جدولٌ يُترك،
        // ولإعادة توليده مسارُه الخاص (regenerate) الذي يحفظ ما نُفّذ
        const exists = await PlanProgress.findOne({
          plan: plan._id, student: studentId, track
        }).select('_id').lean();
        if (exists) {
          skipped.push({ studentId, track, reason: 'له جدولٌ أصلاً' });
          continue;
        }
        try {
          const doc = await PlanProgress.create({
            institute: req.user.institute,
            plan: plan._id,
            student: studentId,
            track,
            group: groupId || plan.group || null,
            startDate: plan.startDate || null,
            endDate: plan.endDate || null,
            config: cfg,
            items,
            createdBy: req.user._id
          });
          created.push(doc._id);
        } catch (error) {
          // الفحص أعلاه ليس ذرّياً مع الإنشاء: إسنادان متزامنان يجتازانه
          // معاً فيسقط أحدهما على الفهرس المانع للتكرار. وهو ليس خطأً
          // يُفشل الإسناد كلَّه — للطالب جدولُه، وذاك هو المقصود.
          if (error.code === 11000) {
            skipped.push({ studentId, track, reason: 'له جدولٌ أصلاً' });
            continue;
          }
          throw error;
        }
      }
    }

    if (created.length === 0 && skipped.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'لا مسار مُفعَّل في هذه الخطة — فعّل الحفظ أو المراجعة'
      });
    }

    res.status(201).json({
      success: true,
      message: `أُسند ${created.length} جدولاً`,
      data: { created: created.length, skipped }
    });
  } catch (error) {
    logger.error('Error in assignPlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إسناد الخطة' });
  }
};

// @desc    جداول طالب (أو جداولي)
// @route   GET /api/plan-progress/student/:id
// @access  Private
exports.getStudentProgress = async (req, res) => {
  try {
    const studentId = req.params.id;
    // النطاق لا الدور: فحصُ الدور وحده يجعل كلَّ شيخٍ في الدار يقرأ
    // جدول كل طالب وعلاماته وملاحظاته — وهو ما تمنعه بقيّة الشاشات
    // بـcanViewStudent، فيلزم أن تُمنعه هذه أيضاً
    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرّح' });
    }

    // بلا lean: `pace` دالّةٌ على الوثيقة تُسقطها lean، وجلبُ المجموعة
    // مرتين ليُحسب ما تحسبه واحدة عبثٌ في طلبٍ يتكرّر مع كل تسميع
    const docs = await PlanProgress.find({
      institute: req.user.institute,
      student: studentId,
      isActive: true
    }).populate('plan', 'title period scope');

    res.status(200).json({
      success: true,
      data: docs.map((d) => ({ ...d.toObject(), pace: d.pace() }))
    });
  } catch (error) {
    logger.error('Error in getStudentProgress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الجدول' });
  }
};

// @desc    لقاء اليوم لطالب — ما يُعرَض على الشيخ في شاشة التسميع
// @route   GET /api/plan-progress/next/:studentId
// @access  Private (super_admin, admin, teacher)
exports.getNextItems = async (req, res) => {
  try {
    // المسار مقصورٌ على الأدوار في الموجّه، والنطاق يُفحص هنا: شيخُ
    // حلقةٍ لا يرى مادّة طلاب غيره ولا سرعتهم
    if (!(await canViewStudent(req, req.params.studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرّح' });
    }
    const docs = await PlanProgress.find({
      institute: req.user.institute,
      student: req.params.studentId,
      isActive: true
    }).populate('plan', 'title');

    const out = docs
      .map((d) => {
        const item = d.nextItem();
        if (!item) return null;
        return {
          progressId: d._id,
          track: d.track,
          planTitle: d.plan?.title || '',
          item: item.toObject(),
          pace: d.pace()
        };
      })
      .filter(Boolean);

    res.status(200).json({ success: true, data: out });
  } catch (error) {
    logger.error('Error in getNextItems:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب لقاء اليوم' });
  }
};

// @desc    تعديل لقاء: مداه أو حاله أو علامته
// @route   PATCH /api/plan-progress/:id/items/:index
// @access  Private (super_admin, admin, teacher لحلقاته)
//
// هذا هو باب التعديل الذي شدّدت عليه الدار: الشيخ يرفع الكمية أو
// يخفضها، ويسجّل الغياب، ويضع العلامة — كلٌّ على حدة.
exports.updateItem = async (req, res) => {
  try {
    const progress = await PlanProgress.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!progress) {
      return res.status(404).json({ success: false, message: 'الجدول غير موجود' });
    }
    if (!(await canEdit(req.user, progress))) {
      return res.status(403).json({ success: false, message: 'يعدّل الجدولَ شيخُ الحلقة أو إدارة الدار' });
    }

    const idx = Number(req.params.index);
    const item = progress.items.find((i) => i.index === idx);
    if (!item) {
      return res.status(404).json({ success: false, message: 'اللقاء غير موجود' });
    }

    const b = req.body || {};
    let touchedRange = false;

    if (b.fromPage !== undefined || b.toPage !== undefined) {
      const from = Number(b.fromPage ?? item.fromPage);
      const to = Number(b.toPage ?? item.toPage);
      if (!Number.isInteger(from) || !Number.isInteger(to) ||
          from < 1 || to > 604 || from > to) {
        return res.status(400).json({
          success: false,
          message: 'المدى غير صحيح — من ١ إلى ٦٠٤ والبداية قبل النهاية'
        });
      }
      item.fromPage = from;
      item.toPage = to;
      item.pages = to - from + 1;
      item.part = partOfPage(to);
      if (item.type === 'new') {
        // الجديد لا يتجاوز المدى المعروض
        item.newFromPage = Math.max(from, Math.min(item.newFromPage || from, to));
        item.newToPage = to;
      }
      touchedRange = true;
    }

    if (b.status !== undefined) {
      if (!['pending', 'done', 'absent'].includes(b.status)) {
        return res.status(400).json({ success: false, message: 'حالة غير معروفة' });
      }
      item.status = b.status;
      item.doneAt = b.status === 'pending' ? null : new Date();
      // الغياب لا علامة له — وتركُ علامةٍ سابقة عليه يخلط الحساب
      if (b.status !== 'done') item.score = null;
    }

    if (b.score !== undefined) {
      if (b.score === null || b.score === '') {
        item.score = null;
      } else {
        const s = Number(b.score);
        if (!Number.isFinite(s) || s < 0 || s > 100) {
          return res.status(400).json({ success: false, message: 'العلامة من صفر إلى مئة' });
        }
        item.score = Math.round(s * 100) / 100;
        if (item.status === 'pending') {
          item.status = 'done';
          item.doneAt = new Date();
        }
      }
    }

    if (b.note !== undefined) item.note = String(b.note).slice(0, 300);
    if (touchedRange) item.edited = true;

    await progress.save();
    res.status(200).json({
      success: true,
      message: 'تم الحفظ',
      data: { item: item.toObject(), pace: progress.pace() }
    });
  } catch (error) {
    logger.error('Error in updateItem:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حفظ اللقاء' });
  }
};

// @desc    إعادة توليد ما لم يُنفَّذ بسرعةٍ جديدة
// @route   POST /api/plan-progress/:id/regenerate
// @access  Private (super_admin, admin, teacher لحلقاته)
//
// ما جرى قد جرى: اللقاءات المنفَّذة والغيابات تبقى كما هي، ويُعاد بناء
// ما بقي وحده. وهذا ما يحتاجه الشيخ حين يتخلّف الطالب فيرفع الكمية
// ليُتمّ فصله في موعده.
exports.regenerate = async (req, res) => {
  try {
    const progress = await PlanProgress.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!progress) {
      return res.status(404).json({ success: false, message: 'الجدول غير موجود' });
    }
    if (!(await canEdit(req.user, progress))) {
      return res.status(403).json({ success: false, message: 'يعدّل الجدولَ شيخُ الحلقة أو إدارة الدار' });
    }

    const kept = progress.items.filter((i) => i.status !== 'pending');
    const pending = progress.items.filter((i) => i.status === 'pending');
    if (pending.length === 0) {
      return res.status(400).json({ success: false, message: 'لا لقاءات باقية لإعادة توليدها' });
    }

    // من أين يُستأنف: بعد آخر صفحةٍ جديدة نُفِّذت، وإلا من أول ما بقي
    const doneNew = kept.filter((i) => i.type === 'new' && i.status === 'done');
    const resumeFrom = doneNew.length
      ? Math.max(...doneNew.map((i) => i.newToPage || i.toPage)) + 1
      : Math.min(...pending.map((i) => i.newFromPage || i.fromPage));

    const old = progress.config || {};
    const cfg = {
      unit: 'page',
      from: resumeFrom,
      to: Number(req.body.to) || Number(old.toPage) || Number(old.to) || 604,
      pagesPerMeeting: Math.max(1, Math.trunc(Number(req.body.pagesPerMeeting) || old.pagesPerMeeting || 1)),
      testsPerPart: req.body.testsPerPart == null
        ? (old.testsPerPart == null ? 4 : old.testsPerPart)
        : Math.max(0, Math.trunc(Number(req.body.testsPerPart))),
      meetings: req.body.meetings ? Number(req.body.meetings) : null
    };

    // المدى الأعلى القديم كان قد يُدخَل بالجزء — نحوّله مرةً واحدة
    if (old.unit === 'part' && !req.body.to) {
      cfg.to = partLastPage(Math.min(30, Math.max(1, Number(old.to) || 30)));
    }
    if (cfg.from > cfg.to) {
      return res.status(400).json({ success: false, message: 'لا صفحات باقية في المدى' });
    }

    const { items } = generateSchedule(cfg);
    if (items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'راجع المدى والكمية — الكمية صفحاتٌ صحيحة (١ فأكثر)'
      });
    }

    // **الأرقام لا تُعاد أبداً**: التسميع المحجوز يُشير إلى لقائه برقمه
    // (`planItemIndex`)، فلو أُعيد ترقيم المحفوظ أو أُعطي رقمُ لقاءٍ
    // مطروحٍ للقاءٍ جديد، لخُتمت علامةُ جلسةٍ في لقاءٍ غير لقائها —
    // مدىً آخر وصفحاتٍ أخرى، بلا خطأ يظهر.
    //
    // فيُحتفظ للمنفَّذ بأرقامه كما هي، ويبدأ الجديد بعد أكبر رقمٍ
    // استُعمل قط. والفجوات في الترقيم مقصودة: أرقام اللقاءات المطروحة
    // تُترك خاليةً ولا تُملأ.
    const maxUsed = progress.items.reduce(
      (m, i) => (i.index > m ? i.index : m),
      0
    );
    progress.items = [
      ...kept.map((i) => i.toObject()),
      ...items.map((i) => ({ ...i, index: maxUsed + i.index }))
    ];
    progress.config = cfg;
    await progress.save();

    res.status(200).json({
      success: true,
      message: `أُعيد توليد ${items.length} لقاءً`,
      data: { items: progress.items, pace: progress.pace() }
    });
  } catch (error) {
    logger.error('Error in regenerate:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إعادة التوليد' });
  }
};

// @desc    حذف جدول (إيقافه)
// @route   DELETE /api/plan-progress/:id
// @access  Private (super_admin, admin)
exports.deleteProgress = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'معرف غير صحيح' });
    }
    const doc = await PlanProgress.findOneAndDelete({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'الجدول غير موجود' });
    }
    res.status(200).json({ success: true, message: 'تم حذف الجدول' });
  } catch (error) {
    logger.error('Error in deleteProgress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في الحذف' });
  }
};
