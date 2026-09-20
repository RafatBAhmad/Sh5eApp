const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  requestOTP,
  verifyOTP,
  login,
  getMe,
  logout,
  refreshToken,
  revokeToken,
  registerFcmToken,
  getProfiles,
  createProfile,
  deleteProfile,
  previewAccountDeletion,
  deleteAccount,
  changePassword,
  enrollTrustedDevice,
  loginWithTrustedDevice,
  revokeMyTrustedDevice,
  listTrustedDevices,
  revokeTrustedDevice
} = require('../controllers/authController');
const { protect } = require('../middlewares/auth');

const isTest = process.env.NODE_ENV === 'test';

// OTP-specific rate limiter (configurable via env vars)
const otpLimiter = rateLimit({
  windowMs: parseInt(process.env.OTP_RATE_LIMIT_WINDOW) || 15 * 60 * 1000,
  max: parseInt(process.env.OTP_RATE_LIMIT_MAX) || 5,
  message: {
    success: false,
    message: 'تم تجاوز عدد المحاولات المسموحة، يرجى المحاولة لاحقاً'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTest
});

// Login-specific rate limiter
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 login attempts per windowMs
  message: {
    success: false,
    message: 'تم تجاوز عدد محاولات تسجيل الدخول، يرجى المحاولة لاحقاً'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTest
});

// Validation middleware
const validatePhoneNumber = [
  body('phoneNumber')
    .matches(/^\+[1-9]\d{1,14}$/)
    .withMessage('رقم الهاتف يجب أن يكون بصيغة E.164 (مثال: +966501234567)')
];

// Public routes
router.post('/request-otp', otpLimiter, validatePhoneNumber, validate, requestOTP);
router.post('/verify-otp', loginLimiter, validatePhoneNumber, validate, verifyOTP);
router.post(
  '/login',
  loginLimiter,
  [
    ...validatePhoneNumber,
    body('password').notEmpty().withMessage('كلمة السر مطلوبة')
  ],
  validate,
  login
);
router.post('/refresh-token', refreshToken);

// Protected routes
router.get('/me', protect, getMe);
router.post('/logout', protect, logout);
router.post('/revoke-token', protect, revokeToken);
router.post('/fcm-token', protect, registerFcmToken);

// ملفات الحساب (المالك + الملفات الفرعية بأسماء مختلفة)
router.get('/profiles', protect, getProfiles);
router.post('/profiles', protect, createProfile);
router.delete('/profiles/:id', protect, deleteProfile);

// تغيير كلمة السر من داخل الحساب
router.post(
  '/change-password',
  protect,
  // يقارن كلمة السر الحالية، فيلزمه حدّ محاولات كالدخول: رمزٌ مسروق
  // بلا حدٍّ هنا يجرّب كلمة السر آلاف المرات من داخل الحساب
  loginLimiter,
  [body('newPassword').isLength({ min: 6 })
    .withMessage('كلمة السر الجديدة 6 أحرف على الأقل')],
  validate,
  changePassword
);

/**
 * **الدخولُ بالبصمة**: الجهازُ يُمنَح رمزاً، والبصمةُ تفتحه في الجهاز.
 *
 * والدخولُ به بابٌ عامٌّ كالدخول بكلمة السر، فيلزمه حدُّ المحاولات
 * نفسُه: رمزٌ يُخمَّن بلا حدٍّ هو كلمةُ سرٍّ تُخمَّن بلا حدّ. وإن كان
 * الرمزُ أطولَ من أن يُخمَّن، فالحدُّ يمنع أن يُجرَّب ما سُرق من قائمة.
 */
router.post('/devices', protect, enrollTrustedDevice);
router.post('/devices/login', loginLimiter, loginWithTrustedDevice);
router.post('/devices/revoke-mine', protect, revokeMyTrustedDevice);
router.get('/devices', protect, listTrustedDevices);
router.delete('/devices/:id', protect, revokeTrustedDevice);

// حذف الحساب نهائياً — متطلّب App Store 5.1.1(v).
// المعاينة تُخبر المستخدم بما سيُحذف، والتنفيذ يطلب كلمة تأكيد + كلمة السر.
router.get('/delete-account/preview', protect, previewAccountDeletion);
router.post('/delete-account', protect, deleteAccount);

module.exports = router;
