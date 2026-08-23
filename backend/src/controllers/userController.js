const User = require('../models/User');
const Group = require('../models/Group');
const logger = require('../utils/logger');
const { syncGeneralRoomAsync } = require('../services/chatRooms');
const { notify } = require('../utils/notify');

// Roles each caller role is allowed to assign
const ASSIGNABLE_ROLES = {
  super_admin: ['admin', 'teacher', 'student', 'parent'],
  admin: ['teacher', 'student', 'parent']
};

// دور المستخدم وحلقته في دار معينة (من سجل العضويات)
const membershipOf = (userDoc, instituteId) => {
  const id = instituteId.toString();
  return (userDoc.memberships || []).find(
    (m) => m.institute.toString() === id
  );
};

// حد أقصى لطول الصورة (base64) لتفادي تجاوز حد جسم الطلب (1mb)
const MAX_IMAGE_LEN = 800 * 1024;

// @desc    تحديث بيانات المستخدم الحالي (الاسم + الصورة الشخصية)
// @route   PUT /api/users/me
// @access  Private
exports.updateMe = async (req, res) => {
  try {
    const { name, avatar } = req.body;
    const user = await User.findById(req.user._id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({ success: false, message: 'الاسم مطلوب' });
      }
      user.name = name.trim();
    }

    if (avatar !== undefined) {
      if (avatar !== null && String(avatar).length > MAX_IMAGE_LEN) {
        return res.status(400).json({ success: false, message: 'حجم الصورة كبير جداً' });
      }
      user.avatar = avatar; // null لحذف الصورة
    }

    if (req.body.whatsapp !== undefined) {
      // نخزّن الأرقام فقط (بلا + أو مسافات) — صيغة wa.me
      const digits = String(req.body.whatsapp || '').replace(/[^\d]/g, '');
      user.whatsapp = digits || null;
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث الملف الشخصي',
      data: { id: user._id, name: user.name, avatar: user.avatar, whatsapp: user.whatsapp }
    });
  } catch (error) {
    logger.error('Error in updateMe:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الملف الشخصي' });
  }
};

// @desc    List institute members (with role filter, search & pagination)
//          العضوية عبر memberships — تشمل من داره النشطة دار أخرى
// @route   GET /api/users
// @access  Private (super_admin, admin, teacher)
exports.getUsers = async (req, res) => {
  try {
    const { role, search, groupId, page, limit } = req.query;

    const instituteId = req.user.institute;
    // Teachers can only list students (to book recitations)
    const roleFilter = req.user.role === 'teacher' ? 'student' : role;

    const elem = { institute: instituteId };
    // الشيخ يرى طلاب حلقاته فقط — لا كل طلاب الدار
    if (req.user.role === 'teacher' && !groupId) {
      const myGroups = await Group.find({
        institute: instituteId,
        teacher: req.user._id
      }).select('_id');
      const ids = myGroups.map((g) => g._id);
      elem.$or = [{ group: { $in: ids } }, { groups: { $in: ids } }];
    }
    if (roleFilter) {
      // يدعم قيمة واحدة أو عدة أدوار مفصولة بفواصل (مثل: teacher,admin,super_admin)
      const roles = String(roleFilter).split(',').map((r) => r.trim()).filter(Boolean);
      elem.role = roles.length > 1 ? { $in: roles } : roles[0];
    }
    // العضو قد ينتسب لأكثر من حلقة — نطابق الأساسية والإضافية معاً
    if (groupId) elem.$or = [{ group: groupId }, { groups: groupId }];

    const query = { memberships: { $elemMatch: elem }, isActive: true };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { phoneNumber: { $regex: escaped } }
      ];
    }

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

    const [total, users] = await Promise.all([
      User.countDocuments(query),
      User.find(query)
        .select('name phoneNumber avatar whatsapp memberships parentId createdAt')
        .populate('memberships.group', 'name')
        .populate('memberships.groups', 'name')
        .populate('parentId', 'name')
        .sort({ name: 1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
    ]);

    // الأبناء المرتبطون بأي عضو في هذه الصفحة — ولاية الأمر ليست حكراً على
    // دور «ولي أمر»: قد يكون المشرف أو الشيخ أو مدير الدار ولي أمر طالب
    const parentIds = users.map((u) => u._id);
    let childrenByParent = {};
    if (parentIds.length > 0) {
      // محصورون بأبناء هذه الدار — الحساب قد يكون عضواً في أكثر من دار
      const children = await User.find({
        parentId: { $in: parentIds },
        ...User.memberQuery(instituteId, 'student')
      }).select('name parentId');
      childrenByParent = children.reduce((acc, c) => {
        const pid = c.parentId.toString();
        (acc[pid] = acc[pid] || []).push(c.name);
        return acc;
      }, {});
    }

    // الدور والحلقة من عضوية هذه الدار تحديداً (لا من الدار النشطة)
    const data = users.map((u) => {
      const m = membershipOf(u, instituteId);
      const role = m?.role || 'student';
      return {
        _id: u._id,
        name: u.name,
        phoneNumber: u.phoneNumber,
        avatar: u.avatar,
        whatsapp: u.whatsapp || null,
        role,
        group: m?.group || null,
        // كل حلقات العضو (قد ينتسب لأكثر من حلقة)
        groups: (m?.groups?.length ? m.groups : (m?.group ? [m.group] : [])),
        // المستحقات المالية وحالة التجميد (للطلاب)
        dues: role === 'student'
          ? { amount: m?.dues?.amount || 0, frozen: !!m?.dues?.frozen, note: m?.dues?.note || '' }
          : undefined,
        // المحفوظ قبل الانضمام للتطبيق (للطلاب)
        priorParts: role === 'student'
          ? (m?.priorMemorization?.parts || [])
          : undefined,
        priorNote: role === 'student'
          ? (m?.priorMemorization?.note || '')
          : undefined,
        // والمسرود قبل الانضمام — محطاته تُحتسب منجزةً في مسار السرد
        priorSardParts: role === 'student'
          ? (m?.priorSard?.parts || [])
          : undefined,
        priorSardNote: role === 'student'
          ? (m?.priorSard?.note || '')
          : undefined,
        // اسم ولي الأمر للطالب
        parentName: u.parentId?.name || null,
        parentId: u.parentId?._id || u.parentId || null,
        // أسماء الأبناء المرتبطين بهذا العضو (أياً كان دوره)
        children: childrenByParent[u._id.toString()] || [],
        createdAt: u.createdAt
      };
    });

    res.status(200).json({
      success: true,
      count: data.length,
      data,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in getUsers:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب المستخدمين'
    });
  }
};

