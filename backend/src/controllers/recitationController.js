const Recitation = require('../models/Recitation');
const User = require('../models/User');
const Certificate = require('../models/Certificate');
const Institute = require('../models/Institute');
const Group = require('../models/Group');
const { notify } = require('../utils/notify');
const { normalizeParts } = require('../utils/quran');
const { scoreFromErrors, cleanErrors, rulesOf } = require('../utils/grading');
const {
  sessionContentLabel,
  isReviewSession
} = require('../utils/sessionLabel');
const { issueShieldIfDue } = require('../services/shieldAward');
const withTransaction = require('../utils/withTransaction');
const logger = require('../utils/logger');

/**
 * Normalize a scheduled date to UTC midnight of the calendar day.
 * The time of day lives in `scheduledTime` (HH:MM, institute-local),
 * so the date is a pure calendar date — no timezone double conversion.
 */
const normalizeScheduledDate = (dateInput) => {
  const d = new Date(dateInput);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

const formatDateArabic = (date) => {
  return new Date(date).toLocaleDateString('ar-SA-u-ca-gregory', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'
  });
};

// Load a recitation scoped to the caller's institute (IDOR-safe)
const findScopedRecitation = (id, user) => {
  return Recitation.findOne({ _id: id, institute: user.institute });
};

const isManagerRole = (role) => ['super_admin', 'admin'].includes(role);

/**
 * من يجوز لهذا العضو أن يُسمِّع له أو يَسمع منه.
 *
 * التسميع لم يعد «شيخاً يسمع لطالب»: الطالب يسمّع لطالب، والطالب لشيخ،
 * والشيخ لشيخ — فأطراف الجلسة أعضاء لا أدوار. والنطاق كنطاق المراسلة:
 * الإدارة ترى كل الدار، وغيرها يرى أهل حلقاته وكلَّ مشايخ الدار وإدارتها.
 *
 * @returns {Promise<mongoose.Query>} استعلام أعضاء (بلا المستخدم نفسه)
 */
const partnerQuery = async (user) => {
  const institute = user.institute;
  if (isManagerRole(user.role)) {
    return { ...User.memberQuery(institute), _id: { $ne: user._id } };
  }

  // حلقات الشيخ التي يُشرف عليها لا تُذكر في عضويته — إنشاء الحلقة
  // يضع معرّفه في الحلقة ولا يُنسبه إليها. فبـgroupIdsFor وحدها كان
  // الشيخ لا يرى طلاب حلقته في قائمة من يُسمِّع لهم، فلا يحجز معهم
  // شيئاً. تُقرأ من الحلقات نفسها كما يفعل نطاق المحادثات.
  const enrolled = user.groupIdsFor ? user.groupIdsFor(institute) : [];
  let groupIds = enrolled;
  if (user.role === 'teacher') {
    const taught = await Group.find({ institute, teacher: user._id })
      .select('_id')
      .lean();
    groupIds = [
      ...new Set([...taught.map((g) => g._id.toString()), ...enrolled])
    ];
  }
  const or = [
    // إدارة الدار ومشايخها: يُسمَّع لهم دائماً
    {
      memberships: {
        $elemMatch: {
          institute,
          role: { $in: ['super_admin', 'admin', 'teacher'] }
        }
      }
    }
  ];
  if (groupIds.length) {
    // زملاء الحلقة (الحقل القديم group والجديد groups معاً)
    or.push({ memberships: { $elemMatch: { institute, group: { $in: groupIds } } } });
    or.push({ memberships: { $elemMatch: { institute, groups: { $in: groupIds } } } });
  }

  return { isActive: true, _id: { $ne: user._id }, $or: or };
};

/** هل يجوز لـ[user] أن يقرن نفسه بـ[otherId] في جلسة؟ */
const isAllowedPartner = async (user, otherId) => {
  const found = await User.findOne({
    ...(await partnerQuery(user)),
    _id: otherId
  }).select('_id');
  return !!found;
};

