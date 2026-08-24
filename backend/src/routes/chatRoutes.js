const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getChatToken,
  getDirectory,
  getRoomImages,
  ensureCircleRoom,
  ensureGeneralRoom,
  createGroupRoom,
  syncAllRooms,
  addRoomMembers,
  removeRoomMember,
  notifyMessage
} = require('../controllers/chatController');
const { uploadChatMedia } = require('../controllers/chatMediaController');
const { protect, requireInstitute, authorize } = require('../middlewares/auth');

router.use(protect, requireInstitute);

// رفع وسيطة محادثة (صورة/صوت/ملصق) — بديلٌ عن Firebase Storage.
//
// محلّل جسمٍ خاصّ بحدٍّ أوسع: المحتوى base64 وهو يزيد الحجم ثلثاً،
// والحدّ العام (ميغابايت) يردّ ملاحظةً صوتيةً قصيرة. الحدّ الحقيقي لكل
// نوع يُفحص في المتحكّم بعد فكّ الترميز.
router.post(
  '/media',
  express.json({ limit: '8mb' }),
  [
    body('chatId').isString().trim().notEmpty().withMessage('معرّف المحادثة مطلوب'),
    body('kind').isIn(['image', 'voice', 'sticker', 'file'])
      .withMessage('نوع الوسيطة غير معروف'),
    body('contentType').isString().trim().notEmpty()
      .withMessage('نوع المحتوى مطلوب'),
    body('data').isString().notEmpty().withMessage('محتوى الملف مطلوب')
  ],
  validate,
  uploadChatMedia
);

// رمز توثيق المحادثات (Firebase Custom Token)
router.post('/token', getChatToken);

// جهات المراسلة المسموحة لهذا المستخدم (الطالب يرى حلقته فقط)
router.get('/directory', getDirectory);

// صور المحادثات (صور الحلقات وشعار الدار) — تُجلب مرة لكل جلسة
router.get('/room-images', getRoomImages);

// تهيئة/إصلاح غرفة محادثة حلقة قبل فتحها
router.post(
  '/rooms/circle/:groupId',
  [param('groupId').isMongoId().withMessage('معرف الحلقة غير صحيح')],
  validate,
  ensureCircleRoom
);

// مزامنة كل الغرف دفعةً واحدة — للإدارة
router.post('/rooms/sync', authorize('super_admin', 'admin'), syncAllRooms);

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

// أعضاء المجموعة: منشئها يضمّ ويُخرج بلا حاجة لصلاحية إشراف على الدار
router.post(
  '/rooms/:chatId/members',
  [
    body('userIds').isArray({ min: 1, max: 100 })
      .withMessage('حدد عضواً واحداً على الأقل'),
    body('userIds.*').isMongoId().withMessage('معرف عضو غير صحيح')
  ],
  validate,
  addRoomMembers
);

router.delete(
  '/rooms/:chatId/members/:userId',
  [param('userId').isMongoId().withMessage('معرف عضو غير صحيح')],
  validate,
  removeRoomMember
);

// إشعار Push لمستلمي رسالة (خفيف، بلا تخزين)
router.post('/notify', notifyMessage);

module.exports = router;