// @desc    Add a member to the institute directly (by phone number)
// @route   POST /api/users
// @access  Private (super_admin, admin)
exports.createUser = async (req, res) => {
  try {
    const { name, phoneNumber, role, groupId } = req.body;

    const targetRole = role || 'student';
    if (!ASSIGNABLE_ROLES[req.user.role].includes(targetRole)) {
      return res.status(403).json({
        success: false,
        message: 'غير مصرح لك بإسناد هذا الدور'
      });
    }

    if (groupId) {
      const group = await Group.findOne({ _id: groupId, institute: req.user.institute });
      if (!group) {
        return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
      }
    }

    const membership = {
      institute: req.user.institute,
      role: targetRole,
      group: groupId || null,
      groups: groupId ? [groupId] : []
    };

    const existing = await User.findOne({ phoneNumber });
    if (existing) {
      if (membershipOf(existing, req.user.institute)) {
        return res.status(400).json({
          success: false,
          message: 'هذا الرقم عضو في الدار بالفعل'
        });
      }
      // مسجّل في المنصة — نضيفه عضواً في دارنا (تبقى داره النشطة كما هي)
      existing.memberships.push(membership);
      if (!existing.institute) {
        existing.setActiveMembership(existing.memberships[existing.memberships.length - 1]);
      }
      await existing.save();

      // العضو الذي تضيفه الإدارة يدخل محادثة الدار العامة تلقائياً
      syncGeneralRoomAsync(req.user.institute);

      return res.status(200).json({
        success: true,
        message: 'تم إضافة العضو إلى الدار بنجاح',
        data: { id: existing._id, name: existing.name, phoneNumber: existing.phoneNumber }
      });
    }

    const user = await User.create({
      name: name.trim(),
      phoneNumber,
      role: targetRole,
      institute: req.user.institute,
      group: groupId || null,
      memberships: [membership],
      createdBy: req.user._id
    });

    // العضو الجديد يدخل محادثة الدار العامة تلقائياً
    syncGeneralRoomAsync(req.user.institute);

    res.status(201).json({
      success: true,
      message: 'تم إضافة العضو بنجاح — يدخل أول مرة برمز التحقق ثم يعيّن كلمة سره',
      data: user
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ success: false, message: 'هذا الرقم مسجل بالفعل' });
    }
    logger.error('Error in createUser:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إضافة العضو'
    });
  }
};

