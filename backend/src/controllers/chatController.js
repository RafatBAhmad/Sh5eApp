const Group = require('../models/Group');
const Institute = require('../models/Institute');
const User = require('../models/User');
const logger = require('../utils/logger');
const { createChatToken } = require('../utils/firebaseAdmin');
const {
  syncCircleRoom,
  syncGeneralRoom,
  createCustomRoom,
  editRoomMembers,
  roomId,
  readRoom
} = require('../services/chatRooms');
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
 * حلقات المستخدم التي يراها في محادثاته — بها يُحسب دليل المراسلة وصور
 * الغرف معاً، فلا يدرج تعريفُ النطاق في موضعين فيختلفا.
 *
 * ملاحظة: هذه ليست حلقات «الإشراف». رمز المحادثات المخصّص يحمل حلقات
 * الشيخ التي يُدرّسها وحدها، لأن قواعد Firestore تمنحه فيها الكتم والطرد —
 * فلا تُوسَّع بما انتسب إليه طالباً.
 */
const scopedGroupIds = async (user) => {
  const institute = user.institute;
  if (!institute) return [];
  const enrolled = user.groupIdsFor ? user.groupIdsFor(institute) : [];

  if (['super_admin', 'admin'].includes(user.role)) {
    const all = await Group.find({ institute }).select('_id').lean();
    return all.map((g) => g._id.toString());
  }

  if (user.role === 'teacher') {
    const taught = await Group.find({ institute, teacher: user._id })
      .select('_id')
      .lean();
    return [...taught.map((g) => g._id.toString()), ...enrolled].filter(
      (id, i, all) => all.indexOf(id) === i
    );
  }

  return enrolled;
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
    const groupIds = await scopedGroupIds(user);
    const enrolled = user.groupIdsFor ? user.groupIdsFor(institute) : [];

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
    // من حظرتَهم لا يظهرون في دليل المراسلة — فلا تبدأ معهم محادثة
    const blocked = new Set(
      (user.blockedUsers || []).map((id) => id.toString())
    );

    const data = members
      .filter((m) => m._id.toString() !== myId && !blocked.has(m._id.toString()))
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

// @desc    صور غرف المحادثات: صورة كل حلقة يراها المستخدم + شعار الدار
// @route   GET /api/chat/room-images
// @access  Private (أعضاء الدار)
//
// لا تُخزَّن الصور في وثائق Firestore: الصورة Data URI بمئات الكيلوبايتات،
// ووثيقة الغرفة تُبثّ كاملةً إلى كل عضو مع كل رسالة جديدة — فتتضخّم كلفة
// المحادثة بلا داعٍ. التطبيق يجلبها من هنا مرةً واحدة لكل جلسة.
exports.getRoomImages = async (req, res) => {
  try {
    const user = req.user;
    const institute = user.institute;

    // النطاق نفسه الذي يحكم دليل المراسلة: من لا يرى الحلقة لا تصله صورتها
    const groupIds = await scopedGroupIds(user);

    const [groups, inst] = await Promise.all([
      Group.find({ _id: { $in: groupIds } }).select('image').lean(),
      Institute.findById(institute).select('logo').lean()
    ]);

    const data = {};
    for (const g of groups) {
      if (g.image) data[roomId(g._id)] = g.image;
    }
    if (inst && inst.logo) data[`general_${institute.toString()}`] = inst.logo;

    res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error('Error in getRoomImages:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب صور المحادثات' });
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

    // نُبلّغ إن تعذّرت التهيئة بدل إعادة معرّف غرفة لا وجود لها — كان
    // ذلك يُظهر للطالب «تعذّر فتح المحادثة» بلا سبب مفهوم
    const created = await syncCircleRoom(group._id);
    if (created === false) {
      return res.status(503).json({
        success: false,
        message: 'خدمة المحادثات غير مُهيّأة على الخادم'
      });
    }

    res.status(200).json({
      success: true,
      data: { chatId: roomId(group._id) }
    });
  } catch (error) {
    logger.error('Error in ensureCircleRoom:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تهيئة المحادثة' });
  }
};


