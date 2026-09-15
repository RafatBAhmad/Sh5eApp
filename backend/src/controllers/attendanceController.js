const Attendance = require('../models/Attendance');
const Group = require('../models/Group');
const Institute = require('../models/Institute');
const User = require('../models/User');
const logger = require('../utils/logger');
const { labelParts } = require('../utils/planLabel');
const { scoreFromErrors, cleanErrors, rulesOf } = require('../utils/grading');
const { notify } = require('../utils/notify');
const SessionExcuse = require('../models/SessionExcuse');
const PlanProgress = require('../models/PlanProgress');
const StudyPlan = require('../models/StudyPlan');
const { formatDateArabic } = require('../utils/dateFormat');
const { applySessionToPlans, sameDay } = require('../services/planAttendance');

// مقدار الحفظ/المراجعة وعلامته كما يرسلهما التطبيق — نص مقتضب وعلامة من 100.
//
// وللشيخ أن يرسل عدد الأخطاء بدل العلامة (فتحٌ وتعتّةٌ وتنبيه)، فتُحتسب
// العلامة بأوزان الدار. وما كتبه الشيخ بيده يبقى مقدَّماً على الاحتساب:
// قد يرى في الطالب ما لا يقع تحت العدّ.
const cleanPortion = (portion, rules) => {
  const errors = cleanErrors(portion?.errors);
  const computed = rules?.enabled === false
    ? null
    : scoreFromErrors(portion?.errors, rules);

  const explicit = portion?.grade === null || portion?.grade === undefined ||
    portion?.grade === ''
    ? null
    : Math.min(100, Math.max(0, Number(portion.grade)));

  return {
    amount: String(portion?.amount || '').trim().slice(0, 120),
    grade: explicit ?? (computed ? computed.score : null),
    ...(errors ? { errors } : {})
  };
};

const normalizeDate = (dateInput) => {
  const d = new Date(dateInput);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};


/**
 * إشعارات ما بعد تسجيل الحضور: الغياب، والعلامة الضعيفة.
 *
 * تصل الطالبَ ووليَّ أمره معاً إن كان له وليّ — فمن غاب قد لا يفتح
 * التطبيق أصلاً، ومن نزلت علامته أولى الناس بمعرفتها بيتُه.
 *
 * ويُقرأ الوليّ من `parentId` لا من دورٍ اسمه «ولي أمر»: الشيخ قد
 * يكون ولي أمر ابنه.
 */
const notifyAttendance = async ({ records, actor, group, rules, date }) => {
  const absentIds = records
    .filter((r) => r.status === 'absent')
    .map((r) => r.studentId);

  const limit = Number(rules?.lowScoreAlert);
  const alertOn = Number.isFinite(limit) && limit > 0;

  // العلامة الضعيفة: أدنى ما سُجّل في اللقاء من حفظٍ ومراجعة
  const weak = [];
  if (alertOn) {
    for (const r of records) {
      if (r.status === 'absent') continue;
      const grades = [r.memorization?.grade, r.review?.grade]
        .map((g) => (g === null || g === undefined || g === '' ? null : Number(g)))
        .filter((g) => Number.isFinite(g));
      if (grades.length === 0) continue;
      const lowest = Math.min(...grades);
      if (lowest < limit) weak.push({ studentId: r.studentId, score: lowest });
    }
  }

  const touched = [...new Set([...absentIds, ...weak.map((w) => w.studentId)])];
  if (touched.length === 0) return;

  const students = await User.find({ _id: { $in: touched } })
    .select('name parentId').lean();
  const byId = Object.fromEntries(students.map((s) => [s._id.toString(), s]));
  const dateStr = formatDateArabic(date);
  const groupName = group?.name || 'الحلقة';

  for (const id of absentIds) {
    const student = byId[id];
    if (!student) continue;
    await notify({
      recipient: id,
      sender: actor._id,
      type: 'attendance_alert',
      title: 'غياب عن اللقاء',
      message: `سُجِّل غيابك عن لقاء ${groupName} يوم ${dateStr}`,
      data: { groupId: group._id.toString() }
    });
    if (student.parentId) {
      await notify({
        recipient: student.parentId,
        sender: actor._id,
        type: 'attendance_alert',
        title: 'غياب ابنك/ابنتك',
        message: `${student.name} غاب عن لقاء ${groupName} يوم ${dateStr}`,
        data: { groupId: group._id.toString(), studentId: id }
      });
    }
  }

  for (const w of weak) {
    const student = byId[w.studentId];
    if (!student) continue;
    await notify({
      recipient: w.studentId,
      sender: actor._id,
      type: 'result_published',
      title: 'علامتك في اللقاء تحتاج مراجعة',
      message: `علامتك في لقاء ${groupName} يوم ${dateStr} كانت ${w.score} — راجع ما سمّعت`,
      data: { groupId: group._id.toString() }
    });
    if (student.parentId) {
      await notify({
        recipient: student.parentId,
        sender: actor._id,
        type: 'result_published',
        title: 'علامة ابنك/ابنتك في اللقاء',
        message: `علامة ${student.name} في لقاء ${groupName} يوم ${dateStr} كانت ${w.score}`,
        data: { groupId: group._id.toString(), studentId: w.studentId }
      });
    }
  }
};


