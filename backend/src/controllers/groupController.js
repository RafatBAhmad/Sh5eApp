const Group = require('../models/Group');
const User = require('../models/User');
const SessionCancellation = require('../models/SessionCancellation');
const logger = require('../utils/logger');
const { notify } = require('../utils/notify');
const {
  syncCircleRoomAsync,
  deleteCircleRoom,
  roomId
} = require('../services/chatRooms');

// @desc    List institute groups
// @route   GET /api/groups
// @access  Private (institute members)
exports.getGroups = async (req, res) => {
  try {
    // الطالب وولي الأمر يريان حلقتهما فقط؛ الشيخ حلقاته؛ الإدارة الكل
    const filter = { institute: req.user.institute, isActive: true };
    if (['student', 'parent'].includes(req.user.role)) {
      const mine = req.user.membershipFor(req.user.institute)?.group;
      if (!mine) return res.status(200).json({ success: true, count: 0, data: [] });
      filter._id = mine;
    }

    const groups = await Group.find(filter)
      .populate('teacher', 'name')
      .sort({ name: 1 })
      .lean();

    // Attach student counts in one query (عبر سجل العضويات)
    const counts = await User.aggregate([
      { $match: { isActive: true, 'memberships.institute': req.user.institute } },
      { $unwind: '$memberships' },
      {
        $match: {
          'memberships.institute': req.user.institute,
          'memberships.role': 'student',
          'memberships.group': { $ne: null }
        }
      },
      { $group: { _id: '$memberships.group', count: { $sum: 1 } } }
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

    // الطالب وولي الأمر لا يريان إلا حلقتهما
    if (['student', 'parent'].includes(req.user.role)) {
      const mine = req.user.membershipFor(req.user.institute)?.group;
      if (!mine || mine.toString() !== group._id.toString()) {
        return res.status(403).json({
          success: false,
          message: 'لا تملك صلاحية عرض هذه الحلقة'
        });
      }
    }

    const students = await User.find({
      memberships: { $elemMatch: { group: group._id, role: 'student' } },
      isActive: true
    }).select('name phoneNumber avatar').sort({ name: 1 }).lean();

    // أرقام الهواتف للإدارة وشيخ الحلقة فقط — الطالب يرى الأسماء
    // ويراسل عبر التطبيق، فلا حاجة لكشف أرقام زملائه.
    const isManager = ['super_admin', 'admin'].includes(req.user.role);
    const isOwnTeacher =
      group.teacher?._id?.toString() === req.user._id.toString();
    const showPhones = isManager || isOwnTeacher;

    const scrub = (u) => (showPhones ? u : { ...u, phoneNumber: undefined });

    res.status(200).json({
      success: true,
      data: {
        ...group,
        teacher: group.teacher ? scrub(group.teacher) : null,
        students: students.map(scrub),
        studentsCount: students.length,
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
exports.updateGroup = async (req, res) => {
  try {
    const { name, description, teacherId, schedule, maxStudents, isActive, semesterOverride, term } = req.body;

    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    // الشيخ يضبط حلقته هو: المواعيد وتواريخ الفصل والوصف — لا الشيخ
    // ولا السعة ولا التفعيل، فتلك قرارات إدارة الدار.
    const isOwnTeacher = req.user.role === 'teacher' &&
      group.teacher.toString() === req.user._id.toString();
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
          message: 'الشيخ يعدّل مواعيد الدوام وتواريخ الفصل والوصف فقط'
        });
      }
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
    if (schedule) group.schedule = schedule;
    if (maxStudents) group.maxStudents = maxStudents;
    if (isActive !== undefined) group.isActive = isActive;

    await group.save();
    await group.populate('teacher', 'name');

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

// @desc    Assign students to a group
// @route   POST /api/groups/:id/students
// @access  Private (super_admin, admin)
exports.assignStudents = async (req, res) => {
  try {
    const { studentIds } = req.body;

    const group = await Group.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    const currentCount = await User.countDocuments({
      memberships: { $elemMatch: { group: group._id, role: 'student' } },
      isActive: true
    });
    if (currentCount + studentIds.length > group.maxStudents) {
      return res.status(400).json({
        success: false,
        message: `الحلقة تتسع لـ ${group.maxStudents} طالباً فقط`
      });
    }

    // الحلقة تُخزَّن داخل عضوية هذه الدار تحديداً + مزامنة اللقطة النشطة
    const result = await User.updateMany(
      {
        _id: { $in: studentIds },
        ...User.memberQuery(req.user.institute, 'student')
      },
      { $set: { 'memberships.$[m].group': group._id } },
      { arrayFilters: [{ 'm.institute': req.user.institute }] }
    );
    await User.updateMany(
      { _id: { $in: studentIds }, institute: req.user.institute },
      { $set: { group: group._id } }
    );

    // كل من يُسند للحلقة يدخل محادثتها تلقائياً
    syncCircleRoomAsync(group._id);

    res.status(200).json({
      success: true,
      message: `تم إسناد ${result.modifiedCount} طالباً إلى الحلقة`,
      data: { assigned: result.modifiedCount }
    });
  } catch (error) {
    logger.error('Error in assignStudents:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إسناد الطلاب' });
  }
};

// @desc    Remove a student from a group
// @route   DELETE /api/groups/:id/students/:studentId
// @access  Private (super_admin, admin)
exports.removeStudent = async (req, res) => {
  try {
    const result = await User.updateOne(
      {
        _id: req.params.studentId,
        memberships: {
          $elemMatch: { institute: req.user.institute, group: req.params.id }
        }
      },
      { $set: { 'memberships.$[m].group': null } },
      { arrayFilters: [{ 'm.institute': req.user.institute }] }
    );
    await User.updateOne(
      { _id: req.params.studentId, institute: req.user.institute, group: req.params.id },
      { $set: { group: null } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود في هذه الحلقة' });
    }

    // ومن يخرج من الحلقة يخرج من محادثتها
    syncCircleRoomAsync(req.params.id);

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

    // Detach students from the deactivated group (العضويات + اللقطة النشطة)
    await User.updateMany(
      { 'memberships.group': group._id },
      { $set: { 'memberships.$[m].group': null } },
      { arrayFilters: [{ 'm.group': group._id }] }
    );
    await User.updateMany({ group: group._id }, { $set: { group: null } });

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

// @desc    إلغاء لقاء الحلقة في تاريخ محدد + إشعار طلابها حصراً
// @route   POST /api/groups/:id/cancel
// @access  Private (شيخ الحلقة، المشرف، المدير)
exports.cancelSession = async (req, res) => {
  try {
    const { date, note } = req.body;
    if (!date) {
      return res.status(400).json({ success: false, message: 'حدد تاريخ اللقاء الملغى' });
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

    let cancellation;
    try {
      cancellation = await SessionCancellation.create({
        group: group._id,
        institute: req.user.institute,
        date: day,
        note: (note || '').trim(),
        cancelledBy: req.user._id
      });
    } catch (e) {
      if (e.code === 11000) {
        return res.status(409).json({ success: false, message: 'لقاء هذا اليوم ملغى مسبقاً' });
      }
      throw e;
    }

    // إشعار طلاب الحلقة حصراً (وأولياء أمورهم)
    const students = await User.find({
      memberships: { $elemMatch: { group: group._id, role: 'student' } },
      isActive: true
    }).select('_id parentId');
    const recipients = [];
    students.forEach((s) => {
      recipients.push(s._id);
      if (s.parentId) recipients.push(s.parentId);
    });

    const dateStr = day.toISOString().slice(0, 10);
    if (recipients.length > 0) {
      notify({
        recipient: recipients,
        sender: req.user._id,
        type: 'general',
        title: `إلغاء لقاء ${group.name}`,
        message: `أُلغي لقاء حلقة ${group.name} ليوم ${dateStr}.${note ? ' ' + note : ''}`,
        data: { deepLink: `/groups/${group._id}` }
      }).catch(() => {});
    }

    res.status(201).json({
      success: true,
      message: `تم إلغاء اللقاء وإشعار ${students.length} طالباً`,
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