// @desc    من يجوز حجز جلسة تسميع معهم (لملء قائمتَي المُسمِّع والمستمع)
// @route   GET /api/recitations/partners
// @access  Private (أعضاء الدار)
exports.getPartners = async (req, res) => {
  try {
    const members = await User.find(await partnerQuery(req.user))
      .select('name memberships')
      .lean();

    const institute = req.user.institute.toString();
    const data = members
      .map((m) => {
        const membership = (m.memberships || []).find(
          (x) => x.institute?.toString() === institute
        );
        return {
          _id: m._id,
          name: m.name,
          role: membership?.role || 'student'
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    logger.error('Error in getPartners:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الأعضاء' });
  }
};

// @desc    Create recitation booking
// @route   POST /api/recitations
// @access  Private (super_admin, admin, teacher)
/** رقم صفحةٍ صالح أو null — لا نكتب في القاعدة ما لا يُقرأ */
const pageInRange = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 604 ? n : null;
};

exports.createRecitation = async (req, res) => {
  try {
    const {
      studentId, teacherId, substituteId, parts, passages,
      scheduledDate, scheduledTime, notes,
      kind, reviewRange,
      pageFrom, pageTo, planProgressId, planItemIndex
    } = req.body;

    const sessionKind = ['block_review', 'cumulative_review'].includes(kind)
      ? kind
      : 'memorization';
    const isReview = sessionKind !== 'memorization';

    // جلسة السرد يكفيها نطاقها؛ وجلسة الحفظ تحتاج أجزاء أو مقاطع
    const hasParts = Array.isArray(parts) && parts.length > 0;
    const hasPassages = Array.isArray(passages) && passages.length > 0;
    if (isReview) {
      const from = Number(reviewRange?.from);
      const to = Number(reviewRange?.to);
      const valid = Number.isInteger(from) && Number.isInteger(to) &&
        from >= 1 && to <= 30 && from <= to;
      if (!valid) {
        return res.status(400).json({
          success: false,
          message: 'حدد نطاق السرد: من جزء إلى جزء (بين 1 و30)'
        });
      }
    } else if (!hasParts && !hasPassages) {
      return res.status(400).json({
        success: false,
        message: 'حدد محتوى التسميع: أجزاء أو مقاطع (سورة من آية إلى آية)'
      });
    }

    const scheduledDateNormalized = normalizeScheduledDate(scheduledDate);

    // طرفا الجلسة عضوان في الدار أياً كان دورهما: الشيخ قد يكون طالباً
    // لشيخٍ آخر، والطالب يُسمِّع لزميله. الأدوار لا تحدّد من يسمّع لمن.
    const [student, teacher, substitute] = await Promise.all([
      User.findOne({ _id: studentId, ...User.memberQuery(req.user.institute) }),
      User.findOne({ _id: teacherId, ...User.memberQuery(req.user.institute) }),
      // البديل اختياري — لكنه إن ذُكر فليكن عضواً في الدار كالأصيل
      substituteId
        ? User.findOne({ _id: substituteId, ...User.memberQuery(req.user.institute) })
        : Promise.resolve(null)
    ]);

    if (substituteId && !substitute) {
      return res.status(404).json({
        success: false,
        message: 'الشيخ البديل غير موجود في الدار'
      });
    }
    if (substituteId && substituteId.toString() === teacherId.toString()) {
      return res.status(400).json({
        success: false,
        message: 'البديل هو الأصيل نفسه — اختر غيره أو اتركه فارغاً'
      });
    }

    if (!student) {
      return res.status(404).json({
        success: false,
        message: 'المُسمِّع غير موجود في هذه الدار'
      });
    }

    if (!teacher) {
      return res.status(404).json({
        success: false,
        message: 'المستمع غير موجود في هذه الدار'
      });
    }

    if (studentId === teacherId) {
      return res.status(400).json({
        success: false,
        message: 'لا يسمّع العضو لنفسه — اختر مستمعاً آخر'
      });
    }

    // الإدارة تحجز بين أيّ عضوين. والشيخ يحجز في نطاقه: لنفسه مع من
    // يجوز، **ولطرفين كلاهما في نطاقه** — فيُسمِّع طالبٌ من حلقته
    // لزميله، وهو ما تصنعه الحلقة كل يوم. أما غيرهما فلا يحجز إلا
    // جلسةً هو أحد طرفيها.
    if (!isManagerRole(req.user.role)) {
      const me = req.user._id.toString();
      const iAmParty = studentId === me || teacherId === me;

      if (iAmParty) {
        const otherId = studentId === me ? teacherId : studentId;
        if (!(await isAllowedPartner(req.user, otherId))) {
          return res.status(403).json({
            success: false,
            message: 'هذا العضو خارج نطاقك — اختر من حلقاتك أو من مشايخ الدار'
          });
        }
      } else if (req.user.role === 'teacher') {
        // كلا الطرفين في نطاقه، وإلا قرن من لا يُشرف عليهما
        const [okStudent, okTeacher] = await Promise.all([
          isAllowedPartner(req.user, studentId),
          isAllowedPartner(req.user, teacherId)
        ]);
        if (!okStudent || !okTeacher) {
          return res.status(403).json({
            success: false,
            message: 'كلا الطرفين يجب أن يكون من حلقاتك'
          });
        }
      } else {
        return res.status(403).json({
          success: false,
          message: 'تحجز جلسةً أنت أحد طرفيها فقط'
        });
      }
    }

    let recitation;
    try {
      recitation = await Recitation.create({
        student: studentId,
        institute: req.user.institute,
        group: student.membershipFor(req.user.institute)?.group || null,
        teacher: teacherId,
        substitute: substitute?._id || null,
        supervisor: req.user._id,
        parts: normalizeParts(parts),
        passages: hasPassages
          ? passages.map((p) => ({
              surah: String(p.surah || '').trim(),
              fromAyah: p.fromAyah != null ? Number(p.fromAyah) : undefined,
              toAyah: p.toAyah != null ? Number(p.toAyah) : undefined
            })).filter((p) => p.surah)
          : [],
        scheduledDate: scheduledDateNormalized,
        scheduledTime,
        notes,
        kind: sessionKind,
        reviewRange: isReview
          ? { from: Number(reviewRange.from), to: Number(reviewRange.to) }
          : { from: null, to: null },
        // مدى الصفحات ورابط لقاء الخطة — يملؤهما التسميع المُنشأ من
        // الجدول. الرابط هو ما يجعل العلامة تُختم في الجدول تلقائياً
        pageFrom: pageInRange(pageFrom),
        pageTo: pageInRange(pageTo),
        planProgress: planProgressId || null,
        planItemIndex: Number.isInteger(Number(planItemIndex))
          ? Number(planItemIndex)
          : null,
        status: 'scheduled'
      });
    } catch (error) {
      // Unique partial index violation => concurrent/duplicate booking
      if (error.code === 11000) {
        return res.status(409).json({
          success: false,
          message: 'يوجد تعارض في الموعد للطالب أو الشيخ، يرجى اختيار وقت آخر'
        });
      }
      throw error;
    }

    await recitation.populate([
      { path: 'student', select: 'name phoneNumber' },
      { path: 'teacher', select: 'name' },
      { path: 'substitute', select: 'name' },
      { path: 'supervisor', select: 'name' }
    ]);

    // إشعار الطرفين معاً — لا المُسمِّع وحده.
    //
    // كان المستمع لا يُخبَر أصلاً: يحجز المشرف جلسةً بين شيخٍ وطالب
    // فيعلم الطالب ولا يعلم الشيخ، فيأتي الموعد ولا أحد ينتظره. ومن
    // حجز الجلسة بنفسه لا يُشعَر بها — هو صانعها.
    const dateStr = formatDateArabic(scheduledDateNormalized);
    const booker = req.user._id.toString();

    if (studentId !== booker) {
      await notify({
        recipient: studentId,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'تم حجز موعد تسميع',
        message: `تم تحديد موعد تسميع لك يوم ${dateStr} الساعة ${scheduledTime} — تُسمِّع لـ${teacher.name}`,
        data: { recitationId: recitation._id.toString() }
      });
    }

    if (teacherId !== booker) {
      await notify({
        recipient: teacherId,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'تسميع محجوز لك',
        message: `${student.name} يُسمِّع لك يوم ${dateStr} الساعة ${scheduledTime}`,
        data: { recitationId: recitation._id.toString() }
      });
    }

    // البديل يُشعَر كالأصيل: لا معنى لتعيينه إن لم يعلم أنه معيَّن
    if (substitute && substitute._id.toString() !== booker) {
      await notify({
        recipient: substitute._id,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'أنت شيخٌ بديل في تسميع',
        message: `${student.name} يُسمِّع لـ${teacher.name} يوم ${dateStr} الساعة ${scheduledTime} — أنت البديل`,
        data: { recitationId: recitation._id.toString() }
      });
    }

    if (student.parentId) {
      await notify({
        recipient: student.parentId,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'موعد تسميع لابنك/ابنتك',
        message: `تم حجز موعد تسميع لـ ${student.name} يوم ${dateStr} مع ${teacher.name}`,
        data: { recitationId: recitation._id.toString(), studentId: student._id.toString() }
      });
    }

    res.status(201).json({
      success: true,
      message: 'تم حجز موعد التسميع بنجاح',
      data: recitation
    });
  } catch (error) {
    logger.error('Error in createRecitation:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في حجز موعد التسميع'
    });
  }
};

