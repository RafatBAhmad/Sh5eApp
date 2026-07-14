const User = require('../models/User');
const Group = require('../models/Group');
const logger = require('../utils/logger');

// Roles each caller role is allowed to assign
const ASSIGNABLE_ROLES = {
  super_admin: ['admin', 'teacher', 'student', 'parent'],
  admin: ['teacher', 'student', 'parent']
};

// @desc    List institute members (with role filter, search & pagination)
// @route   GET /api/users
// @access  Private (super_admin, admin, teacher)
exports.getUsers = async (req, res) => {
  try {
    const { role, search, groupId, page, limit } = req.query;

    const query = { institute: req.user.institute, isActive: true };
    if (role) query.role = role;
    if (groupId) query.group = groupId;
    if (search) {
      query.$or = [
        { name: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } },
        { phoneNumber: { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') } }
      ];
    }

    // Teachers can only list students (to book recitations)
    if (req.user.role === 'teacher') {
      query.role = 'student';
    }

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

    const [total, users] = await Promise.all([
      User.countDocuments(query),
      User.find(query)
        .select('name phoneNumber role group avatar createdAt')
        .populate('group', 'name')
        .sort({ name: 1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      count: users.length,
      data: users,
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
//          If the phone is not registered yet, a placeholder account is
//          created and activated on the user's first OTP login.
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

    const existing = await User.findOne({ phoneNumber });
    if (existing) {
      if (existing.institute) {
        return res.status(400).json({
          success: false,
          message: existing.institute.toString() === req.user.institute.toString()
            ? 'هذا الرقم مسجل بالفعل في الدار'
            : 'هذا الرقم مسجل في دار أخرى'
        });
      }
      // Registered user without an institute: attach them
      existing.institute = req.user.institute;
      existing.role = targetRole;
      if (groupId) existing.group = groupId;
      await existing.save();

      return res.status(200).json({
        success: true,
        message: 'تم إضافة العضو إلى الدار بنجاح',
        data: existing
      });
    }

    if (groupId) {
      const group = await Group.findOne({ _id: groupId, institute: req.user.institute });
      if (!group) {
        return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
      }
    }

    const user = await User.create({
      name: name.trim(),
      phoneNumber,
      role: targetRole,
      institute: req.user.institute,
      group: groupId || null,
      createdBy: req.user._id
    });

    res.status(201).json({
      success: true,
      message: 'تم إضافة العضو بنجاح، سيتمكن من الدخول برقم هاتفه',
      data: user
    });
  } catch (error) {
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
    const user = await User.findOne({ _id: req.params.id, institute: req.user.institute })
      .select('name phoneNumber role group avatar parentId isActive createdAt')
      .populate('group', 'name')
      .populate('parentId', 'name phoneNumber');

    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    res.status(200).json({ success: true, data: user });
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

    const user = await User.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    if (name) user.name = name.trim();

    if (groupId !== undefined) {
      if (groupId) {
        const group = await Group.findOne({ _id: groupId, institute: req.user.institute });
        if (!group) {
          return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
        }
        user.group = groupId;
      } else {
        user.group = null;
      }
    }

    if (parentId !== undefined) {
      if (parentId) {
        const parent = await User.findOne({
          _id: parentId,
          institute: req.user.institute,
          role: 'parent'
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

// @desc    Change a member's role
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

    const user = await User.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    if (user.role === 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'لا يمكن تغيير دور مدير الدار'
      });
    }

    user.role = role;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث الدور بنجاح',
      data: { id: user._id, name: user.name, role: user.role }
    });
  } catch (error) {
    logger.error('Error in updateUserRole:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الدور' });
  }
};

// @desc    Deactivate (soft-remove) a member from the institute
// @route   DELETE /api/users/:id
// @access  Private (super_admin, admin)
exports.deactivateUser = async (req, res) => {
  try {
    const user = await User.findOne({ _id: req.params.id, institute: req.user.institute });
    if (!user) {
      return res.status(404).json({ success: false, message: 'المستخدم غير موجود' });
    }

    if (user.role === 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'لا يمكن إزالة مدير الدار'
      });
    }

    if (user._id.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكنك إزالة نفسك'
      });
    }

    user.isActive = false;
    await user.save();

    res.status(200).json({
      success: true,
      message: 'تم إزالة العضو من الدار'
    });
  } catch (error) {
    logger.error('Error in deactivateUser:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إزالة العضو' });
  }
};
