const Group = require('../models/Group');
const User = require('../models/User');
const logger = require('../utils/logger');
const { createChatToken } = require('../utils/firebaseAdmin');
const { syncCircleRoom, roomId } = require('../services/chatRooms');
const { pushToRecipients } = require('../utils/notify');

// @desc    إصدار رمز Firebase مخصّص للمستخدم لتوثيق المحادثات (Firestore)
// @route   POST /api/chat/token
// @access  Private (institute members)
exports.getChatToken = async (req, res) => {
  try {
    const user = req.user;

    // حلقات المستخدم في الدار (لتكوين/عضوية شات الحلقة على العميل)
    let groupIds = [];
    if (['super_admin', 'admin'].includes(user.role)) {
      const groups = await Group.find({ institute: user.institute }).select('_id');
      groupIds = groups.map((g) => g._id.toString());
    } else if (user.role === 'teacher') {
      const groups = await Group.find({
        institute: user.institute,
        teacher: user._id
      }).select('_id');
      groupIds = groups.map((g) => g._id.toString());
    } else {
      // العضو قد ينتسب لأكثر من حلقة — كلها تدخل محادثاتها
      groupIds = user.groupIdsFor ? user.groupIdsFor(user.institute) : [];
    }

    const token = await createChatToken(user._id, {
      institute: user.institute?.toString() || null,
      role: user.role,
      // مالك الدار — تعتمده قواعد Firestore مباشرةً فلا يكفي إخفاء الأزرار
      owner: user.role === 'super_admin',
      // حلقات الشيخ: بها تسمح له القواعد بالكتم والطرد داخل حلقاته فقط.
      // نحدّها بـ 20 لأن حجم claims الرمز المخصّص محدود (~1KB).
      groups: groupIds.slice(0, 20)
    });

    res.status(200).json({
      success: true,
      data: {
        token,
        uid: user._id.toString(),
        name: user.name,
        avatar: user.avatar || null,
        institute: user.institute?.toString() || null,
        role: user.role,
        groupIds
      }
    });
  } catch (error) {
    if (error.message === 'FIREBASE_NOT_CONFIGURED') {
      return res.status(503).json({
        success: false,
        message: 'خدمة المحادثات غير مُهيّأة على الخادم'
      });
    }
    logger.error('Error in getChatToken:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تهيئة المحادثات' });
  }
};

/**
 * من يستطيع هذا المستخدم مراسلته داخل داره — يُحسب على الخادم لا على العميل:
 *  - المدير والمشرف: كل أعضاء الدار
 *  - الشيخ: طلاب حلقاته + إدارة الدار
 *  - الطالب/ولي الأمر: أعضاء حلقته فقط (شيخ الحلقة وزملاؤه)
 *
 * الطالب بلا حلقة لا يرى أحداً — وهذا مقصود: لا يجوز أن يتصفّح كل أعضاء الدار.
 */
const chatDirectoryFor = async (user) => {
  const institute = user.institute;
  if (!institute) return [];
  const role = user.role;

  if (['super_admin', 'admin'].includes(role)) {
    return User.find(User.memberQuery(institute));
  }

  if (role === 'teacher') {
    // حلقاته التي يشرف عليها + الحلقات التي انتسب إليها طالباً
    const taught = await Group.find({ institute, teacher: user._id }).select('_id');
    const enrolled = user.groupIdsFor ? user.groupIdsFor(institute) : [];
    const groupIds = [
      ...taught.map((g) => g._id.toString()),
      ...enrolled
    ].filter((id, i, all) => all.indexOf(id) === i);

    const or = [
      { memberships: { $elemMatch: { institute, group: { $in: groupIds } } } },
      { memberships: { $elemMatch: { institute, groups: { $in: groupIds } } } },
      { memberships: { $elemMatch: { institute, role: { $in: ['super_admin', 'admin'] } } } }
    ];
    // شيوخ الحلقات التي ينتسب إليها طالباً
    if (enrolled.length) {
      const enrolledGroups = await Group.find({ _id: { $in: enrolled } }).select('teacher');
      const teacherIds = enrolledGroups.map((g) => g.teacher).filter(Boolean);
      if (teacherIds.length) or.push({ _id: { $in: teacherIds } });
    }
    return User.find({ isActive: true, $or: or });
  }

  // طالب أو ولي أمر: أعضاء حلقاته وشيوخها
  const groupIds = user.groupIdsFor ? user.groupIdsFor(institute) : [];
  if (groupIds.length === 0) return [];

  const groups = await Group.find({ _id: { $in: groupIds } }).select('teacher');
  const teacherIds = groups.map((g) => g.teacher).filter(Boolean);
  const or = [
    { memberships: { $elemMatch: { institute, group: { $in: groupIds } } } },
    { memberships: { $elemMatch: { institute, groups: { $in: groupIds } } } }
  ];
  if (teacherIds.length) or.push({ _id: { $in: teacherIds } });

  return User.find({ isActive: true, $or: or });
};