// @desc    Get all recitations (with filters, scoped to institute & role)
// @route   GET /api/recitations
// @access  Private
exports.getRecitations = async (req, res) => {
  try {
    const {
      status, studentId, teacherId, startDate, endDate, page, limit, archived
    } = req.query;

    const query = { institute: req.user.institute };

    // المخفيّة لا تظهر في القائمة إلا بطلب صريح (?archived=true)
    query.archived = archived === 'true' ? true : { $ne: true };

    // Role-based scoping: students see their own, parents see their children's,
    // teachers see their own sessions; admins see everything in the institute.
    if (req.user.role === 'student') {
      // العضو طرفٌ في الجلسة مُسمِّعاً أو مستمعاً — صار الطالب يستمع
      // لزميله، فلو قصرناها على student لغابت عنه جلسات هو مستمعها
      query.$or = [{ student: req.user._id }, { teacher: req.user._id }];
    } else if (req.user.role === 'parent') {
      const children = await User.find({ parentId: req.user._id }).select('_id');
      query.student = { $in: children.map((c) => c._id) };
    } else if (req.user.role === 'teacher') {
      query.$or = [{ teacher: req.user._id }, { student: req.user._id }];
    } else {
      if (studentId) query.student = studentId;
      if (teacherId) query.teacher = teacherId;
    }

    if (status) query.status = status;

    if (startDate || endDate) {
      query.scheduledDate = {};
      if (startDate) query.scheduledDate.$gte = new Date(startDate);
      if (endDate) query.scheduledDate.$lte = new Date(endDate);
    }

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
    const skip = (pageNumber - 1) * limitNumber;

    const [total, recitations] = await Promise.all([
      Recitation.countDocuments(query),
      Recitation.find(query)
        .populate('student', 'name phoneNumber')
        .populate('teacher', 'name')
      .populate('substitute', 'name')
        .populate('substitute', 'name')
        .populate('supervisor', 'name')
        .sort({ scheduledDate: -1, scheduledTime: -1 })
        .skip(skip)
        .limit(limitNumber)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      count: recitations.length,
      data: recitations,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in getRecitations:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب مواعيد التسميع'
    });
  }
};

