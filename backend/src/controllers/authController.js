const jwt = require('jsonwebtoken');
const User = require('../models/User');
const OTP = require('../models/OTP');
const { sendSMS } = require('../utils/sms');
const logger = require('../utils/logger');

// Generate JWT Token
const generateToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE
  });
};

// Generate OTP
const generateOTP = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

// @desc    Request OTP for login/register
// @route   POST /api/auth/request-otp
// @access  Public
exports.requestOTP = async (req, res) => {
  try {
    const { phoneNumber } = req.body;

    // Generate OTP
    const otp = generateOTP();

    // Delete any existing OTPs for this phone number
    await OTP.deleteMany({ phoneNumber });

    // Save new OTP
    await OTP.create({
      phoneNumber,
      otp,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000) // 10 minutes
    });

    // Send SMS
    if (process.env.NODE_ENV === 'production') {
      await sendSMS(phoneNumber, `رمز التحقق الخاص بك: ${otp}`);
    } else {
      // In development, log OTP without showing actual code in production logs
      // For testing only - remove in production builds
      console.log(`[DEV ONLY] OTP for ${phoneNumber}: ${otp}`);
    }

    logger.info(`OTP requested for ${phoneNumber}`);

    res.status(200).json({
      success: true,
      message: 'تم إرسال رمز التحقق إلى رقم هاتفك'
    });
  } catch (error) {
    logger.error('Error in requestOTP:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إرسال رمز التحقق'
    });
  }
};

// @desc    Verify OTP and login/register
// @route   POST /api/auth/verify-otp
// @access  Public
exports.verifyOTP = async (req, res) => {
  try {
    const { phoneNumber, otp, name, role, instituteInviteCode } = req.body;

    if (!otp) {
      return res.status(400).json({
        success: false,
        message: 'رمز التحقق مطلوب'
      });
    }

    // Find OTP record (not necessarily with matching OTP)
    let otpRecord = await OTP.findOne({
      phoneNumber,
      verified: false,
      expiresAt: { $gt: new Date() }
    });

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: 'رمز التحقق منتهي الصلاحية، يرجى طلب رمز جديد'
      });
    }

    // Check attempts before validating OTP
    if (otpRecord.attempts >= 5) {
      return res.status(400).json({
        success: false,
        message: 'تجاوزت الحد الأقصى من المحاولات، يرجى طلب رمز جديد'
      });
    }

    // Validate OTP
    if (otpRecord.otp !== otp) {
      // Increment attempts counter
      otpRecord.attempts += 1;
      await otpRecord.save();

      return res.status(400).json({
        success: false,
        message: 'رمز التحقق غير صحيح'
      });
    }

    // Mark OTP as verified
    otpRecord.verified = true;
    await otpRecord.save();

    // Check if user exists
    let user = await User.findOne({ phoneNumber });

    if (!user) {
      // Register new user
      if (!name) {
        return res.status(400).json({
          success: false,
          message: 'الاسم مطلوب للتسجيل'
        });
      }

      let instituteId = null;

      // If joining an institute via invite code
      if (instituteInviteCode) {
        const Institute = require('../models/Institute');
        const institute = await Institute.findOne({ inviteCode: instituteInviteCode });

        if (!institute) {
          return res.status(400).json({
            success: false,
            message: 'رمز الدعوة غير صحيح'
          });
        }

        instituteId = institute._id;
      }

      user = await User.create({
        phoneNumber,
        name,
        role: role || 'student',
        institute: instituteId,
        isPhoneVerified: true
      });
    } else {
      // Update verification status
      user.isPhoneVerified = true;
      user.lastLogin = new Date();
      await user.save();
    }

    // Generate token
    const token = generateToken(user._id);

    logger.info(`User logged in: ${user._id} (${user.phoneNumber})`);

    res.status(200).json({
      success: true,
      message: 'تم تسجيل الدخول بنجاح',
      data: {
        token,
        user: {
          id: user._id,
          name: user.name,
          phoneNumber: user.phoneNumber,
          role: user.role,
          institute: user.institute
        }
      }
    });
  } catch (error) {
    logger.error('Error in verifyOTP:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في التحقق من الرمز'
    });
  }
};

// @desc    Get current logged in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .populate('institute', 'name logo')
      .populate('group', 'name');

    res.status(200).json({
      success: true,
      data: user
    });
  } catch (error) {
    console.error('Error in getMe:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في جلب بيانات المستخدم'
    });
  }
};

// @desc    Logout user
// @route   POST /api/auth/logout
// @access  Private
exports.logout = async (req, res) => {
  res.status(200).json({
    success: true,
    message: 'تم تسجيل الخروج بنجاح'
  });
};
