const User = require('../models/User');
const Group = require('../models/Group');
const logger = require('../utils/logger');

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
    if (roleFilter) {
      // يدعم قيمة واحدة أو عدة أدوار مفصولة بفواصل (مثل: teacher,admin,super_admin)
      const roles = String(roleFilter).split(',').map((r) => r.trim()).filter(Boolean);
      elem.role = roles.length > 1 ? { $in: roles } : roles[0];
    }
    if (groupId) elem.group = groupId;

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
        .populate('parentId', 'name')
        .sort({ name: 1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
    ]);

    // أبناء أولياء الأمور في هذه الصفحة (طالب ← ولي واحد، ولي ← عدة طلاب)
    const parentIds = users
      .filter((u) => (membershipOf(u, instituteId)?.role) === 'parent')
      .map((u) => u._id);
    let childrenByParent = {};
    if (parentIds.length > 0) {
      const children = await User.find({ parentId: { $in: parentIds } })
        .select('name parentId');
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
        // اسم ولي الأمر للطالب
        parentName: u.parentId?.name || null,
        parentId: u.parentId?._id || u.parentId || null,
        // أسماء الأبناء لولي الأمر
        children: role === 'parent'
          ? (childrenByParent[u._id.toString()] || [])
          : undefined,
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
      group: groupId || null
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
    const { name, groupId, parentId } = req.body;

    const user = await User.findOne({
      _id: req.params.id,
      ...User.memberQuery(req.user.institute)
    });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    const membership = membershipOf(user, req.user.institute);

    if (name) user.name = name.trim();

    if (groupId !== undefined) {
      if (groupId) {
        const group = await Group.findOne({ _id: groupId, institute: req.user.institute });
        if (!group) {
          return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
        }
        membership.group = groupId;
      } else {
        membership.group = null;
      }
      // مزامنة اللقطة النشطة إن كانت هذه الدار هي النشطة
      if (user.institute?.toString() === req.user.institute.toString()) {
        user.group = membership.group;
      }
    }

    if (parentId !== undefined) {
      if (parentId) {
        const parent = await User.findOne({
          _id: parentId,
          ...User.memberQuery(req.user.institute, 'parent')
        });
        if (!parent) {
          return res.status(404).json({ success: false, message: 'ولي الأمر غير موجود' });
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