// @desc    Get a single institute member
// @route   GET /api/users/:id
// @access  Private (super_admin, admin, teacher)
exports.getUser = async (req, res) => {
  try {
    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute)
    })
      .select('name phoneNumber avatar parentId isActive createdAt memberships')
      .populate('memberships.group', 'name')
      .populate('memberships.groups', 'name')
      .populate('parentId', 'name phoneNumber');

    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    const m = membershipOf(user, req.user.institute);

    res.status(200).json({
      success: true,
      data: {
        _id: user._id,
        name: user.name,
        phoneNumber: user.phoneNumber,
        avatar: user.avatar,
        parentId: user.parentId,
        role: m?.role || 'student',
        group: m?.group || null,
        groups: (m?.groups?.length ? m.groups : (m?.group ? [m.group] : [])),
        createdAt: user.createdAt
      }
    });
  } catch (error) {
    logger.error('Error in getUser:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب بيانات المستخدم' });
  }
};

// @desc    Update institute member (name, group, parent link)
// @route   PUT /api/users/:id
// @access  Private (super_admin, admin)
exports.updateUser = async (req, res) => {
  try {
    const { name, groupId, groupIds, parentId } = req.body;

    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute)
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    const membership = membershipOf(user, req.user.institute);

    // المشرف لا يعدّل بيانات مدير الدار — الملكية فوق الإشراف
    if (membership?.role === 'super_admin' && req.user.role !== 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'لا تملك صلاحية تعديل بيانات مدير الدار'
      });
    }

    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (trimmed.length < 2) {
        return res.status(400).json({
          success: false,
          message: 'الاسم قصير جداً'
        });
      }
      user.name = trimmed;
    }

    // حلقات العضو: groupIds لقائمة كاملة (قد ينتسب لأكثر من حلقة)،
    // و groupId للحلقة الواحدة (توافقاً مع النداءات القديمة)
    const wantedGroups = groupIds !== undefined
      ? (Array.isArray(groupIds) ? groupIds : [])
      : (groupId !== undefined ? (groupId ? [groupId] : []) : null);

    if (wantedGroups !== null) {
      const unique = [...new Set(wantedGroups.map(String))];
      if (unique.length > 0) {
        const found = await Group.find({
          _id: { $in: unique },
          institute: req.user.institute
        }).select('_id');
        if (found.length !== unique.length) {
          return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
        }
      }
      membership.groups = unique;
      membership.group = unique[0] || null;
      // مزامنة اللقطة النشطة إن كانت هذه الدار هي النشطة
      if (user.institute?.toString() === req.user.institute.toString()) {
        user.group = membership.group;
      }
    }

    if (parentId !== undefined) {
      if (parentId) {
        // ولاية الأمر ليست حكراً على دور «ولي أمر»: قد يكون المشرف أو
        // الشيخ أو مدير الدار ولي أمر ابنه في الدار نفسها
        const parent = await User.findOne({
          _id: parentId,
          ...User.memberQuery(req.user.institute)
        });
        if (!parent) {
          return res.status(404).json({ success: false, message: 'ولي الأمر غير موجود' });
        }
        if (parent._id.toString() === user._id.toString()) {
          return res.status(400).json({ success: false, message: 'لا يكون العضو ولي أمر نفسه' });
        }
        user.parentId = parentId;
      } else {
        user.parentId = null;
      }
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث بيانات العضو بنجاح',
      data: user
    });
  } catch (error) {
    logger.error('Error in updateUser:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث بيانات العضو' });
  }
};

// @desc    تحديد المستحقات المالية وتجميد/فك تجميد عضوية طالب في الدار
// @route   PUT /api/users/:id/dues
// @access  Private (super_admin, admin)
exports.updateDues = async (req, res) => {
  try {
    const { amount, note, frozen } = req.body;

    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute)
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    const membership = membershipOf(user, req.user.institute);
    if (!membership) {
      return res.status(404).json({ success: false, message: 'العضوية غير موجودة' });
    }
    if (membership.role === 'super_admin') {
      return res.status(403).json({ success: false, message: 'لا يمكن فرض مستحقات على مدير الدار' });
    }

    if (!membership.dues) membership.dues = {};
    if (amount !== undefined) {
      const v = Number(amount);
      if (!Number.isFinite(v) || v < 0) {
        return res.status(400).json({ success: false, message: 'المبلغ غير صحيح' });
      }
      membership.dues.amount = v;
    }
    if (note !== undefined) membership.dues.note = String(note).trim();
    if (frozen !== undefined) membership.dues.frozen = !!frozen;
    membership.dues.updatedAt = new Date();

    await user.save();

    // إشعار الطالب (ووليّه) عند التجميد أو وجود مستحقات
    if (membership.dues.frozen || (membership.dues.amount > 0 && frozen)) {
      const recipients = [user._id];
      if (user.parentId) recipients.push(user.parentId);
      notify({
        recipient: recipients,
        sender: req.user._id,
        type: 'general',
        title: membership.dues.frozen ? 'تم تجميد حسابك' : 'مستحقات مالية',
        message: membership.dues.frozen
          ? `حسابك مجمّد حتى سداد المبلغ المستحق (${membership.dues.amount}). ${membership.dues.note || ''}`.trim()
          : `عليك مبلغ مستحق: ${membership.dues.amount}. ${membership.dues.note || ''}`.trim(),
        data: { deepLink: '/dues' }
      }).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: 'تم تحديث المستحقات',
      data: { amount: membership.dues.amount, frozen: membership.dues.frozen, note: membership.dues.note }
    });
  } catch (error) {
    logger.error('Error in updateDues:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث المستحقات' });
  }
};