// @desc    Get single recitation (scoped)
// @route   GET /api/recitations/:id
// @access  Private
exports.getRecitation = async (req, res) => {
  try {
    const recitation = await findScopedRecitation(req.params.id, req.user)
      .populate('student', 'name phoneNumber avatar')
      .populate('teacher', 'name')
      .populate('supervisor', 'name')
      .populate('group', 'name');

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    // العضو يرى جلسته طرفاً فيها: مُسمِّعاً أو مستمعاً. الاقتصار على
    // student كان يحجب الطالبَ عن جلسةٍ هو مستمعها — وهي الجلسة التي
    // يلزمه فتحها ليسجّل نتيجتها.
    if (req.user.role === 'student') {
      const me = req.user._id.toString();
      const isParty = recitation.student._id.toString() === me ||
        recitation.teacher?._id?.toString() === me ||
        recitation.teacher?.toString() === me;
      if (!isParty) {
        return res.status(403).json({
          success: false,
          message: 'غير مصرح لك بعرض هذا التسميع'
        });
      }
    }

    res.status(200).json({
      success: true,
      data: recitation
    });
  } catch (error) {
    logger.error('Error in getRecitation:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات التسميع'
    });
  }
};

// @desc    Update recitation result (+ certificate on pass, atomically)
// @route   PUT /api/recitations/:id/result
// @access  Private (super_admin, admin, or the assigned teacher)
exports.updateRecitationResult = async (req, res) => {
  try {
    const { grade, notes, mistakes } = req.body;
    let { passed, score } = req.body;

    // الشيخ يعدّ ما وقع — فتحاً وتعتّةً وتنبيهاً — والعلامة تُحتسب بأوزان
    // الدار. وما كتبه بيده مقدَّم: قد يرى ما لا يقع تحت العدّ.
    const institute = await Institute.findById(req.user.institute)
      .select('gradingRules').lean();
    const rules = rulesOf(institute);
    const errors = cleanErrors(req.body.errors);
    const computed = rules.enabled ? scoreFromErrors(req.body.errors, rules) : null;

    if (computed) {
      if (score === undefined || score === null || score === '') {
        score = computed.score;
      }
      if (passed === undefined || passed === null) passed = computed.passed;
    }

    if (passed === undefined || passed === null) {
      return res.status(400).json({
        success: false,
        message: 'سجّل عدد الأخطاء أو حدّد النجاح صراحةً'
      });
    }

    const recitation = await findScopedRecitation(req.params.id, req.user)
      .populate('student', 'name phoneNumber parentId');

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    // النتيجة يسجّلها من استمع، لا من كان دوره «شيخاً»: صار الطالب
    // يستمع لزميله فيلزمه تسجيل نتيجته. وإدارة الدار تسجّل في كل جلسة.
    if (!isManagerRole(req.user.role) &&
        recitation.teacher.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'يسجّل النتيجة مستمع هذه الجلسة أو إدارة الدار'
      });
    }

    if (['completed', 'failed'].includes(recitation.status)) {
      return res.status(400).json({
        success: false,
        message: 'تم تسجيل نتيجة هذا التسميع مسبقاً'
      });
    }

    let certificateNumber = null;
    // جلسة السرد مراجعة لمحفوظ سابق — لا شهادة جديدة لها
    const review = isReviewSession(recitation);

    await withTransaction(async (session) => {
      recitation.result = {
        passed,
        grade,
        score,
        notes,
        mistakes: mistakes || [],
        ...(errors ? { errors } : {}),
        completedAt: new Date()
      };
      recitation.status = passed ? 'completed' : 'failed';

      if (passed && !review) {
        recitation.certificateRequested = true;
        recitation.certificateRequestedAt = new Date();
        recitation.certificateStatus = 'requested';

        certificateNumber = `CERT-${Date.now()}-${recitation.student._id.toString().slice(-6)}`;

        await Certificate.create([{
          student: recitation.student._id,
          institute: recitation.institute,
          recitation: recitation._id,
          certificateNumber,
          partsCompleted: recitation.parts,
          status: 'requested'
        }], session ? { session } : {});
      }

      await recitation.save(session ? { session } : {});
    });

    // ختمُ لقاء الخطة بعلامة الجلسة — به يصير «الشيخ يضع العلامة فقط»:
    // يسجّلها في التسميع فتظهر في الجدول بلا إدخالٍ ثانٍ.
    //
    // خارج المعاملة عمداً وبأفضل جهد: الجدول تابعٌ للتسميع لا العكس،
    // فتعذّرُ ختمه لا يجوز أن يُفشل تسجيل نتيجةٍ سُمّعت فعلاً.
    if (recitation.planProgress && recitation.planItemIndex) {
      try {
        const PlanProgress = require('../models/PlanProgress');
        const progress = await PlanProgress.findById(recitation.planProgress);
        const item = progress?.items?.find(
          (i) => i.index === recitation.planItemIndex
        );
        // لا نُبدّل ما ختمه الشيخ بيده: من عدّله في الجدول أعلمُ به
        if (item && item.status === 'pending') {
          item.status = 'done';
          item.score = score == null ? null : Math.round(score * 100) / 100;
          item.doneAt = new Date();
          item.recitation = recitation._id;
          await progress.save();
        }
      } catch (error) {
        logger.error('Failed to seal plan item from recitation:', {
          error: error.message,
          recitation: recitation._id.toString()
        });
      }
    }

    // درع الإتقان: يُستحقّ بإتمام سرد كل خمسة أجزاء، ويُطلب من مطبعة
    // الدار. خارج المعاملة عمداً — مكافأةٌ تابعة لا تُفشل تسجيل النتيجة.
    if (passed && review) {
      await issueShieldIfDue({
        student: recitation.student,
        instituteId: recitation.institute,
        recitationId: recitation._id,
        requestedBy: req.user._id
      });
    }

    // Notifications (best-effort, outside the transaction)
    await notify({
      recipient: recitation.student._id,
      sender: req.user._id,
      type: 'result_published',
      title: passed
        ? (review ? 'اجتزت السرد!' : 'نجحت في التسميع!')
        : (review ? 'نتيجة السرد' : 'نتيجة التسميع'),
      message: passed
        ? `مبارك! ${review ? 'اجتزت' : 'لقد نجحت في تسميع'} ${sessionContentLabel(recitation)}`
        : `للأسف لم تنجح في ${review ? 'السرد' : 'التسميع'} هذه المرة، يرجى المراجعة والمحاولة مرة أخرى`,
      data: { recitationId: recitation._id.toString() }
    });

    if (passed && !review) {
      const admins = await User.find(
        User.memberQuery(recitation.institute, ['admin', 'super_admin'])
      ).select('_id');

      await notify({
        recipient: admins.map((a) => a._id),
        sender: req.user._id,
        type: 'certificate_ready',
        title: 'طلب طباعة شهادة جديد',
        message: `الطالب ${recitation.student.name} نجح في تسميع ${recitation.parts.length} جزء ويحتاج شهادة`,
        data: {
          recitationId: recitation._id.toString(),
          studentId: recitation.student._id.toString(),
          certificateNumber
        }
      });
    }

    if (recitation.student.parentId) {
      await notify({
        recipient: recitation.student.parentId,
        sender: req.user._id,
        type: 'result_published',
        title: 'نتيجة تسميع ابنك/ابنتك',
        message: passed
          ? `مبارك! ${recitation.student.name} نجح في ${review ? 'السرد' : 'التسميع'}`
          : `${recitation.student.name} لم ينجح في ${review ? 'السرد' : 'التسميع'} هذه المرة`,
        data: { recitationId: recitation._id.toString(), studentId: recitation.student._id.toString() }
      });
    }

    res.status(200).json({
      success: true,
      message: 'تم تحديث نتيجة التسميع بنجاح',
      data: recitation
    });
  } catch (error) {
    logger.error('Error in updateRecitationResult:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث نتيجة التسميع'
    });
  }
};