// @desc    ضمان وجود غرفة الدار العامة وضمّ كل الأعضاء إليها
// @route   POST /api/chat/rooms/general
// @access  Private (أعضاء الدار)
//
// عضويتها تُحسب على الخادم من قاعدة البيانات، فمن ينضم للدار يجدها جاهزة
// وفيه — دون أن يعتمد ذلك على جهاز أحد الأعضاء.
exports.ensureGeneralRoom = async (req, res) => {
  try {
    const ready = await syncGeneralRoom(req.user.institute);
    if (ready === false) {
      return res.status(503).json({
        success: false,
        message: 'خدمة المحادثات غير مُهيّأة على الخادم'
      });
    }

    res.status(200).json({
      success: true,
      data: { chatId: `general_${req.user.institute.toString()}` }
    });
  } catch (error) {
    logger.error('Error in ensureGeneralRoom:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تهيئة المحادثة' });
  }
};

// @desc    إنشاء مجموعة مخصّصة — الخادم يتحقق من كل عضو فيها
// @route   POST /api/chat/rooms/custom
// @access  Private (super_admin, admin, teacher)
//
// لا يُقبل في المجموعة إلا من يجوز للمُنشئ مراسلته أصلاً (نفس نطاق دليل
// المراسلة)، فلا يستطيع أحد أن يضع طالباً في مجموعة ليست له.
exports.createGroupRoom = async (req, res) => {
  try {
    const { name, memberIds } = req.body;

    const allowed = await chatDirectoryFor(req.user);
    const { id } = await createCustomRoom({
      creator: req.user,
      name,
      memberIds,
      allowedIds: allowed.map((u) => u._id)
    });

    res.status(201).json({ success: true, data: { chatId: id } });
  } catch (error) {
    if (error.message === 'MEMBERS_OUT_OF_SCOPE') {
      return res.status(403).json({
        success: false,
        message: 'بعض من اخترتهم خارج نطاق مراسلتك'
      });
    }
    if (error.message === 'NO_MEMBERS') {
      return res.status(400).json({
        success: false,
        message: 'اختر عضواً واحداً على الأقل'
      });
    }
    if (error.message === 'FIREBASE_NOT_CONFIGURED') {
      return res.status(503).json({
        success: false,
        message: 'خدمة المحادثات غير مُهيّأة على الخادم'
      });
    }
    logger.error('Error in createGroupRoom:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء المجموعة' });
  }
};


// @desc    ضمّ أعضاء لمجموعة مخصّصة أو إخراجهم منها
// @route   POST   /api/chat/rooms/:chatId/members      { userIds }
// @route   DELETE /api/chat/rooms/:chatId/members/:userId
// @access  Private (منشئ المجموعة أو إدارة الدار)
//
// يجريه الخادم كما الإنشاء: لا يكتب الجهاز قائمة أعضاء بنفسه، ولا يُضمّ
// إلا من هو ضمن نطاق مراسلة المُنفِّذ.
const editMembers = (action) => async (req, res) => {
  try {
    const userIds = action === 'add'
      ? req.body.userIds
      : [req.params.userId];

    const allowed = action === 'add' ? await chatDirectoryFor(req.user) : [];

    const { members } = await editRoomMembers({
      chatId: req.params.chatId,
      actor: req.user,
      action,
      userIds,
      allowedIds: allowed.map((u) => u._id)
    });

    res.status(200).json({
      success: true,
      message: action === 'add' ? 'تمت إضافة الأعضاء' : 'تم إخراج العضو',
      data: { count: members.length }
    });
  } catch (error) {
    const known = {
      ROOM_NOT_FOUND: [404, 'المحادثة غير موجودة'],
      ROOM_NOT_EDITABLE: [400, 'أعضاء محادثة الحلقة يُداروَن من شاشة الحلقة'],
      NOT_ALLOWED: [403, 'يديـر الأعضاء منشئ المجموعة أو إدارة الدار'],
      MEMBERS_OUT_OF_SCOPE: [403, 'بعض من اخترتهم خارج نطاق مراسلتك'],
      CANNOT_REMOVE_ADMIN: [400, 'لا يمكن إخراج منشئ المجموعة'],
      NO_MEMBERS: [400, 'حدد عضواً واحداً على الأقل'],
      FIREBASE_NOT_CONFIGURED: [503, 'خدمة المحادثات غير مُهيّأة على الخادم']
    }[error.message];
    if (known) {
      return res.status(known[0]).json({ success: false, message: known[1] });
    }
    logger.error('Error in editMembers:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تعديل الأعضاء' });
  }
};

