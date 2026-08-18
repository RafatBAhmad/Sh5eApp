const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getChatToken,
  getDirectory,
  ensureCircleRoom,
  ensureGeneralRoom,
  createGroupRoom,
  notifyMessage
} = require('../controllers/chatController');
const { body } = require('express-validator');
const { protect, requireInstitute, authorize } = require('../middlewares/auth');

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

// غرفة الدار العامة — عضويتها من قاعدة البيانات لا من الجهاز
router.post('/rooms/general', ensureGeneralRoom);

// مجموعة مخصّصة — الخادم يتحقق من كل عضو، فلا يُضاف من هو خارج النطاق
router.post(
  '/rooms/custom',
  authorize('super_admin', 'admin', 'teacher'),
  [
    body('name').trim().isLength({ min: 2, max: 60 })
      .withMessage('اسم المجموعة بين حرفين و60 حرفاً'),
    body('memberIds').isArray({ min: 1, max: 200 })
      .withMessage('اختر عضواً واحداً على الأقل'),
    body('memberIds.*').isMongoId().withMessage('معرف عضو غير صحيح')
  ],
  validate,
  createGroupRoom
);

// إشعار Push لمستلمي رسالة (خفيف، بلا تخزين)
router.post('/notify', notifyMessage);

module.exports = router;
