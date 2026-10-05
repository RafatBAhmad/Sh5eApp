const Group = require('../models/Group');
const User = require('../models/User');
const Institute = require('../models/Institute');
const Attendance = require('../models/Attendance');
const SessionCancellation = require('../models/SessionCancellation');
const logger = require('../utils/logger');
const { zonedDayStart, DEFAULT_TZ } = require('../utils/zonedTime');
const { notify } = require('../utils/notify');
const {
  syncCircleRoomAsync,
  deleteCircleRoom,
  roomId
} = require('../services/chatRooms');

// حد أقصى لطول صورة الحلقة (base64) — نفس حد الصور الشخصية
const MAX_IMAGE_LEN = 800 * 1024;

// عدد الجلسات الأخيرة التي يُحسب عليها متوسط تقييم النجوم
const RATING_WINDOW = 5;

// هل هذا العضو شيخ هذه الحلقة؟
const isCircleTeacher = (group, user) =>
  group.teacher?.toString() === user._id.toString();

// @desc    List institute groups
// @route   GET /api/groups
// @access  Private (institute members)
exports.getGroups = async (req, res) => {
  try {
    // الطالب وولي الأمر يريان حلقاتهما فقط؛ الشيخ حلقاته؛ الإدارة الكل
    const filter = { institute: req.user.institute, isActive: true };
    if (['student', 'parent'].includes(req.user.role)) {
      const mine = req.user.groupIdsFor(req.user.institute);
      if (mine.length === 0) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }
      filter._id = { $in: mine };
    }

    const groups = await Group.find(filter)
      .populate('teacher', 'name')
      .sort({ name: 1 })
      .lean();

    // Attach student counts in one query (عبر سجل العضويات — كل حلقاتها)
    const counts = await User.aggregate([
      { $match: { isActive: true, 'memberships.institute': req.user.institute } },
      { $unwind: '$memberships' },
      { $match: { 'memberships.institute': req.user.institute } },
      ...User.groupUnwindStages(),
      { $group: { _id: '$_allGroups', count: { $sum: 1 } } }
    ]);
    const countMap = Object.fromEntries(counts.map((c) => [c._id.toString(), c.count]));

    const data = groups.map((g) => ({
      ...g,
      studentsCount: countMap[g._id.toString()] || 0
    }));

    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    logger.error('Error in getGroups:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الحلقات' });
  }
};

// @desc    Create a group
// @route   POST /api/groups
// @access  Private (super_admin, admin)
exports.createGroup = async (req, res) => {
  try {
    const { name, description, teacherId, schedule, maxStudents } = req.body;

    // الشيخ قد يكون معلّماً، أو مشرفاً/مدير الدار (لهما أيضاً تولّي حلقة)
    const teacher = await User.findOne({
      _id: teacherId,
      ...User.memberQuery(req.user.institute, ['teacher', 'admin', 'super_admin'])
    });
    if (!teacher) {
      return res.status(404).json({ success: false, message: 'الشيخ غير موجود في هذه الدار' });
    }

    const group = await Group.create({
      name: name.trim(),
      description,
      institute: req.user.institute,
      teacher: teacherId,
      schedule: schedule || [],
      maxStudents
    });

    await group.populate('teacher', 'name');

    // محادثة الحلقة تُنشأ تلقائياً مع الحلقة، ومسؤولها شيخها
    syncCircleRoomAsync(group._id);

    res.status(201).json({
      success: true,
      message: 'تم إنشاء الحلقة بنجاح',
      data: group
    });
  } catch (error) {
    logger.error('Error in createGroup:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء الحلقة' });
  }
};