// @desc    اعتذار طالبٍ عن لقاءٍ قبل وقوعه
// @route   POST /api/attendance/excuse
// @access  Private (الطالب عن نفسه، ووليُّ الأمر عن ابنه، والإدارة)
//
// إخبارٌ لا إذن: لا يُغيّر الحضور من تلقاء نفسه — الشيخ يراه عند
// التسجيل فيقرّر. فالدفتر يبقى بيده.
exports.submitExcuse = async (req, res) => {
  try {
    const { groupId, date, reason, note, studentId } = req.body;

    if (!SessionExcuse.REASONS.includes(reason)) {
      return res.status(400).json({ success: false, message: 'اختر سبب الاعتذار' });
    }
    // «سبب آخر» بلا تفصيل لا يقول شيئاً — والشيخ يقرأ ليقرّر
    if (reason === 'other' && !String(note || '').trim()) {
      return res.status(400).json({
        success: false,
        message: 'اكتب سبب الاعتذار'
      });
    }

    // عن نفسه إلا أن يكون وليَّ أمرٍ أو من الإدارة
    const target = studentId || req.user._id.toString();
    if (target !== req.user._id.toString()) {
      const isManager = ['super_admin', 'admin'].includes(req.user.role);
      const child = await User.findOne({
        _id: target,
        parentId: req.user._id
      }).select('_id').lean();
      if (!isManager && !child) {
        return res.status(403).json({
          success: false,
          message: 'تعتذر عن نفسك أو عن ابنك'
        });
      }
    }

    const group = await Group.findOne({
      _id: groupId,
      institute: req.user.institute
    }).select('_id name teacher').lean();
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    const day = normalizeDate(date);
    // الاعتذار عمّا مضى لا معنى له: الحضور سُجّل أو فات وقتُ تسجيله
    const today = normalizeDate(new Date());
    if (day < today) {
      return res.status(400).json({
        success: false,
        message: 'لا يُعتذر عن لقاءٍ مضى'
      });
    }

    const excuse = await SessionExcuse.findOneAndUpdate(
      { student: target, group: group._id, date: day },
      {
        $set: {
          institute: req.user.institute,
          reason,
          note: String(note || '').trim().slice(0, 300),
          submittedBy: req.user._id
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // الشيخ يُخبَر: هو من يعوّل على العدد ويرتّب اللقاء عليه
    const student = await User.findById(target).select('name').lean();
    if (group.teacher) {
      await notify({
        recipient: group.teacher,
        sender: req.user._id,
        type: 'attendance_alert',
        title: `اعتذار عن لقاء ${group.name}`,
        message: `${student?.name || 'طالب'} اعتذر عن لقاء `
          + `${formatDateArabic(day)} — ${SessionExcuse.reasonLabel(reason)}`
          + (excuse.note ? `: ${excuse.note}` : ''),
        data: { groupId: group._id.toString(), studentId: target }
      });
    }

    res.status(200).json({
      success: true,
      message: 'وصل اعتذارك إلى الشيخ',
      data: excuse
    });
  } catch (error) {
    logger.error('Error in submitExcuse:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إرسال الاعتذار' });
  }
};

// @desc    اعتذارات لقاءٍ — يقرؤها الشيخ عند تسجيل الحضور
// @route   GET /api/attendance/excuses?groupId=&date=
// @access  Private (super_admin, admin, teacher)
exports.getExcuses = async (req, res) => {
  try {
    const { groupId, date } = req.query;
    if (!groupId || !date) {
      return res.status(400).json({ success: false, message: 'حدد الحلقة والتاريخ' });
    }
    const group = await Group.findOne({
      _id: groupId,
      institute: req.user.institute
    }).select('_id teacher').lean();
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }
    if (req.user.role === 'teacher' &&
        group.teacher?.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'حلقتك أنت فقط' });
    }

    const excuses = await SessionExcuse.find({
      group: group._id,
      date: normalizeDate(date)
    }).populate('student', 'name').lean();

    res.status(200).json({
      success: true,
      data: excuses.map((e) => ({
        ...e,
        reasonLabel: SessionExcuse.reasonLabel(e.reason)
      }))
    });
  } catch (error) {
    logger.error('Error in getExcuses:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الاعتذارات' });
  }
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

    // قاعدة العلامات في هذه الدار — بها تُحتسب الأخطاء علاماتٍ
    const institute = await Institute.findById(req.user.institute)
      .select('gradingRules').lean();
    const rules = rulesOf(institute);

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
              // ما أنجزه في الجلسة: حفظ ومراجعة، لكلٍّ مقداره وعلامته
              session: {
                memorization: cleanPortion(r.memorization, rules),
                review: cleanPortion(r.review, rules)
              },
              // واجب الحلقة القادمة
              nextAssignment: {
                memorization:
                  String(r.nextMemorization || '').trim().slice(0, 120),
                review: String(r.nextReview || '').trim().slice(0, 120)
              },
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

    // إشعارا الغياب والعلامة الضعيفة — خارج المسار الحاسم وبأفضل جهد:
    // الحضور سُجّل فعلاً، فتعذّرُ إشعارٍ تابعٍ له لا يجوز أن يُفشله.
    notifyAttendance({
      records: records.filter((r) => validIds.has(r.studentId)),
      actor: req.user,
      group,
      rules,
      date: sessionDate
    }).catch((error) => {
      logger.error('Attendance notifications failed:', { error: error.message });
    });

    // ويمضي جدولُ الخطة بمضيّ الجلسة: من حضر وسمّع عُلّم لقاؤه منجزاً،
    // ومن غاب — أو حضر ولم يُسمّع مسارًا — عادت صفحاتُه إلى ما بقي من
    // لقاءات فقُسّمت عليها.
    //
    // ويُنتظَر خلافاً للإشعارات: الشيخ يحفظ الحضور ثم يفتح بطاقات
    // اللقاءات في الحال، فلو مضى الجدولُ بعد ردّ الخادم لرآها كما كانت
    // وظنّ أن شيئاً لم يقع. وتعثّرُه لا يُفشل الحضور — قد سُجّل فعلاً.
    try {
      await applySessionToPlans({
        institute: req.user.institute,
        date: sessionDate,
        // بالمقادير المُنقّاة لا الخام: العلامة قد تُحتسب من عدد
        // الأخطاء بأوزان الدار، فمن عدّ الأخطاء ولم يكتب رقماً كانت
        // علامتُه تصل السجلَّ ولا تصل بطاقةَ لقائه
        records: records
          .filter((r) => validIds.has(r.studentId))
          .map((r) => ({
            studentId: r.studentId,
            status: r.status,
            memorization: cleanPortion(r.memorization, rules),
            review: cleanPortion(r.review, rules)
          }))
      });
    } catch (error) {
      logger.error('Plan advance failed:', { error: error.message });
    }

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

