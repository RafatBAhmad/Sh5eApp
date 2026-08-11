const express = require('express');
const router = express.Router();
const {
  getChatToken,
  getDirectory,
  notifyMessage
} = require('../controllers/chatController');
const { protect, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

// رمز توثيق المحادثات (Firebase Custom Token)
router.post('/token', getChatToken);

// جهات المراسلة المسموحة لهذا المستخدم (الطالب يرى حلقته فقط)
router.get('/directory', getDirectory);

// إشعار Push لمستلمي رسالة (خفيف، بلا تخزين)
router.post('/notify', notifyMessage);

module.exports = router;