// @desc    Get single group with its students
// @route   GET /api/groups/:id
// @access  Private (institute members)
exports.getGroup = async (req, res) => {
  try {
    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute })
      .populate('teacher', 'name phoneNumber')
      .lean();

    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    // الطالب وولي الأمر لا يريان إلا حلقاتهما
    if (['student', 'parent'].includes(req.user.role)) {
      if (!req.user.isInGroup(req.user.institute, group._id)) {
        return res.status(403).json({
          success: false,
          message: 'لا تملك صلاحية عرض هذه الحلقة'
        });
      }
    }

    // أعضاء الحلقة: كل من ينتسب لها (طالباً كان أو شيخاً منتسباً لحلقة غيره)
    const students = await User.find(
      User.inGroupQuery(group.institute, group._id)
    )
      .select('name phoneNumber avatar memberships')
      .sort({ name: 1 })
      .lean();

    // أرقام الهواتف للإدارة وشيخ الحلقة فقط — الطالب يرى الأسماء
    // ويراسل عبر التطبيق، فلا حاجة لكشف أرقام زملائه.
    const isManager = ['super_admin', 'admin'].includes(req.user.role);
    const isOwnTeacher =
      group.teacher?._id?.toString() === req.user._id.toString();
    const showPhones = isManager || isOwnTeacher;

    const scrub = (u) => (showPhones ? u : { ...u, phoneNumber: undefined });

    // تقييم النجوم: متوسط آخر خمس جلسات لكل عضو — يراه كل أعضاء الحلقة
    const ratings = await Attendance.aggregate([
      {
        $match: {
          group: group._id,
          rating: { $ne: null },
          student: { $in: students.map((u) => u._id) }
        }
      },
      { $sort: { date: -1 } },
      { $group: { _id: '$student', recent: { $push: '$rating' } } },
      {
        $project: {
          stars: { $slice: ['$recent', RATING_WINDOW] }
        }
      },
      {
        $project: {
          average: { $round: [{ $avg: '$stars' }, 1] },
          sessions: { $size: '$stars' }
        }
      }
    ]);
    const ratingMap = Object.fromEntries(
      ratings.map((r) => [r._id.toString(), r])
    );

    // دور كل عضو في هذه الدار — ليميّز التطبيق «شيخ منتسب» عن الطالب
    const instituteId = group.institute.toString();
    const withRole = students.map((u) => {
      const m = (u.memberships || []).find(
        (x) => x.institute?.toString() === instituteId
      );
      const stars = ratingMap[u._id.toString()];
      return scrub({
        _id: u._id,
        name: u.name,
        phoneNumber: u.phoneNumber,
        avatar: u.avatar || null,
        role: m?.role || 'student',
        // تقييم الشيخ: متوسط آخر خمس جلسات وعدد الجلسات المُقيَّمة
        rating: stars?.average ?? null,
        ratedSessions: stars?.sessions ?? 0
      });
    });

    res.status(200).json({
      success: true,
      data: {
        ...group,
        teacher: group.teacher ? scrub(group.teacher) : null,
        students: withRole,
        studentsCount: withRole.length,
        // محادثة الحلقة التلقائية — يفتحها العضو مباشرة من شاشة الحلقة
        chatId: roomId(group._id)
      }
    });
  } catch (error) {
    logger.error('Error in getGroup:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب بيانات الحلقة' });
  }
};

// @desc    Update group
// @route   PUT /api/groups/:id
// @access  Private — المدير والمشرف لكل شيء، والشيخ لحلقته في حدود
//          مواعيد الدوام وتواريخ الفصل والوصف
const DAY_NAMES_AR = {
  sunday: 'الأحد', monday: 'الإثنين', tuesday: 'الثلاثاء',
  wednesday: 'الأربعاء', thursday: 'الخميس', friday: 'الجمعة',
  saturday: 'السبت'
};

/** وصف نصّي لجدول الحلقة — للمقارنة وللإشعار معاً */
const scheduleLabel = (schedule = []) =>
  (schedule || [])
    .map((s) => `${DAY_NAMES_AR[s.day] || s.day} ${s.startTime || ''}`.trim())
    .join('، ');