// @desc    تجاوز إعدادات الفصل لطالب محدد (null لإلغاء التجاوز)
// @route   PUT /api/users/:id/semester
// @access  Private (super_admin, admin)
exports.updateStudentSemester = async (req, res) => {
  try {
    const { months, sessions } = req.body;

    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute, 'student')
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود' });
    }

    const membership = membershipOf(user, req.user.institute);
    if (!membership.semesterOverride) membership.semesterOverride = {};
    if (months !== undefined) membership.semesterOverride.months = months === null ? null : Number(months);
    if (sessions !== undefined) membership.semesterOverride.sessions = sessions === null ? null : Number(sessions);

    await user.save();
    res.status(200).json({ success: true, message: 'تم تحديث فصل الطالب', data: membership.semesterOverride });
  } catch (error) {
    logger.error('Error in updateStudentSemester:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث فصل الطالب' });
  }
};

// @desc    Change a member's role (داخل هذه الدار فقط)
// @route   PUT /api/users/:id/role
// @access  Private (super_admin assigns admin/teacher/student/parent; admin assigns teacher/student/parent)
exports.updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;

    if (!ASSIGNABLE_ROLES[req.user.role].includes(role)) {
      return res.status(403).json({
        success: false,
        message: 'غير مصرح لك بإسناد هذا الدور'
      });
    }

    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute)
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    const membership = membershipOf(user, req.user.institute);

    if (membership.role === 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'لا يمكن تغيير دور مدير الدار'
      });
    }

    membership.role = role;
    if (user.institute?.toString() === req.user.institute.toString()) {
      user.role = role;
    }
    await user.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث الدور بنجاح',
      data: { id: user._id, name: user.name, role }
    });
  } catch (error) {
    logger.error('Error in updateUserRole:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الدور' });
  }
};

// @desc    إزالة عضو من هذه الدار فقط — حسابه يبقى نشطاً ويستطيع
//          إنشاء دار أو الانضمام لدار أخرى
// @route   DELETE /api/users/:id
// @access  Private (super_admin, admin)
exports.deactivateUser = async (req, res) => {
  try {
    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute)
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    const membership = membershipOf(user, req.user.institute);

    if (membership.role === 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'لا يمكن إزالة مدير الدار'
      });
    }

    if (user._id.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكنك إزالة نفسك — استخدم مغادرة الدار'
      });
    }

    // فصل من هذه الدار فقط (لا تعطيل للحساب)
    user.memberships = user.memberships.filter(
      (m) => m.institute.toString() !== req.user.institute.toString()
    );
    if (user.institute?.toString() === req.user.institute.toString()) {
      user.setActiveMembership(user.memberships[0] || null);
    }
    await user.save();

    res.status(200).json({
      success: true,
      message: 'تم إزالة العضو من الدار — حسابه يبقى نشطاً خارجها'
    });
  } catch (error) {
    logger.error('Error in deactivateUser:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إزالة العضو' });
  }
};

