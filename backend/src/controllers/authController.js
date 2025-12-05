const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/User');
const OTP = require('../models/OTP');
const RefreshToken = require('../models/RefreshToken');
const { sendSMS } = require('../utils/sms');
const logger = require('../utils/logger');

/**
 * إنشاء Access Token (قصير المدى)
 * @param {string} id - معرف المستخدم
 * @returns {string} JWT Access Token
 */
const generateAccessToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '15m'
  });
};

/**
 * إنشاء Refresh Token (طويل المدى)
 * @param {string} userId - معرف المستخدم
 * @param {string} ipAddress - عنوان IP للمستخدم
 * @returns {Promise<Object>} - { token, expiresAt }
 */
const generateRefreshToken = async (userId, ipAddress) => {
  // إنشاء token عشوائي آمن
  const token = crypto.randomBytes(40).toString('hex');

  // حساب تاريخ انتهاء الصلاحية
  const expiresAt = new Date();
  const expireDays = parseInt(process.env.JWT_REFRESH_EXPIRE?.replace('d', '')) || 7;
  expiresAt.setDate(expiresAt.getDate() + expireDays);

  // حفظ الـ refresh token في قاعدة البيانات
  await RefreshToken.create({
    token,
    user: userId,
    expiresAt,
    createdByIp: ipAddress
  });

  return { token, expiresAt };
};

/**
 * إنشاء OTP عشوائي مكون من 6 أرقام
 * @returns {string} رمز OTP
 */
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

    // Generate tokens
    const accessToken = generateAccessToken(user._id);
    const ipAddress = req.ip || req.connection.remoteAddress;
    const { token: refreshToken } = await generateRefreshToken(user._id, ipAddress);

    logger.info(`User logged in: ${user._id} (${user.phoneNumber})`);

    res.status(200).json({
      success: true,
      message: 'تم تسجيل الدخول بنجاح',
      data: {
        accessToken,
        refreshToken,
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

/**
 * تحديث Access Token باستخدام Refresh Token
 *
 * @desc    Refresh access token
 * @route   POST /api/auth/refresh-token
 * @access  Public
 */
exports.refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token مطلوب'
      });
    }

    // البحث عن الـ refresh token في قاعدة البيانات
    const tokenDoc = await RefreshToken.findOne({ token: refreshToken });

    if (!tokenDoc) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token غير صالح'
      });
    }

    // التحقق من أن الـ token نشط (غير ملغي وغير منتهي)
    if (!tokenDoc.isActive()) {
      return res.status(401).json({
        success: false,
        message: 'Refresh token منتهي الصلاحية أو ملغي'
      });
    }

    // التحقق من وجود المستخدم
    const user = await User.findById(tokenDoc.user);

    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'المستخدم غير موجود أو غير نشط'
      });
    }

    // إنشاء access token جديد
    const newAccessToken = generateAccessToken(user._id);

    // Rotation: إنشاء refresh token جديد وإلغاء القديم (أفضل ممارسة أمنية)
    const ipAddress = req.ip || req.connection.remoteAddress;
    const { token: newRefreshToken } = await generateRefreshToken(user._id, ipAddress);

    // إلغاء الـ refresh token القديم
    tokenDoc.revoked = true;
    tokenDoc.revokedAt = new Date();
    tokenDoc.revokedByIp = ipAddress;
    tokenDoc.replacedByToken = newRefreshToken;
    await tokenDoc.save();

    logger.info(`Tokens refreshed for user: ${user._id}`);

    res.status(200).json({
      success: true,
      message: 'تم تحديث الجلسة بنجاح',
      data: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken
      }
    });
  } catch (error) {
    logger.error('Error in refreshToken:', { error: error.message, stack: error.stack });
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تحديث الجلسة'
    });
  }
};

/**
 * تسجيل خروج المستخدم وإلغاء refresh token
 *
 * @desc    Logout user and revoke refresh token
 * @route   POST /api/auth/logout
 * @access  Private
 */
exports.logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    // إلغاء الـ refresh token إذا تم إرساله
    if (refreshToken) {
      const tokenDoc = await RefreshToken.findOne({ token: refreshToken });

      if (tokenDoc && tokenDoc.isActive()) {
        tokenDoc.revoked = true;
        tokenDoc.revokedAt = new Date();
        tokenDoc.revokedByIp = req.ip || req.connection.remoteAddress;
        await tokenDoc.save();
      }
    }

    // إلغاء جميع refresh tokens للمستخدم (اختياري - يمكن تعطيله إذا كنت تريد السماح بجلسات متعددة)
    // await RefreshToken.updateMany(
    //   { user: req.user.id, revoked: false },
    //   { revoked: true, revokedAt: new Date() }
    // );

    logger.info(`User logged out: ${req.user.id}`);

    res.status(200).json({
      success: true,
      message: 'تم تسجيل الخروج بنجاح'
    });
  } catch (error) {
    logger.error('Error in logout:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في تسجيل الخروج'
    });
  }
};

/**
 * إلغاء refresh token محدد
 *
 * @desc    Revoke a specific refresh token
 * @route   POST /api/auth/revoke-token
 * @access  Private
 */
exports.revokeToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token مطلوب'
      });
    }

    const tokenDoc = await RefreshToken.findOne({ token: refreshToken, user: req.user.id });

    if (!tokenDoc) {
      return res.status(404).json({
        success: false,
        message: 'Refresh token غير موجود'
      });
    }

    if (tokenDoc.revoked) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token ملغي بالفعل'
      });
    }

    tokenDoc.revoked = true;
    tokenDoc.revokedAt = new Date();
    tokenDoc.revokedByIp = req.ip || req.connection.remoteAddress;
    await tokenDoc.save();

    res.status(200).json({
      success: true,
      message: 'تم إلغاء الجلسة بنجاح'
    });
  } catch (error) {
    logger.error('Error in revokeToken:', error);
    res.status(500).json({
      success: false,
      message: 'حدث خطأ في إلغاء الجلسة'
    });
  }
};