/** إخبار طلاب الحلقة (وأولياء أمورهم) بموعدها الجديد فور تغيّره */
const notifyScheduleChange = async (group, senderId) => {
  try {
    const members = await User.find(
      User.inGroupQuery(group.institute, group._id)
    ).select('_id parentId').lean();

    const recipients = [];
    for (const m of members) {
      recipients.push(m._id);
      if (m.parentId) recipients.push(m.parentId);
    }
    if (recipients.length === 0) return;

    await notify({
      recipient: recipients,
      sender: senderId,
      type: 'general',
      title: `تغيّر موعد حلقة ${group.name}`,
      message: `الموعد الجديد: ${scheduleLabel(group.schedule) || 'بلا موعد محدّد'}`,
      data: { groupId: group._id.toString() }
    });
  } catch (error) {
    // الإشعار ثانوي — لا يُفشل تحديث الحلقة
    logger.error('notifyScheduleChange failed', { error: error.message });
  }
};

exports.updateGroup = async (req, res) => {
  try {
    const { name, description, teacherId, schedule, maxStudents, isActive, semesterOverride, term } = req.body;

    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    // الشيخ يضبط حلقته هو: الاسم والوصف والصورة والمواعيد وتواريخ الفصل —
    // لا الشيخ ولا السعة ولا التفعيل، فتلك قرارات إدارة الدار.
    const isOwnTeacher = req.user.role === 'teacher' && isCircleTeacher(group, req.user);
    if (req.user.role === 'teacher') {
      if (!isOwnTeacher) {
        return res.status(403).json({
          success: false,
          message: 'يمكنك تعديل حلقتك أنت فقط'
        });
      }
      const forbidden = ['teacherId', 'maxStudents', 'isActive', 'semesterOverride']
        .filter((f) => req.body[f] !== undefined);
      if (forbidden.length) {
        return res.status(403).json({
          success: false,
          message: 'الشيخ يعدّل اسم الحلقة وصورتها ومواعيدها وتواريخ فصلها فقط'
        });
      }
    }

    if (req.body.image !== undefined) {
      const image = req.body.image;
      if (image !== null && String(image).length > MAX_IMAGE_LEN) {
        return res.status(400).json({ success: false, message: 'حجم الصورة كبير جداً' });
      }
      group.image = image; // null لحذف الصورة
    }

    // تواريخ فصل الحلقة (تتجاوز تواريخ الدار)
    if (term !== undefined) {
      const start = term?.startDate ? new Date(term.startDate) : null;
      const end = term?.endDate ? new Date(term.endDate) : null;
      if ((start && isNaN(start)) || (end && isNaN(end))) {
        return res.status(400).json({ success: false, message: 'تاريخ غير صحيح' });
      }
      if (start && end && start > end) {
        return res.status(400).json({
          success: false,
          message: 'بداية الفصل يجب أن تسبق نهايته'
        });
      }
      group.term = { startDate: start, endDate: end };
    }

    if (semesterOverride !== undefined) {
      group.semesterOverride = {
        months: semesterOverride?.months == null ? null : Number(semesterOverride.months),
        sessions: semesterOverride?.sessions == null ? null : Number(semesterOverride.sessions)
      };
    }

    if (teacherId) {
      const teacher = await User.findOne({
        _id: teacherId,
        ...User.memberQuery(req.user.institute, ['teacher', 'admin', 'super_admin'])
      });
      if (!teacher) {
        return res.status(404).json({ success: false, message: 'الشيخ غير موجود في هذه الدار' });
      }
      group.teacher = teacherId;
    }

    if (name) group.name = name.trim();
    if (description !== undefined) group.description = description;

    // تغيّر الموعد يُخبَر به الطلاب فوراً: الشيخ يعدّله فيحضر من لم يعلم
    // في الموعد القديم. نقارن قبل الكتابة لنعرف أتغيّر فعلاً.
    const scheduleBefore = scheduleLabel(group.schedule);
    if (schedule) group.schedule = schedule;
    const scheduleChanged =
      !!schedule && scheduleLabel(group.schedule) !== scheduleBefore;

    if (maxStudents) group.maxStudents = maxStudents;
    if (isActive !== undefined) group.isActive = isActive;

    await group.save();
    await group.populate('teacher', 'name');

    if (scheduleChanged) notifyScheduleChange(group, req.user._id);

    // تغيّر الشيخ أو الاسم → تُحدَّث غرفة المحادثة تبعاً له
    syncCircleRoomAsync(group._id);

    res.status(200).json({
      success: true,
      message: 'تم تحديث الحلقة بنجاح',
      data: group
    });
  } catch (error) {
    logger.error('Error in updateGroup:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الحلقة' });
  }
};