// @desc    تعديل موعد التسميع ومادّته وأطرافه، أو إلغاؤه
// @route   PUT /api/recitations/:id
// @access  Private (super_admin, admin, or the assigned teacher)
//
// كان لا يقبل إلا الموعد والملاحظات، فمن أخطأ في **المادّة** أو في
// **الشيخ** لزمه أن يُلغي الجلسة ويحجز غيرها — يضيع سجلُّها ويصل
// الطرفين إشعارُ إلغاءٍ ثم إشعارُ حجزٍ عن الجلسة الواحدة. صار يقبل
// المادّة (الأجزاء والمقاطع ونطاق السرد ونوع الجلسة) والشيخَ والبديل.
exports.updateRecitation = async (req, res) => {
  try {
    const {
      scheduledDate, scheduledTime, status, notes,
      parts, passages, kind, reviewRange,
      teacherId, substituteId, pageFrom, pageTo
    } = req.body;

    const recitation = await findScopedRecitation(req.params.id, req.user);

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    if (req.user.role === 'teacher' &&
        recitation.teacher.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'يمكن للشيخ المكلف فقط تعديل هذا التسميع'
      });
    }

    if (['completed', 'failed'].includes(recitation.status)) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكن تعديل تسميع مكتمل'
      });
    }

    const isReschedule = !!(scheduledDate || scheduledTime);
    if (scheduledDate) recitation.scheduledDate = normalizeScheduledDate(scheduledDate);
    if (scheduledTime) recitation.scheduledTime = scheduledTime;
    if (status && ['scheduled', 'cancelled', 'rescheduled'].includes(status)) {
      recitation.status = status;
    } else if (isReschedule) {
      recitation.status = 'rescheduled';
    }
    if (notes !== undefined) recitation.notes = notes;

    // ===== المادّة =====
    const sessionKind = ['memorization', 'block_review', 'cumulative_review']
      .includes(kind) ? kind : null;
    if (sessionKind) recitation.kind = sessionKind;
    const nowReview = ['block_review', 'cumulative_review']
      .includes(recitation.kind);

    if (nowReview && reviewRange !== undefined) {
      const from = Number(reviewRange?.from);
      const to = Number(reviewRange?.to);
      if (!Number.isInteger(from) || !Number.isInteger(to) ||
          from < 1 || to > 30 || from > to) {
        return res.status(400).json({
          success: false,
          message: 'حدد نطاق السرد: من جزء إلى جزء (بين 1 و30)'
        });
      }
      recitation.reviewRange = { from, to };
      recitation.parts = [];
      recitation.passages = [];
    }

    if (!nowReview) {
      if (Array.isArray(parts)) {
        recitation.parts = normalizeParts(parts);
        if (recitation.parts.length) recitation.passages = [];
      }
      if (Array.isArray(passages)) {
        recitation.passages = passages
          .map((p) => ({
            surah: String(p.surah || '').trim(),
            fromAyah: p.fromAyah != null ? Number(p.fromAyah) : undefined,
            toAyah: p.toAyah != null ? Number(p.toAyah) : undefined
          }))
          .filter((p) => p.surah);
        if (recitation.passages.length) recitation.parts = [];
      }
      // جلسةُ حفظٍ بلا مادّة لا معنى لها — والتعديل لا يجوز أن يُفرغها
      if (recitation.parts.length === 0 && recitation.passages.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'حدد محتوى التسميع: أجزاء أو مقاطع (سورة من آية إلى آية)'
        });
      }
      recitation.reviewRange = { from: null, to: null };
    }

    if (pageFrom !== undefined) recitation.pageFrom = pageInRange(pageFrom);
    if (pageTo !== undefined) recitation.pageTo = pageInRange(pageTo);

    // ===== الأطراف =====
    let newTeacher = null;
    if (teacherId && teacherId.toString() !== recitation.teacher.toString()) {
      newTeacher = await User.findOne({
        _id: teacherId,
        ...User.memberQuery(req.user.institute)
      }).select('name');
      if (!newTeacher) {
        return res.status(404).json({
          success: false,
          message: 'الشيخ غير موجود في الدار'
        });
      }
      if (teacherId.toString() === recitation.student.toString()) {
        return res.status(400).json({
          success: false,
          message: 'لا يُسمّع أحدٌ لنفسه'
        });
      }
      recitation.teacher = newTeacher._id;
    }

    let newSubstitute = null;
    if (substituteId !== undefined) {
      if (!substituteId) {
        recitation.substitute = null;
      } else {
        newSubstitute = await User.findOne({
          _id: substituteId,
          ...User.memberQuery(req.user.institute)
        }).select('name');
        if (!newSubstitute) {
          return res.status(404).json({
            success: false,
            message: 'الشيخ البديل غير موجود في الدار'
          });
        }
        if (newSubstitute._id.toString() === recitation.teacher.toString()) {
          return res.status(400).json({
            success: false,
            message: 'البديل هو الأصيل نفسه — اختر غيره أو اتركه فارغاً'
          });
        }
        recitation.substitute = newSubstitute._id;
      }
    }

    try {
      await recitation.save();
    } catch (error) {
      if (error.code === 11000) {
        return res.status(409).json({
          success: false,
          message: 'يوجد تعارض في الموعد الجديد، يرجى اختيار وقت آخر'
        });
      }
      throw error;
    }

    await recitation.populate([
      { path: 'student', select: 'name phoneNumber' },
      { path: 'teacher', select: 'name' },
      { path: 'substitute', select: 'name' }
    ]);

    if (isReschedule || status === 'cancelled') {
      await notify({
        recipient: recitation.student._id,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: status === 'cancelled' ? 'تم إلغاء موعد التسميع' : 'تم تعديل موعد التسميع',
        message: status === 'cancelled'
          ? 'تم إلغاء موعد التسميع الخاص بك'
          : `تم تعديل موعد التسميع إلى ${formatDateArabic(recitation.scheduledDate)} الساعة ${recitation.scheduledTime}`,
        data: { recitationId: recitation._id.toString() }
      });
    }

    // الشيخ الجديد يُخبَر أن جلسةً نُقلت إليه — وإلا كُلّف بما لا يعلم
    if (newTeacher && newTeacher._id.toString() !== req.user._id.toString()) {
      await notify({
        recipient: newTeacher._id,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'نُقل إليك تسميع',
        message: `${recitation.student.name} يُسمِّع لك يوم `
          + `${formatDateArabic(recitation.scheduledDate)} الساعة `
          + `${recitation.scheduledTime}`,
        data: { recitationId: recitation._id.toString() }
      });
    }

    if (newSubstitute && newSubstitute._id.toString() !== req.user._id.toString()) {
      await notify({
        recipient: newSubstitute._id,
        sender: req.user._id,
        type: 'recitation_scheduled',
        title: 'أنت شيخٌ بديل في تسميع',
        message: `${recitation.student.name} يُسمِّع يوم `
          + `${formatDateArabic(recitation.scheduledDate)} الساعة `
          + `${recitation.scheduledTime} — أنت البديل`,
        data: { recitationId: recitation._id.toString() }
      });
    }

    res.status(200).json({
      success: true,
      message: 'تم تحديث موعد التسميع بنجاح',
      data: recitation
    });
  } catch (error) {
    logger.error('Error in updateRecitation:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث موعد التسميع'
    });
  }
};

