const crypto = require('crypto');
const Institute = require('../models/Institute');
const User = require('../models/User');
const logger = require('../utils/logger');

// Generate unique invite code
const generateInviteCode = () => {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
};

// @desc    Create new institute (the creator becomes its super_admin)
// @route   POST /api/institutes
// @access  Private (only users without an institute)
exports.createInstitute = async (req, res) => {
  try {
    const { name, description, logo } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'اسم الدار مطلوب'
      });
    }

    if (req.user.institute) {
      return res.status(400).json({
        success: false,
        message: 'أنت منضم لدار بالفعل، لا يمكنك إنشاء دار جديدة بنفس الحساب'
      });
    }

    // Generate unique invite code
    let inviteCode = generateInviteCode();
    while (await Institute.findOne({ inviteCode })) {
      inviteCode = generateInviteCode();
    }

    const institute = await Institute.create({
      name: name.trim(),
      description,
      logo,
      inviteCode,
      owner: req.user._id
    });

    // The creator becomes the super_admin of this institute
    await User.findByIdAndUpdate(req.user._id, {
      role: 'super_admin',
      institute: institute._id
    });

    res.status(201).json({
      success: true,
      message: 'تم إنشاء الدار بنجاح',
      data: institute
    });
  } catch (error) {
    logger.error('Error in createInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إنشاء الدار'
    });
  }
};

// @desc    Join an institute using an invite code (for already-registered users)
// @route   POST /api/institutes/join
// @access  Private (only users without an institute)
exports.joinInstitute = async (req, res) => {
  try {
    const { inviteCode } = req.body;

    if (!inviteCode) {
      return res.status(400).json({
        success: false,
        message: 'رمز الدعوة مطلوب'
      });
    }

    if (req.user.institute) {
      return res.status(400).json({
        success: false,
        message: 'أنت منضم لدار بالفعل'
      });
    }

    const institute = await Institute.findOne({
      inviteCode: inviteCode.toUpperCase().trim(),
      isActive: true
    });

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: 'رمز الدعوة غير صحيح'
      });
    }

    if (!institute.settings.allowStudentRegistration) {
      return res.status(403).json({
        success: false,
        message: 'التسجيل في هذه الدار مغلق حالياً'
      });
    }

    await User.findByIdAndUpdate(req.user._id, {
      institute: institute._id,
      role: 'student'
    });

    res.status(200).json({
      success: true,
      message: `تم انضمامك إلى ${institute.name} بنجاح`,
      data: { id: institute._id, name: institute.name, logo: institute.logo }
    });
  } catch (error) {
    logger.error('Error in joinInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في الانضمام للدار'
    });
  }
};

// @desc    Get my institute
// @route   GET /api/institutes/me
// @access  Private (institute members)
exports.getMyInstitute = async (req, res) => {
  try {
    const institute = await Institute.findById(req.user.institute)
      .populate('owner', 'name phoneNumber');

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: 'الدار غير موجودة'
      });
    }

    res.status(200).json({
      success: true,
      data: institute
    });
  } catch (error) {
    logger.error('Error in getMyInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات الدار'
    });
  }
};

// @desc    Get institute by invite code (pre-join preview)
// @route   GET /api/institutes/invite/:code
// @access  Public
exports.getInstituteByInviteCode = async (req, res) => {
  try {
    const institute = await Institute.findOne({
      inviteCode: req.params.code.toUpperCase().trim(),
      isActive: true
    }).select('name description logo');

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: 'رمز الدعوة غير صحيح'
      });
    }

    res.status(200).json({
      success: true,
      data: institute
    });
  } catch (error) {
    logger.error('Error in getInstituteByInviteCode:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات الدار'
    });
  }
};

// @desc    Update my institute
// @route   PUT /api/institutes/me
// @access  Private (super_admin, admin of the institute)
exports.updateMyInstitute = async (req, res) => {
  try {
    const { name, description, logo, settings } = req.body;

    const institute = await Institute.findById(req.user.institute);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: 'الدار غير موجودة'
      });
    }

    if (name) institute.name = name.trim();
    if (description !== undefined) institute.description = description;
    if (logo !== undefined) institute.logo = logo;
    if (settings) institute.settings = { ...institute.settings.toObject(), ...settings };

    await institute.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث بيانات الدار بنجاح',
      data: institute
    });
  } catch (error) {
    logger.error('Error in updateMyInstitute:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث بيانات الدار'
    });
  }
};

// @desc    Regenerate the institute invite code
// @route   POST /api/institutes/me/regenerate-invite
// @access  Private (super_admin)
exports.regenerateInviteCode = async (req, res) => {
  try {
    let inviteCode = generateInviteCode();
    while (await Institute.findOne({ inviteCode })) {
      inviteCode = generateInviteCode();
    }

    const institute = await Institute.findByIdAndUpdate(
      req.user.institute,
      { inviteCode },
      { new: true }
    );

    res.status(200).json({
      success: true,
      message: 'تم توليد رمز دعوة جديد',
      data: { inviteCode: institute.inviteCode }
    });
  } catch (error) {
    logger.error('Error in regenerateInviteCode:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في توليد رمز الدعوة'
    });
  }
};

// @desc    Get my institute statistics
// @route   GET /api/institutes/me/stats
// @access  Private (super_admin, admin)
exports.getInstituteStats = async (req, res) => {
  try {
    const Group = require('../models/Group');
    const Recitation = require('../models/Recitation');
    const Attendance = require('../models/Attendance');
    const Certificate = require('../models/Certificate');

    const instituteId = req.user.institute;

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [
      studentsCount,
      teachersCount,
      groupsCount,
      completedRecitations,
      pendingRecitations,
      pendingCertificates,
      totalAttendanceRecords,
      presentRecords
    ] = await Promise.all([
      User.countDocuments({ institute: instituteId, role: 'student', isActive: true }),
      User.countDocuments({ institute: instituteId, role: 'teacher', isActive: true }),
      Group.countDocuments({ institute: instituteId, isActive: true }),
      Recitation.countDocuments({ institute: instituteId, status: 'completed' }),
      Recitation.countDocuments({ institute: instituteId, status: { $in: ['scheduled', 'rescheduled'] } }),
      Certificate.countDocuments({ institute: instituteId, status: { $in: ['requested', 'in_printing'] } }),
      Attendance.countDocuments({ institute: instituteId, date: { $gte: thirtyDaysAgo } }),
      Attendance.countDocuments({ institute: instituteId, date: { $gte: thirtyDaysAgo }, status: 'present' })
    ]);

    const attendanceRate = totalAttendanceRecords > 0
      ? Number(((presentRecords / totalAttendanceRecords) * 100).toFixed(2))
      : null;

    res.status(200).json({
      success: true,
      data: {
        students: studentsCount,
        teachers: teachersCount,
        groups: groupsCount,
        completedRecitations,
        pendingRecitations,
        pendingCertificates,
        attendanceRate
      }
    });
  } catch (error) {
    logger.error('Error in getInstituteStats:', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب إحصائيات الدار'
    });
  }
};