// @desc    Assign members to a group (طلاب، أو شيخ ينتسب لحلقة غيره)
// @route   POST /api/groups/:id/students
// @access  Private — المدير والمشرف لأي حلقة، والشيخ لحلقته هو
exports.assignStudents = async (req, res) => {
  try {
    const { studentIds } = req.body;

    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    // الشيخ يضم الطلاب إلى حلقته هو فقط
    if (req.user.role === 'teacher' && !isCircleTeacher(group, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'يمكنك ضمّ الطلاب إلى حلقتك أنت فقط'
      });
    }

    // شيخ الحلقة لا يُضاف طالباً في حلقته نفسها
    if (studentIds.some((id) => id.toString() === group.teacher.toString())) {
      return res.status(400).json({
        success: false,
        message: 'شيخ الحلقة لا يُسجَّل طالباً فيها — يمكنه الانتساب لحلقة غيره'
      });
    }

    // من يجوز ضمّه: طالب الدار، والشيخ الذي ينتسب طالباً لحلقة غيره.
    // نحسم القائمة أولاً فلا يتسرّب غيرهم إلى أي من التحديثات التالية.
    const eligible = await User.find({
      _id: { $in: studentIds },
      ...User.memberQuery(req.user.institute, ['student', 'teacher'])
    }).select('_id');
    const eligibleIds = eligible.map((u) => u._id);
    if (eligibleIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'لا أحد ممن اخترتهم يصلح للانتساب إلى الحلقة'
      });
    }

    const currentCount = await User.countDocuments(
      User.inGroupQuery(group.institute, group._id)
    );
    // من كان منتسباً سلفاً لا يُحتسب مرتين في فحص السعة
    const already = await User.countDocuments({
      _id: { $in: eligibleIds },
      ...User.inGroupQuery(group.institute, group._id)
    });
    if (currentCount + eligibleIds.length - already > group.maxStudents) {
      return res.status(400).json({
        success: false,
        message: `الحلقة تتسع لـ ${group.maxStudents} طالباً فقط`
      });
    }

    // الانتساب يُخزَّن في groups داخل عضوية هذه الدار (العضو قد يكون في
    // أكثر من حلقة)، وتبقى group الأساسية لأول حلقة ينتسب لها.
    const result = await User.updateMany(
      { _id: { $in: eligibleIds } },
      { $addToSet: { 'memberships.$[m].groups': group._id } },
      { arrayFilters: [{ 'm.institute': req.user.institute }] }
    );
    // الحلقة الأساسية = أول حلقة (تُستخدم للتسميع والسلوك واللقطة النشطة)
    await User.updateMany(
      {
        _id: { $in: eligibleIds },
        memberships: { $elemMatch: { institute: req.user.institute, group: null } }
      },
      { $set: { 'memberships.$[m].group': group._id } },
      { arrayFilters: [{ 'm.institute': req.user.institute, 'm.group': null }] }
    );
    await User.updateMany(
      { _id: { $in: eligibleIds }, institute: req.user.institute, group: null },
      { $set: { group: group._id } }
    );

    // كل من يُسند للحلقة يدخل محادثتها تلقائياً
    syncCircleRoomAsync(group._id);

    res.status(200).json({
      success: true,
      message: `تم ضمّ ${result.modifiedCount} عضواً إلى الحلقة`,
      data: { assigned: result.modifiedCount }
    });
  } catch (error) {
    logger.error('Error in assignStudents:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إسناد الطلاب' });
  }
};