// @desc    Delete recitation
// @route   DELETE /api/recitations/:id
// @access  Private (super_admin, admin)
exports.deleteRecitation = async (req, res) => {
  try {
    const recitation = await findScopedRecitation(req.params.id, req.user);

    if (!recitation) {
      return res.status(404).json({
        success: false,
        message: 'موعد التسميع غير موجود'
      });
    }

    await recitation.deleteOne();

    res.status(200).json({
      success: true,
      message: 'تم حذف موعد التسميع بنجاح'
    });
  } catch (error) {
    logger.error('Error in deleteRecitation:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في حذف موعد التسميع'
    });
  }
};

// ============================================================
//  تصحيح نتيجة تسميع سُجّلت بالخطأ
//  الأصل أن النتيجة تُسجَّل مرة واحدة، لكن الخطأ البشري وارد:
//  «سجّلت للطالب نجاحاً في جزء وهو لم يسمّعه». فنُتيح تعديلها أو إلغاءها
//  للشيخ المكلّف والإدارة، مع مزامنة الشهادة تبعاً للنتيجة الجديدة.
// ============================================================

/** الشيخ المكلّف أو الإدارة فقط */
// تعديل نتيجة مسجَّلة: إدارة الدار، أو مستمع الجلسة نفسه أياً كان دوره
const canEditResult = (req, recitation) =>
  isManagerRole(req.user.role) ||
  recitation.teacher.toString() === req.user._id.toString();

