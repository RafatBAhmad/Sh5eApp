const Institute = require('../models/Institute');
const User = require('../models/User');
const crypto = require('crypto');

// Generate unique invite code
const generateInviteCode = () => {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
};

// @desc    Create new institute
// @route   POST /api/institutes
// @access  Private
exports.createInstitute = async (req, res) => {
  try {
    const { name, description, logo } = req.body;

    if (!name) {
      return res.status(400).json({
        success: false,
        message: 'اسم الدار مطلوب'
      });
    }

    // Generate unique invite code
    let inviteCode = generateInviteCode();
    let existingInstitute = await Institute.findOne({ inviteCode });

    while (existingInstitute) {
      inviteCode = generateInviteCode();
      existingInstitute = await Institute.findOne({ inviteCode });
    }

    // Create institute
    const institute = await Institute.create({
      name,
      description,
      logo,
      inviteCode,
      owner: req.user._id
    });

    // Update user to be super_admin of this institute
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
    console.error('Error in createInstitute:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إنشاء الدار'
    });
  }
};

// @desc    Get institute by ID
// @route   GET /api/institutes/:id
// @access  Private
exports.getInstitute = async (req, res) => {
  try {
    const institute = await Institute.findById(req.params.id)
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
    console.error('Error in getInstitute:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات الدار'
    });
  }
};

// @desc    Get institute by invite code
// @route   GET /api/institutes/invite/:code
// @access  Public
exports.getInstituteByInviteCode = async (req, res) => {
  try {
    const institute = await Institute.findOne({ inviteCode: req.params.code })
      .select('name description logo inviteCode');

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
    console.error('Error in getInstituteByInviteCode:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات الدار'
    });
  }
};

// @desc    Update institute
// @route   PUT /api/institutes/:id
// @access  Private (Admin)
exports.updateInstitute = async (req, res) => {
  try {
    const { name, description, logo, settings } = req.body;

    const institute = await Institute.findById(req.params.id);

    if (!institute) {
      return res.status(404).json({
        success: false,
        message: 'الدار غير موجودة'
      });
    }

    if (name) institute.name = name;
    if (description) institute.description = description;
    if (logo) institute.logo = logo;
    if (settings) institute.settings = { ...institute.settings, ...settings };

    await institute.save();

    res.status(200).json({
      success: true,
      message: 'تم تحديث بيانات الدار بنجاح',
      data: institute
    });
  } catch (error) {
    console.error('Error in updateInstitute:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث بيانات الدار'
    });
  }
};

// @desc    Get institute statistics
// @route   GET /api/institutes/:id/stats
// @access  Private (Admin)
exports.getInstituteStats = async (req, res) => {
  try {
    const Group = require('../models/Group');
    const Recitation = require('../models/Recitation');
    const Attendance = require('../models/Attendance');

    const instituteId = req.params.id;

    // Count students
    const studentsCount = await User.countDocuments({
      institute: instituteId,
      role: 'student'
    });

    // Count teachers
    const teachersCount = await User.countDocuments({
      institute: instituteId,
      role: 'teacher'
    });

    // Count groups
    const groupsCount = await Group.countDocuments({
      institute: instituteId
    });

    // Count completed recitations
    const completedRecitations = await Recitation.countDocuments({
      institute: instituteId,
      status: 'completed'
    });

    // Count pending recitations
    const pendingRecitations = await Recitation.countDocuments({
      institute: instituteId,
      status: 'scheduled'
    });

    // Calculate attendance rate for last 30 days
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const totalAttendanceRecords = await Attendance.countDocuments({
      institute: instituteId,
      date: { $gte: thirtyDaysAgo }
    });

    const presentRecords = await Attendance.countDocuments({
      institute: instituteId,
      date: { $gte: thirtyDaysAgo },
      status: 'present'
    });

    const attendanceRate = totalAttendanceRecords > 0
      ? ((presentRecords / totalAttendanceRecords) * 100).toFixed(2)
      : 0;

    res.status(200).json({
      success: true,
      data: {
        students: studentsCount,
        teachers: teachersCount,
        groups: groupsCount,
        completedRecitations,
        pendingRecitations,
        attendanceRate: `${attendanceRate}%`
      }
    });
  } catch (error) {
    console.error('Error in getInstituteStats:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب إحصائيات الدار'
    });
  }
};
