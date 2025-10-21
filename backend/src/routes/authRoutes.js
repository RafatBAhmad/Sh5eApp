const express = require('express');
const router = express.Router();
const {
  requestOTP,
  verifyOTP,
  getMe,
  logout
} = require('../controllers/authController');
const { protect } = require('../middlewares/auth');

router.post('/request-otp', requestOTP);
router.post('/verify-otp', verifyOTP);
router.get('/me', protect, getMe);
router.post('/logout', protect, logout);

module.exports = router;