/** حذف شهادة التسميع إن وُجدت (عند الإلغاء أو التحوّل إلى رسوب) */
const dropCertificate = async (recitationId, session) =>
  Certificate.deleteMany({ recitation: recitationId }, session ? { session } : {});

// @desc    تعديل نتيجة مسجَّلة (تصحيح خطأ)
// @route   PATCH /api/recitations/:id/result
// @access  Private (الشيخ المكلّف، المشرف، مدير الدار)
exports.amendRecitationResult = async (req, res) => {
  try {
    const { passed, grade, score, notes, mistakes } = req.body;

    const recitation = await findScopedRecitation(req.params.id, req.user)
      .populate('student', 'name');
    if (!recitation) {
      return res.status(404).json({ success: false, message: 'موعد التسميع غير موجود' });
    }
    if (!canEditResult(req, recitation)) {
      return res.status(403).json({
        success: false,
        message: 'يمكن للشيخ المكلف أو الإدارة فقط تعديل هذه النتيجة'
      });
    }
    if (!['completed', 'failed'].includes(recitation.status)) {
      return res.status(400).json({
        success: false,
        message: 'لا توجد نتيجة مسجَّلة لتعديلها — سجّل النتيجة أولاً'
      });
    }

    const nowPassed = passed !== undefined ? !!passed : recitation.result?.passed;
    let certificateNumber = null;

    await withTransaction(async (session) => {
      recitation.result = {
        ...(recitation.result?.toObject?.() ?? recitation.result ?? {}),
        passed: nowPassed,
        ...(grade !== undefined ? { grade } : {}),
        ...(score !== undefined ? { score } : {}),
        ...(notes !== undefined ? { notes } : {}),
        ...(mistakes !== undefined ? { mistakes } : {}),
        completedAt: recitation.result?.completedAt || new Date()
      };
      recitation.status = nowPassed ? 'completed' : 'failed';

      // الشهادة تتبع النتيجة: تُحذف عند الرسوب وتُنشأ عند النجاح
      // (جلسات السرد مراجعة لمحفوظ سابق فلا شهادة لها)
      await dropCertificate(recitation._id, session);
      if (nowPassed && !isReviewSession(recitation)) {
        recitation.certificateRequested = true;
        recitation.certificateRequestedAt = new Date();
        recitation.certificateStatus = 'requested';
        certificateNumber =
          `CERT-${Date.now()}-${recitation.student._id.toString().slice(-6)}`;
        await Certificate.create([{
          student: recitation.student._id,
          institute: recitation.institute,
          recitation: recitation._id,
          certificateNumber,
          partsCompleted: recitation.parts,
          status: 'requested'
        }], session ? { session } : {});
      } else {
        recitation.certificateRequested = false;
        recitation.certificateRequestedAt = null;
        recitation.certificateStatus = 'not_requested';
      }

      await recitation.save(session ? { session } : {});
    });

    logger.warn(
      `Recitation ${recitation._id} result amended by ${req.user._id} → ` +
      `${nowPassed ? 'passed' : 'failed'}`
    );

    notify({
      recipient: recitation.student._id,
      sender: req.user._id,
      type: 'result_published',
      title: 'تعديل نتيجة تسميع',
      message: nowPassed
        ? 'صُحّحت نتيجة تسميعك إلى: ناجح'
        : 'صُحّحت نتيجة تسميعك إلى: لم ينجح',
      data: { recitationId: recitation._id.toString() }
    }).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'تم تعديل النتيجة',
      data: { recitation, certificateNumber }
    });
  } catch (error) {
    logger.error('Error in amendRecitationResult:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تعديل النتيجة' });
  }
};