// @desc    Remove a member from a group
// @route   DELETE /api/groups/:id/students/:studentId
// @access  Private — المدير والمشرف لأي حلقة، والشيخ لحلقته هو
exports.removeStudent = async (req, res) => {
  try {
    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    if (req.user.role === 'teacher' && !isCircleTeacher(group, req.user)) {
      return res.status(403).json({
        success: false,
        message: 'يمكنك إخراج الطلاب من حلقتك أنت فقط'
      });
    }

    const student = await User.findOne({
      _id: req.params.studentId,
      ...User.inGroupQuery(req.user.institute, group._id)
    });
    if (!student) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود في هذه الحلقة' });
    }

    const membership = student.membershipFor(req.user.institute);
    membership.groups = (membership.groups || []).filter(
      (g) => g.toString() !== group._id.toString()
    );
    // إن كانت هذه هي الحلقة الأساسية → التالية تصير الأساسية (أو لا حلقة)
    if (membership.group?.toString() === group._id.toString()) {
      membership.group = membership.groups[0] || null;
    }
    if (student.institute?.toString() === req.user.institute.toString()) {
      student.group = membership.group;
    }
    await student.save();

    // ومن يخرج من الحلقة يخرج من محادثتها
    syncCircleRoomAsync(group._id);

    res.status(200).json({
      success: true,
      message: 'تم إخراج الطالب من الحلقة'
    });
  } catch (error) {
    logger.error('Error in removeStudent:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إخراج الطالب' });
  }
};

// @desc    Delete (deactivate) a group
// @route   DELETE /api/groups/:id
// @access  Private — المدير والمشرف لأي حلقة، والشيخ لحلقته هو فقط
exports.deleteGroup = async (req, res) => {
  try {
    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    // الشيخ لا يحذف إلا حلقة يشرف عليها هو
    if (req.user.role === 'teacher' &&
        group.teacher.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'لا تملك صلاحية حذف حلقة لست شيخها'
      });
    }

    group.isActive = false;
    await group.save();

    // فكّ ارتباط أعضاء هذه الحلقة وحدهم — نحصر البحث بأعضاء دارها
    // (لا مسح شامل للمستخدمين)، ومن بقيت له حلقات تصير أولاها الأساسية
    const members = await User.find({
      memberships: {
        $elemMatch: {
          institute: group.institute,
          $or: [{ group: group._id }, { groups: group._id }]
        }
      }
    }).select('memberships institute group');

    const gid = group._id.toString();
    for (const u of members) {
      const m = u.memberships.find(
        (x) => x.institute?.toString() === group.institute.toString()
      );
      if (!m) continue;
      m.groups = (m.groups || []).filter((g) => g.toString() !== gid);
      if (m.group?.toString() === gid) m.group = m.groups[0] || null;
      if (u.institute?.toString() === group.institute.toString()) {
        u.group = m.group;
      }
      await u.save();
    }

    // وتُحذف محادثة الحلقة معها
    deleteCircleRoom(group._id).catch(() => {});

    res.status(200).json({
      success: true,
      message: 'تم حذف الحلقة'
    });
  } catch (error) {
    logger.error('Error in deleteGroup:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الحلقة' });
  }
};