/** ما يُعرَض من لقاءٍ في كشف الحضور */
const plannedItem = (item) => {
  if (!item) return null;
  // قراءةٌ واحدة للوصف: الكشفُ يبني هذا لكل طالبٍ في الحلقة مرّتين
  // (مقرَّرُ اليوم وواجبُ ما بعده)، فحسابُ السور مرّتين لكلٍّ عبثٌ
  const { label, surahs } = labelParts(item);
  return {
      index: item.index,
      type: item.type,
      fromPage: item.fromPage,
      toPage: item.toPage,
      newFromPage: item.newFromPage,
      newToPage: item.newToPage,
      pages: item.pages,
      part: item.part,
      testNumber: item.testNumber,
      // **ومعه اسمُ السورة.** كان المقدارُ يُكتب «الصفحة ٥٤٢» وحدها،
      // فيفتح الشيخُ الكشفَ ليُسجّل ولا يعرف ما يُسمَّع حتى يفتح المصحف.
      // وبطاقةُ اللقاء تقولها كاملةً منذ اليوم الأول — فاختلف الوصفان
      // على الشيء الواحد. ووصفُهما اليومَ واحدٌ في `planLabel`.
      label,
      surahs
  };
};

/**
 * مقرّرُ اليوم من الخطة لكل طالبٍ في الكشف، ومعه واجبُ ما بعده.
 *
 * ولقاءُ اليوم هو لقاءُ يومه إن كان قد سُجّل حضورُه قبلُ، وإلا فأوّلُ ما
 * لم يقع — كما في `planAttendance` سواءً بسواء، حتى لا يعرض الكشفُ
 * لقاءً ويُقدّم الحفظُ غيرَه.
 *
 * **وللطالب جداولُ لا جدول: فردية، وحلقة، ودار.** وكان يُقرأ منها
 * بمفتاحَي الطالب والمسار، فيدهس آخرُ ما جاء من قاعدة البيانات ما
 * قبله — **وأيُّها يظهر متروكٌ لترتيبٍ لا يضبطه أحد**. فيقرأ الشيخُ
 * مقرَّراً لا يدري من أيّ خطةٍ جاء، ويتبدّل بين فتحةٍ وأخرى بلا سبب.
 *
 * فتُرتَّب كما ترتّبها الخطةُ نفسُها في سجلّ الطالب: **الفردية تتقدّم
 * على الحلقة، والحلقةُ على الدار** — ويُسمّى ما وقع الاختيارُ عليه
 * باسمه، ويُخبَر أنّ له غيرَه.
 */