// @desc    تسجيل المحفوظ السابق لطالب (قبل انضمامه للتطبيق)
// @route   PUT /api/users/:id/prior-memorization
// @access  Private (super_admin, admin, teacher لطلاب حلقاته)
//
// الدار تعمل على أرض الواقع قبل التطبيق، فالطالب ينضم ومعه رصيد حفظ
// لا تسميعات مسجَّلة له. هنا نُثبّت رصيده كي تعكس النِّسب واقعه.
//
// ومعه كذلك ما **سرده** قبل الانضمام: لو أُغفل لأُلزم بسرد ما سرده في
// حلقته من قبل. يُرسل في sardParts، وتُحتسب محطاته منجزةً.
exports.setPriorMemorization = async (req, res) => {
  try {
    const { parts, note, sardParts, sardNote } = req.body;

    if (!Array.isArray(parts)) {
      return res.status(400).json({
        success: false,
        message: 'أرسل قائمة أرقام الأجزاء المحفوظة (parts)'
      });
    }

    /** أرقام أجزاء صحيحة وفريدة ومرتّبة، أو null إن كان فيها ما لا يصحّ */
    const cleanParts = (list) => {
      const out = [...new Set(
        list.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30)
      )].sort((a, b) => a - b);
      return out.length === list.length ? out : null;
    };

    const clean = cleanParts(parts);
    if (clean === null) {
      return res.status(400).json({
        success: false,
        message: 'أرقام الأجزاء يجب أن تكون بين 1 و30 وبلا تكرار'
      });
    }

    // السرد السابق اختياري: من لم يرسله لا تُمَسّ قيمته المحفوظة
    let cleanSard = null;
    if (sardParts !== undefined) {
      if (!Array.isArray(sardParts)) {
        return res.status(400).json({
          success: false,
          message: 'أرسل قائمة أرقام الأجزاء المسرودة (sardParts)'
        });
      }
      cleanSard = cleanParts(sardParts);
      if (cleanSard === null) {
        return res.status(400).json({
          success: false,
          message: 'أرقام أجزاء السرد يجب أن تكون بين 1 و30 وبلا تكرار'
        });
      }
      // لا يُسرد ما لم يُحفظ — والقائمتان تُرسلان معاً فيُفحص التناسق
      const memorized = new Set(clean);
      if (cleanSard.some((n) => !memorized.has(n))) {
        return res.status(400).json({
          success: false,
          message: 'أجزاء السرد السابق يجب أن تكون ضمن المحفوظ السابق'
        });
      }
    }

    // أيّ عضو في الدار لا الطلاب وحدهم: الشيخ والمشرف قد ينتسبان لحلقة
    // حافظَين، ولهما رصيدٌ سابق كغيرهما. تقييده بدور «طالب» كان يردّ
    // «الطالب غير موجود» على مشرفٍ في حلقة
    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute)
    });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'العضو غير موجود في الدار'
      });
    }

    const membership = membershipOf(user, req.user.institute);
    if (!membership) {
      return res.status(404).json({ success: false, message: 'العضوية غير موجودة' });
    }

    // الشيخ لا يعدّل إلا طلاب حلقاته
    if (req.user.role === 'teacher') {
      const myGroups = await Group.find({
        institute: req.user.institute,
        teacher: req.user._id
      }).select('_id').lean();
      const ids = new Set(myGroups.map((g) => g._id.toString()));
      // العضو قد ينتسب لأكثر من حلقة — تُفحَص كلها لا الأولى وحدها
      const memberGroups = [
        ...(membership.groups || []),
        ...(membership.group ? [membership.group] : [])
      ].map((g) => g.toString());

      if (!memberGroups.some((g) => ids.has(g))) {
        return res.status(403).json({
          success: false,
          message: 'يمكنك تعديل أعضاء حلقاتك فقط'
        });
      }
    }

    membership.priorMemorization = {
      parts: clean,
      note: (note ?? '').toString().trim().slice(0, 300),
      recordedAt: new Date(),
      recordedBy: req.user._id
    };

    if (cleanSard !== null) {
      membership.priorSard = {
        parts: cleanSard,
        note: (sardNote ?? '').toString().trim().slice(0, 300),
        recordedAt: new Date(),
        recordedBy: req.user._id
      };
    } else if (membership.priorSard?.parts?.length) {
      // ما لم يعد محفوظاً لا يصحّ أن يبقى مسروداً
      const memorized = new Set(clean);
      membership.priorSard.parts = membership.priorSard.parts
        .map(Number)
        .filter((n) => memorized.has(n));
    }

    await user.save();

    logger.info(
      `Prior memorization set for student ${user._id}: ${clean.length} parts`
    );

    const sardCount = membership.priorSard?.parts?.length || 0;
    res.status(200).json({
      success: true,
      message: clean.length === 0
        ? 'تم مسح المحفوظ السابق'
        : `تم تسجيل ${clean.length} جزءاً محفوظاً سابقاً`
          + (sardCount > 0 ? ` و${sardCount} جزءاً مسروداً` : ''),
      data: {
        id: user._id,
        priorMemorization: membership.priorMemorization,
        priorSard: membership.priorSard
      }
    });
  } catch (error) {
    logger.error('Error in setPriorMemorization:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تسجيل المحفوظ السابق' });
  }
};