// @desc    إلغاء لقاء الحلقة في تاريخ محدد أو تأجيله + إشعار طلابها حصراً
// @route   POST /api/groups/:id/cancel
// @access  Private (شيخ الحلقة، المشرف، المدير)
//
// `postponedTo` ("HH:MM") يجعلها تأجيلاً بدل الإلغاء التامّ، و
// `postponedDate` ينقلها إلى يومٍ آخر — ويتبعهما التذكيرُ إلى موضعه
// الجديد يوماً وساعة.
exports.cancelSession = async (req, res) => {
  try {
    const { date, note } = req.body;
    if (!date) {
      return res.status(400).json({ success: false, message: 'حدد تاريخ اللقاء الملغى' });
    }

    let postponedTo = String(req.body.postponedTo || '').trim() || null;
    if (postponedTo && !/^([01]?\d|2[0-3]):[0-5]\d$/.test(postponedTo)) {
      return res.status(400).json({ success: false, message: 'وقت التأجيل غير صحيح' });
    }

    // يومُ النقل — إن ذُكر صار التأجيلُ إلى يومٍ آخر
    let postponedDate = null;
    const rawTo = String(req.body.postponedDate || '').trim();
    if (rawTo) {
      const parsed = new Date(rawTo);
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ success: false, message: 'تاريخ التأجيل غير صحيح' });
      }
      parsed.setUTCHours(0, 0, 0, 0);
      postponedDate = parsed;
    }

    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    // الشيخ يلغي حلقاته فقط؛ المشرف/المدير أي حلقة
    const isManager = ['super_admin', 'admin'].includes(req.user.role);
    if (!isManager && group.teacher.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: 'يمكنك إلغاء لقاءات حلقاتك فقط' });
    }

    // تطبيع التاريخ لمنتصف ليل اليوم (لمنع تكرار الإلغاء لنفس اليوم)
    const day = new Date(date);
    day.setUTCHours(0, 0, 0, 0);
    if (Number.isNaN(day.getTime())) {
      return res.status(400).json({ success: false, message: 'تاريخ اللقاء غير صحيح' });
    }

    // نقلٌ إلى اليوم نفسِه ليس نقلاً — هو تأجيلُ ساعةٍ فيه
    if (postponedDate && postponedDate.getTime() === day.getTime()) {
      postponedDate = null;
    }
    /**
     * ولا يُنقَل اللقاءُ إلى ما مضى — **بيوم الدار لا بيوم الخادم**.
     *
     * وكان يُقاس بـ`Date.now()` ناقصَ يوم: هامشٌ خشنٌ يقبل يوماً انقضى
     * في دارٍ متقدّمةٍ على UTC، ويردّ يومَ الدار نفسَه في دارٍ متأخّرةٍ
     * عنه. وهو الموضعُ الوحيد في هذا الطلب الذي لم يأخذ حظَّه من
     * `zonedDayStart` — فأخذه.
     */
    const inst = await Institute.findById(req.user.institute)
      .select('settings.timezone').lean();
    const zone = inst?.settings?.timezone || DEFAULT_TZ;
    if (postponedDate && postponedDate < zonedDayStart(new Date(), zone)) {
      return res.status(400).json({
        success: false,
        message: 'لا يُنقَل اللقاء إلى يومٍ مضى'
      });
    }

    /**
     * ولا يُكتب يومٌ بلا ساعة.
     *
     * فالسجلُّ يصف نفسَه: من قرأه بعد شهرٍ لا يرجع إلى جدول الحلقة
     * ليعرف متى وقع اللقاء — وقد يكون الجدولُ نفسُه تبدّل بعده. فإن لم
     * يذكر الشيخُ ساعةً أُخذت ساعةُ اللقاء الأصلي وكُتبت صريحة.
     */
    if (postponedDate && !postponedTo) {
      const dayName = DAY_NAMES[day.getUTCDay()];
      const slot = (group.schedule || []).find((s) => s.day === dayName);
      postponedTo = slot?.startTime || null;
      if (!postponedTo) {
        return res.status(400).json({
          success: false,
          message: 'حدّد ساعة اللقاء المنقول — لا موعدَ لهذه الحلقة في يومه'
        });
      }
    }

    // قرار اليوم يُستبدل لا يُرفض: من أجّل ثم رأى الإلغاء أولى، أو أجّل
    // إلى ساعةٍ ثم بدا له غيرها، يكتب قراره الأخير على الأول
    const existing = await SessionCancellation.findOne({
      group: group._id,
      date: day
    }).lean();
    if (existing && !existing.postponedTo && !postponedTo) {
      return res.status(409).json({ success: false, message: 'لقاء هذا اليوم ملغى مسبقاً' });
    }

    let cancellation;
    try {
      cancellation = await SessionCancellation.findOneAndUpdate(
        { group: group._id, date: day },
        {
          $set: {
            institute: req.user.institute,
            postponedTo,
            postponedDate,
            note: (note || '').trim(),
            cancelledBy: req.user._id
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
      );
    } catch (e) {
      // سباقُ إدخالٍ متزامن — والقرار الآخر قد سبق فلا يُكتب فوقه
      if (e.code === 11000) {
        return res.status(409).json({ success: false, message: 'لقاء هذا اليوم ملغى مسبقاً' });
      }
      throw e;
    }

    // إشعار أعضاء الحلقة حصراً (وأولياء أمورهم)
    const students = await User.find(
      User.inGroupQuery(group.institute, group._id)
    ).select('_id parentId');
    const recipients = [];
    students.forEach((s) => {
      recipients.push(s._id);
      if (s.parentId) recipients.push(s.parentId);
    });

    const dateStr = day.toISOString().slice(0, 10);
    const toStr = postponedDate
      ? postponedDate.toISOString().slice(0, 10)
      : null;
    // ويُقال للطالب أين صار لقاؤه لا أنه أُجّل وحسب: «الاثنين ٦:٠٠»
    // خبرٌ يُعمَل به، و«أُجّل» خبرٌ يُسأل عنه
    const whereTo = toStr
      ? `إلى يوم ${toStr} الساعة ${postponedTo}`
      : `إلى الساعة ${postponedTo}`;
    if (recipients.length > 0) {
      notify({
        recipient: recipients,
        sender: req.user._id,
        type: 'general',
        title: postponedTo
          ? `${toStr ? 'نقل' : 'تأجيل'} لقاء ${group.name}`
          : `إلغاء لقاء ${group.name}`,
        message: postponedTo
          ? `لقاء حلقة ${group.name} ليوم ${dateStr} `
            + `${toStr ? 'نُقل' : 'أُجّل'} ${whereTo}.${note ? ' ' + note : ''}`
          : `أُلغي لقاء حلقة ${group.name} ليوم ${dateStr}.${note ? ' ' + note : ''}`,
        data: { deepLink: `/groups/${group._id}` }
      }).catch(() => {});
    }

    res.status(201).json({
      success: true,
      message: postponedTo
        ? `تم ${toStr ? 'نقل' : 'تأجيل'} اللقاء ${whereTo}`
          + ` وإشعار ${students.length} طالباً`
        : `تم إلغاء اللقاء وإشعار ${students.length} طالباً`,
      data: cancellation
    });
  } catch (error) {
    logger.error('Error in cancelSession:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إلغاء اللقاء' });
  }
};

