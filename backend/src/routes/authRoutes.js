const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  requestOTP,
  verifyOTP,
  getMe,
  logout,
  refreshToken,
  revokeToken
} = require('../controllers/authController');
const { protect } = require('../middlewares/auth');

// OTP-specific rate limiter
const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 requests per windowMs
  message: {
    success: false,
    message: 'تم تجاوز عدد المحاولات المسموحة، يرجى المحاولة لاحقاً'
  },
  standardHeaders: true,
  legacyHeaders: false,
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
router.post('/refresh-token', refreshToken);

// Protected routes
router.get('/me', protect, getMe);
router.post('/logout', protect, logout);
router.post('/revoke-token', protect, revokeToken);

module.exports = router;
