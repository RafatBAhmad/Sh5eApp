const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getChatToken,
  getDirectory,
  ensureCircleRoom,
  notifyMessage
} = require('../controllers/chatController');
const { protect, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

// رمز توثيق المحادثات (Firebase Custom Token)
router.post('/token', getChatToken);

// جهات المراسلة المسموحة لهذا المستخدم (الطالب يرى حلقته فقط)
router.get('/directory', getDirectory);

// تهيئة/إصلاح غرفة محادثة حلقة قبل فتحها
router.post(
  '/rooms/circle/:groupId',
  [param('groupId').isMongoId().withMessage('معرف الحلقة غير صحيح')],
  validate,
  ensureCircleRoom
);

// إشعار Push لمستلمي رسالة (خفيف، بلا تخزين)
router.post('/notify', notifyMessage);

module.exports = router;