const PLAN_RANK = { student: 0, group: 1, institute: 2 };

async function plannedForStudents(institute, studentIds, date) {
  const docs = await PlanProgress.find({
    institute,
    student: { $in: studentIds },
    isActive: true
  }).select('student track items plan').lean();
  if (docs.length === 0) return {};

  // أسماءُ الخطط ومراتبُها — تُقرأ مرّةً لا مرّةً لكل جدول
  const plans = await StudyPlan.find({
    _id: { $in: [...new Set(docs.map((d) => String(d.plan)))] }
  }).select('title scope').lean();
  const planOf = Object.fromEntries(
    plans.map((p) => [String(p._id), p])
  );

  const out = {};
  for (const doc of docs) {
    const track = doc.track === 'review' ? 'review' : 'memorize';
    const items = doc.items || [];
    // `sameDay` نفسها التي يقيس بها التقديم — لئلّا يعرض الكشفُ لقاءً
    // ويُعلّم الحفظُ غيرَه لاختلافٍ في حساب اليوم
    let current = items.find((i) => sameDay(i.sessionDate, date));
    if (!current) current = items.find((i) => i.status === 'pending');
    if (!current) continue;
    const following = items.find(
      (i) => i.status === 'pending' && i.index > current.index
    );

    const plan = planOf[String(doc.plan)] || null;
    const rank = PLAN_RANK[plan?.scope] ?? 9;

    const key = doc.student.toString();
    if (!out[key]) out[key] = {};
    const held = out[key][track];
    // ومن سبق في المرتبة لا يُدهَس، ويُعَدّ له المزاحِمُ ليُخبَر به
    if (held && held.rank <= rank) {
      held.otherPlans = (held.otherPlans || 0) + 1;
      continue;
    }
    out[key][track] = {
      rank,
      // ويُنقَل ما أحصاه السابقُ من مزاحمين — فالمتقدّمُ يرث العدّ
      otherPlans: (held?.otherPlans || 0) + (held ? 1 : 0),
      planId: plan ? String(plan._id) : null,
      planTitle: plan?.title || '',
      due: plannedItem(current),
      next: plannedItem(following)
    };
  }
  return out;
}

/**
 * ويُفتَح للاختبار وحده: ترتيبُ الخطط حكمٌ يُختبَر، وسَوقُه عبر المسار
 * كلِّه يقتضي قاعدةَ بياناتٍ لِما هو حسابٌ خالص.
 */