exports.addRoomMembers = editMembers('add');
exports.removeRoomMember = editMembers('remove');


// @desc    مزامنة كل غرف الدار دفعةً واحدة (العامة + كل الحلقات)
// @route   POST /api/chat/rooms/sync
// @access  Private (super_admin, admin)
//
// بطلب واحد بدل طلب لكل حلقة. تلزم لتصحيح الغرف القائمة بعد أي تغيير في
// قواعد العضوية — مثل ضمّ مالك الدار إلى محادثات كل حلقاتها.
exports.syncAllRooms = async (req, res) => {
  try {
    const groups = await Group.find({ institute: req.user.institute })
      .select('_id')
      .lean();

    const ready = await syncGeneralRoom(req.user.institute);
    if (ready === false) {
      return res.status(503).json({
        success: false,
        message: 'خدمة المحادثات غير مُهيّأة على الخادم'
      });
    }

    let circles = 0;
    for (const g of groups) {
      if (await syncCircleRoom(g._id)) circles += 1;
    }

    res.status(200).json({
      success: true,
      message: `تم تحديث ${circles} من ${groups.length} حلقة`,
      data: { circles, total: groups.length }
    });
  } catch (error) {
    logger.error('Error in syncAllRooms:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الغرف' });
  }
};

// @desc    إرسال Push لمستلمي رسالة محادثة (push فقط، بلا تخزين)
// @route   POST /api/chat/notify
// @access  Private (institute members)
exports.notifyMessage = async (req, res) => {
  try {
    const { recipientIds, title, body, chatId, text } = req.body;
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      return res.status(200).json({ success: true }); // لا مستلمين
    }

    /**
     * **هويّةُ المُرسِل من الجلسة لا من الطلب.**
     *
     * كان الاسمُ والصورةُ واسمُ المحادثة تُقرأ من `req.body` وتُبعَث كما
     * هي، فتُبنى منها بطاقةُ إشعارٍ مقنعة. وأيُّ عضوٍ في الدار يستطيع
     * استدعاء هذا المسار بيده — لا يمرّ بشيفرة المحادثة — فيصل بقيّةَ
     * الأعضاء إشعارٌ باسم الشيخ وصورته: «أُلغيت الحلقة اليوم». والاسمُ
     * والصورةُ عند الخادم أصلاً، فلا وجهَ لأخذهما من العميل.
     *
     * **والغرفةُ تشهد بالعضوية.** الغرفُ في Firestore لا في المستودع،
     * فكان الخادم لا يعرف من فيها: يُصدَّق العميلُ في `chatId` كما
     * يُصدَّق في الاسم. فتُقرأ الوثيقةُ الآن: لا يُشعِر إلا عضوٌ فيها،
     * ولا يُشعَر إلا أعضاؤها، واسمُها ونوعُها منها لا من الطلب.
     *
     * وإن تعذّرت القراءةُ (Firebase غير مهيّأ) لم تُمنَع الرسالة: تُرسَل
     * بهويّةٍ مشتقّةٍ من الجلسة — وهي المقصودة بالحماية — ولا يُحرَم
     * الناسُ إشعاراتِهم لعطبٍ في طرفٍ ثالث.
     */
    if (!chatId) {
      return res.status(400).json({
        success: false,
        message: 'المحادثة غير محدَّدة'
      });
    }

    const { available, room } = await readRoom(chatId);
    // غرفةٌ لا وجودَ لها: يُردّ ولا يُتساهَل — وإلّا كان معرّفٌ مختلَقٌ
    // مفتاحاً يُلغي فحصَ العضوية كلَّه
    if (available && !room) {
      return res.status(404).json({
        success: false,
        message: 'المحادثة غير موجودة'
      });
    }
    if (room && !room.members.includes(req.user._id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'لست عضواً في هذه المحادثة'
      });
    }

    // نتأكد أن المستلمين أعضاء في دار المرسِل (حماية) ونستبعد المرسِل.
    // ومن حظر المرسِل لا يُشعَر برسائله — وإلا كان الحظر إخفاءً في
    // الواجهة يخترقه الإشعار في كل مرة.
    const members = await User.find({
      _id: { $in: recipientIds },
      blockedUsers: { $ne: req.user._id },
      ...User.memberQuery(req.user.institute)
    }).select('_id');
    const targets = members
      .map((m) => m._id.toString())
      .filter((id) => id !== req.user._id.toString())
      // ولا يُشعَر بغرفةٍ من ليس فيها — ولو كان من الدار
      .filter((id) => !room || room.members.includes(id));

    const senderName = req.user.name || '';
    const isGroup = room ? room.type !== 'private' : false;
    const chatTitle = room
      ? (isGroup ? room.name : senderName)
      : senderName;

    /**
     * ورسائلُ المحادثة تُرسَل **بياناتٍ محضة** لا إشعاراً جاهزاً.
     *
     * فأندرويد يعرض حقلَ `notification` بنفسه سطراً واحداً مسطَّحاً،
     * ولا تعمل شيفرةُ التطبيق أصلاً — فلا `MessagingStyle` ولا تجميعَ
     * محادثاتٍ ولا أزرارَ ردّ. وببياناتٍ محضة يُوقَظ التطبيقُ فيبني
     * الإشعارَ بنفسه كما تبنيه تطبيقاتُ المحادثة.
     *
     * وهذا لرسائل المحادثة وحدها: بقيّةُ التنبيهات (تذكيرُ الحلقة،
     * النتيجة، الغياب) تبقى على `notification` — تصل أوثقَ ولا تحتاج
     * بناءً على الجهاز.
     */
    const preview = (text || body || '').toString().slice(0, 200);
    pushToRecipients(targets, {
      title: (title || 'رسالة جديدة').toString().slice(0, 80),
      body: (body || '').toString().slice(0, 120),
      silent: true,
      data: {
        ...(chatId ? { deepLink: `/chat/${chatId}`, chatId } : {}),
        kind: 'chat',
        senderName: senderName.toString().slice(0, 60),
        /**
         * **ولا تُرسَل صورةُ المرسِل هنا.**
         *
         * صورُ هذا التطبيق Data URI تبلغ ثمانمئة كيلوبايت، وحمولةُ FCM
         * حدُّها **أربعةُ كيلوبايت**. فكلُّ إشعارِ محادثةٍ من صاحب صورةٍ
         * كان سيُرفَض كلُّه — ويُبتلَع الخطأُ مرّتين (في `push.js` وفي
         * `catch` الاستدعاء) فلا يظهر في مكان. أي: تختفي إشعاراتُ
         * المحادثة عن أكثر الناس ولا يدري أحدٌ لماذا.
         *
         * والاسمُ هو المقصود في `MessagingStyle`، والصورةُ زينةٌ لا
         * تُشترى بالميزة كلِّها. ولو أُريدت يوماً فطريقُها أن يحملها
         * الجهازُ عنده لا أن تُنقَل في كل رسالة.
         */
        chatTitle: (chatTitle || title || '').toString().slice(0, 80),
        isGroup: isGroup ? '1' : '0',
        text: preview,
        sentAt: Date.now()
      }
    }).catch(() => {});

    res.status(200).json({ success: true, data: { sent: targets.length } });
  } catch (error) {
    logger.error('Error in notifyMessage:', { error: error.message });
    res.status(200).json({ success: true }); // الإشعار ثانوي — لا نُفشل الإرسال
  }
};