// @desc    قائمة اللقاءات الملغاة لحلقة (المستقبلية والحديثة)
// @route   GET /api/groups/:id/cancellations
// @access  Private (institute members)
exports.getCancellations = async (req, res) => {
  try {
    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute }).select('_id');
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    const cancellations = await SessionCancellation.find({ group: group._id })
      .populate('cancelledBy', 'name')
      .sort({ date: -1 })
      .limit(60)
      .lean();

    res.status(200).json({ success: true, count: cancellations.length, data: cancellations });
  } catch (error) {
    logger.error('Error in getCancellations:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب اللقاءات الملغاة' });
  }
};

/**
 * مواعيد حلقات العضو القادمة — منها يُبنى عدّاد «كم بقي للحلقة».
 *
 * موعد الحلقة كان مكتوباً في صفحة الحلقة وحدها: من أراد أن يعرف متى
 * حلقته فتح الحلقة وقرأ «الثلاثاء ٤:٠٠»، ثم حسب بنفسه كم بقي. وأكثر
 * من يسأل هذا السؤال هم الصغار.
 *
 * ونُعيد **مواعيد** لا موعداً واحداً، ونبدأ من أمس: القرار في «هل مضى
 * موعد اليوم؟» يحتاج ساعة الطالب لا ساعة الخادم — وقد يفترقان يوماً
 * كاملاً إن تباعدت المناطق. فالخادم يُعطي التقويم، والجهاز يختار أوّل
 * ما لم يمضِ بساعته هو.
 *
 * ويُطرح الملغى ويُحوَّل المؤجَّل إلى وقته الجديد: عدّادٌ يعدّ إلى لقاءٍ
 * أُلغي أسوأ من لا عدّاد.
 */
const DAY_NAMES = [
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'
];

// نافذة البحث: أسبوعان يكفيان لأيّ جدولٍ أسبوعي، ولو كان لقاءً واحداً
const LOOKAHEAD_DAYS = 15;
const MAX_SLOTS = 6;