exports.__plannedForStudents = plannedForStudents;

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

    const [students, existingRecords, excuses] = await Promise.all([
      // كل منتسبي الحلقة (قد ينتسب العضو لأكثر من حلقة)
      User.find(User.inGroupQuery(req.user.institute, groupId))
        .select('name avatar')
        .sort({ name: 1 })
        .lean(),
      Attendance.find({ group: groupId, date: sessionDate }).lean(),
      // اعتذارات اليوم — تُقرأ في الكشف نفسه لا في طلبٍ ثانٍ: الشيخ
      // يقرّر وهو ينظر في الأسماء، فلو لم يرها هنا لم يرها أصلاً
      SessionExcuse.find({ group: groupId, date: sessionDate })
        .select('student reason note').lean()
    ]);

    const recordMap = Object.fromEntries(
      existingRecords.map((r) => [r.student.toString(), r])
    );
    const excuseMap = Object.fromEntries(
      excuses.map((e) => [e.student.toString(), e])
    );

    // واجب الجلسة السابقة لكل طالب — ليراه الشيخ وهو يقيّم اليوم
    const previous = await Attendance.aggregate([
      {
        $match: {
          group: group._id,
          date: { $lt: sessionDate },
          // يكفي أن يكون أحد الواجبين محدَّداً — قد تكون الجلسة مراجعة فقط
          $or: [
            { 'nextAssignment.memorization': { $nin: ['', null] } },
            { 'nextAssignment.review': { $nin: ['', null] } }
          ]
        }
      },
      { $sort: { date: -1 } },
      {
        $group: {
          _id: '$student',
          date: { $first: '$date' },
          assignment: { $first: '$nextAssignment' }
        }
      }
    ]);
    const previousMap = Object.fromEntries(
      previous.map((p) => [p._id.toString(), p])
    );

    // ما تقوله الخطة إنه مستحقٌّ اليوم لكل طالب، وما يليه.
    //
    // يُقرأ في الكشف نفسه لا في طلبٍ لكل طالب: الشاشة تفتح على عشرين
    // اسماً، فعشرون طلباً تجعل التعبئة التلقائية أبطأ من الكتابة باليد.
    const planned = await plannedForStudents(
      req.user.institute,
      students.map((s) => s._id),
      sessionDate
    );

    const sheet = students.map((s) => {
      const record = recordMap[s._id.toString()];
      const last = previousMap[s._id.toString()];
      const excuse = excuseMap[s._id.toString()];
      return {
        // مقرّرُ اليوم من الخطة وواجبُ ما بعده — منه تُعبّأ الحقول
        // تلقائياً، ويبقى للشيخ أن يكتب غيره
        plan: planned[s._id.toString()] || null,
        student: s,
        // اعتذارُ الطالب إن قدّمه — إخبارٌ للشيخ لا حالةَ حضورٍ مسبقة
        excuse: excuse
          ? {
              reason: excuse.reason,
              reasonLabel: SessionExcuse.reasonLabel(excuse.reason),
              note: excuse.note || ''
            }
          : null,
        status: record?.status || null,
        notes: record?.notes || null,
        rating: record?.rating ?? null,
        memorization: record?.session?.memorization || { amount: '', grade: null },
        review: record?.session?.review || { amount: '', grade: null },
        nextMemorization: record?.nextAssignment?.memorization || '',
        nextReview: record?.nextAssignment?.review || '',
        // واجب الحلقة الماضية (للاسترشاد عند التقييم)
        dueFromLastSession: last
          ? {
              date: last.date,
              memorization: last.assignment?.memorization || '',
              review: last.assignment?.review || ''
            }
          : null
      };
    });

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

// @desc    واجب الحلقة القادمة للطالب الحالي (حفظ ومراجعة حدّدهما شيخه)
// @route   GET /api/attendance/my-assignment
// @access  Private (كل عضو — يخصّ نفسه)
exports.getMyAssignment = async (req, res) => {
  try {
    // الواجب يخصّ حلقاته الحالية: من ترك حلقة لا يبقى واجب شيخها السابق
    // معلّقاً في صفحته الرئيسية
    const myGroups = req.user.groupIdsFor(req.user.institute);
    if (!myGroups.length) {
      return res.status(200).json({ success: true, data: null });
    }

    const record = await Attendance.findOne({
      student: req.user._id,
      institute: req.user.institute,
      group: { $in: myGroups },
      $or: [
        { 'nextAssignment.memorization': { $nin: ['', null] } },
        { 'nextAssignment.review': { $nin: ['', null] } }
      ]
    })
      .sort({ date: -1 })
      .populate('group', 'name')
      .lean();

    if (!record) {
      return res.status(200).json({ success: true, data: null });
    }

    res.status(200).json({
      success: true,
      data: {
        date: record.date,
        groupName: record.group?.name || '',
        memorization: record.nextAssignment?.memorization || '',
        review: record.nextAssignment?.review || '',
        // ما أُنجز في الجلسة نفسها (للمقارنة)
        lastSession: {
          memorization: record.session?.memorization || { amount: '', grade: null },
          review: record.session?.review || { amount: '', grade: null },
          rating: record.rating ?? null
        }
      }
    });
  } catch (error) {
    logger.error('Error in getMyAssignment:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الواجب' });
  }
};