// @desc    قائمة من يجوز للمستخدم مراسلته (مُقيَّدة بدوره وحلقته)
// @route   GET /api/chat/directory
// @access  Private (institute members)
exports.getDirectory = async (req, res) => {
  try {
    const user = req.user;
    const institute = user.institute;

    const members = await chatDirectoryFor(user);
    const myId = user._id.toString();

    const data = members
      .filter((m) => m._id.toString() !== myId)
      .map((m) => {
        const membership = (m.memberships || []).find(
          (x) => x.institute?.toString() === institute?.toString()
        );
        return {
          _id: m._id,
          name: m.name,
          avatar: m.avatar || null,
          role: membership?.role || 'student',
          group: membership?.group || null
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));

    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    logger.error('Error in getDirectory:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب جهات المراسلة' });
  }
};

// @desc    ضمان وجود غرفة محادثة الحلقة وصحّة أعضائها ثم إعادة معرّفها
// @route   POST /api/chat/rooms/circle/:groupId
// @access  Private (عضو الحلقة أو شيخها أو الإدارة)
//
// الغرفة تُنشأ تلقائياً عند تغيّر الحلقة، لكن الحلقات التي أُنشئت قبل هذه
// الميزة — أو التي تعثّرت مزامنتها — تبقى بلا غرفة، فيفتح الطالب محادثة
// فارغة بلا اسم. هذه النقطة تُصلحها عند أول فتح.
exports.ensureCircleRoom = async (req, res) => {
  try {
    const { groupId } = req.params;
    const user = req.user;

    const group = await Group.findOne({
      _id: groupId,
      institute: user.institute
    }).select('_id teacher');
    if (!group) {
      return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
    }

    const isManager = ['super_admin', 'admin'].includes(user.role);
    const isItsTeacher = group.teacher?.toString() === user._id.toString();
    const isMember = user.isInGroup
      ? user.isInGroup(user.institute, group._id)
      : false;
    if (!isManager && !isItsTeacher && !isMember) {
      return res.status(403).json({
        success: false,
        message: 'هذه المحادثة لأعضاء الحلقة'
      });
    }

    await syncCircleRoom(group._id);

    res.status(200).json({
      success: true,
      data: { chatId: roomId(group._id) }
    });
  } catch (error) {
    logger.error('Error in ensureCircleRoom:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تهيئة المحادثة' });
  }
};

// @desc    إرسال Push لمستلمي رسالة محادثة (push فقط، بلا تخزين)
// @route   POST /api/chat/notify
// @access  Private (institute members)
exports.notifyMessage = async (req, res) => {
  try {
    const { recipientIds, title, body, chatId } = req.body;
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      return res.status(200).json({ success: true }); // لا مستلمين
    }

    // نتأكد أن المستلمين أعضاء في دار المرسِل (حماية) ونستبعد المرسِل
    const members = await User.find({
      _id: { $in: recipientIds },
      ...User.memberQuery(req.user.institute)
    }).select('_id');
    const targets = members
      .map((m) => m._id.toString())
      .filter((id) => id !== req.user._id.toString());

    // إرسال في الخلفية — لا نُبطئ استجابة العميل
    pushToRecipients(targets, {
      title: (title || 'رسالة جديدة').toString().slice(0, 80),
      body: (body || '').toString().slice(0, 120),
      data: chatId ? { deepLink: `/chat/${chatId}` } : {}
    }).catch(() => {});

    res.status(200).json({ success: true, data: { sent: targets.length } });
  } catch (error) {
    logger.error('Error in notifyMessage:', { error: error.message });
    res.status(200).json({ success: true }); // الإشعار ثانوي — لا نُفشل الإرسال
  }
};