// @desc    إلغاء نتيجة مسجَّلة وإرجاع الموعد كما كان (تراجع كامل)
// @route   DELETE /api/recitations/:id/result
// @access  Private (الشيخ المكلّف، المشرف، مدير الدار)
exports.clearRecitationResult = async (req, res) => {
  try {
    const recitation = await findScopedRecitation(req.params.id, req.user);
    if (!recitation) {
      return res.status(404).json({ success: false, message: 'موعد التسميع غير موجود' });
    }
    if (!canEditResult(req, recitation)) {
      return res.status(403).json({
        success: false,
        message: 'يمكن للشيخ المكلف أو الإدارة فقط إلغاء هذه النتيجة'
      });
    }
    if (!['completed', 'failed'].includes(recitation.status)) {
      return res.status(400).json({
        success: false,
        message: 'لا توجد نتيجة مسجَّلة لإلغائها'
      });
    }

    await withTransaction(async (session) => {
      await dropCertificate(recitation._id, session);
      recitation.result = {
        passed: null,
        grade: null,
        score: null,
        notes: '',
        mistakes: [],
        completedAt: null
      };
      recitation.status = 'scheduled';
      recitation.certificateRequested = false;
      recitation.certificateRequestedAt = null;
      recitation.certificateStatus = 'not_requested';
      await recitation.save(session ? { session } : {});
    });

    logger.warn(`Recitation ${recitation._id} result cleared by ${req.user._id}`);

    res.status(200).json({
      success: true,
      message: 'أُلغيت النتيجة وعاد الموعد إلى «مجدول»',
      data: { id: recitation._id, status: recitation.status }
    });
  } catch (error) {
    logger.error('Error in clearRecitationResult:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إلغاء النتيجة' });
  }
};

// @desc    إخفاء موعد من القوائم أو إعادته (السجل يبقى وتُحتسب الإحصائيات)
// @route   PATCH /api/recitations/:id/archive
// @access  Private (الشيخ المكلّف، المشرف، مدير الدار)
exports.archiveRecitation = async (req, res) => {
  try {
    const archived = req.body.archived === undefined ? true : !!req.body.archived;

    const recitation = await findScopedRecitation(req.params.id, req.user);
    if (!recitation) {
      return res.status(404).json({ success: false, message: 'موعد التسميع غير موجود' });
    }
    if (!canEditResult(req, recitation)) {
      return res.status(403).json({
        success: false,
        message: 'يمكن للشيخ المكلف أو الإدارة فقط إخفاء هذا الموعد'
      });
    }

    recitation.archived = archived;
    recitation.archivedAt = archived ? new Date() : null;
    recitation.archivedBy = archived ? req.user._id : null;
    await recitation.save();

    res.status(200).json({
      success: true,
      message: archived
        ? 'أُخفي الموعد من القائمة — أثره باقٍ في الإحصائيات'
        : 'أُعيد الموعد إلى القائمة',
      data: { archived: recitation.archived }
    });
  } catch (error) {
    logger.error('Error in archiveRecitation:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إخفاء الموعد' });
  }
};

// @desc    إخفاء كل مواعيد حالة معيّنة دفعة واحدة (تنظيف القائمة)
// @route   POST /api/recitations/archive
// @access  Private (المشرف، مدير الدار — والشيخ لمواعيده هو)
exports.archiveRecitationsBulk = async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ['completed', 'failed', 'cancelled', 'rescheduled'];
    if (!allowed.includes(status)) {
      return res.status(400).json({
        success: false,
        message: 'الإخفاء الجماعي متاح للمكتملة والراسبة والملغاة فقط'
      });
    }

    const query = {
      institute: req.user.institute,
      status,
      archived: { $ne: true }
    };
    if (req.user.role === 'teacher') query.teacher = req.user._id;

    const result = await Recitation.updateMany(query, {
      $set: { archived: true, archivedAt: new Date(), archivedBy: req.user._id }
    });

    res.status(200).json({
      success: true,
      message: `أُخفي ${result.modifiedCount} موعداً — أثرها باقٍ في الإحصائيات`,
      data: { archived: result.modifiedCount }
    });
  } catch (error) {
    logger.error('Error in archiveRecitationsBulk:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إخفاء المواعيد' });
  }
};