// @desc    مواعيد حلقات العضو القادمة (تقويماً ووقتاً) بعد طرح الملغى
// @route   GET /api/groups/my-sessions
// @access  Private (كل عضو — يخصّ حلقاته هو)
exports.getMySessions = async (req, res) => {
  try {
    // حلقاته انتساباً **وحلقاته شياخةً**: الشيخ يحضر حلقته كما يحضرها
    // طلابه، وهو ليس منتسباً إليها بالضرورة — فحصرُ الأمر على العضوية
    // كان يحرمه من عدّاد حلقته هو
    const groupIds = req.user.groupIdsFor(req.user.institute);

    const groups = await Group.find({
      institute: req.user.institute,
      isActive: { $ne: false },
      $or: [
        { _id: { $in: groupIds } },
        { teacher: req.user._id }
      ]
    }).select('name schedule').lean();
    if (groups.length === 0) {
      return res.status(200).json({ success: true, data: [] });
    }

    // من أمس: ساعة الطالب قد تسبق ساعة الخادم أو تتأخّر عنها
    const now = new Date();
    const start = new Date(Date.UTC(
      now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
    const end = new Date(start.getTime() + LOOKAHEAD_DAYS * 86400000);

    // القراراتُ تُقرأ بيومها **وبيوم نقلها**: لقاءٌ نُقل من الاثنين إلى
    // الأربعاء يُطرَح من الأول ويُزاد في الثاني، وليس في جدول الحلقة
    // للأربعاء موعدٌ يُعلَّق عليه
    const decisions = await SessionCancellation.find({
      group: { $in: groups.map((g) => g._id) },
      $or: [
        { date: { $gte: start, $lte: end } },
        { postponedDate: { $gte: start, $lte: end } }
      ]
    }).select('group date postponedTo postponedDate').lean();

    const iso10 = (d) => new Date(d).toISOString().slice(0, 10);
    const decisionOf = new Map(
      decisions.map((d) => [`${d.group}:${iso10(d.date)}`, d])
    );
    /** ما نُقل إلى يومٍ: مفتاحُه الحلقةُ ويومُ وصوله */
    const movedInto = new Map();
    for (const d of decisions) {
      if (!d.postponedDate || !d.postponedTo) continue;
      const key = `${d.group}:${iso10(d.postponedDate)}`;
      if (!movedInto.has(key)) movedInto.set(key, []);
      movedInto.get(key).push(d);
    }

    const slots = [];
    for (let i = 0; i < LOOKAHEAD_DAYS; i++) {
      const day = new Date(start.getTime() + i * 86400000);
      const iso = day.toISOString().slice(0, 10);
      const dayName = DAY_NAMES[day.getUTCDay()];

      for (const group of groups) {
        const decision = decisionOf.get(`${group._id}:${iso}`);
        // ملغىً بلا تأجيل، أو منقولٌ إلى يومٍ آخر: لا لقاء هنا
        const movedAway = !!decision?.postponedDate;
        if (!(decision && (!decision.postponedTo || movedAway))) {
          for (const entry of group.schedule || []) {
            if (entry.day !== dayName || !entry.startTime) continue;
            slots.push({
              groupId: group._id.toString(),
              groupName: group.name,
              date: iso,
              day: dayName,
              startTime: decision?.postponedTo || entry.startTime,
              endTime: decision?.postponedTo ? null : (entry.endTime || null),
              postponed: !!decision?.postponedTo
            });
          }
        }

        for (const m of movedInto.get(`${group._id}:${iso}`) || []) {
          slots.push({
            groupId: group._id.toString(),
            groupName: group.name,
            date: iso,
            day: dayName,
            startTime: m.postponedTo,
            endTime: null,
            postponed: true,
            movedFrom: iso10(m.date)
          });
        }
      }
    }

    slots.sort((a, b) =>
      a.date === b.date
        ? a.startTime.localeCompare(b.startTime)
        : a.date.localeCompare(b.date));

    res.status(200).json({ success: true, data: slots.slice(0, MAX_SLOTS) });
  } catch (error) {
    logger.error('Error in getMySessions:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب المواعيد' });
  }
};
