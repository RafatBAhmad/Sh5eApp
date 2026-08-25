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
const ChatMedia = require('../models/ChatMedia');
const {
  createReport,
  listReports,
  reviewReport,
  blockUser,
  unblockUser,
  listBlocked
} = require('../controllers/moderationController');
const { protect, requireInstitute, authorize } = require('../middlewares/auth');

router.use(protect, requireInstitute);

// رفع وسيطة محادثة (صورة/صوت/ملصق/فيديو) — بديلٌ عن Firebase Storage.
//
// محلّل جسمٍ خاصّ بحدٍّ أوسع: المحتوى base64 وهو يزيد الحجم ثلثاً،
// والحدّ العام (ميغابايت) يردّ ملاحظةً صوتيةً قصيرة. الحدّ الحقيقي لكل
// نوع يُفحص في المتحكّم بعد فكّ الترميز. وستةَ عشرَ لأجل الفيديو:
// تسعةُ ميغابايت تصير اثني عشر بالترميز، فلا يسعها الثمانية.
router.post(
  '/media',
  express.json({ limit: '16mb' }),
  [
    body('chatId').isString().trim().notEmpty().withMessage('معرّف المحادثة مطلوب'),
    body('kind').isIn(ChatMedia.KINDS)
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

// ===== الإبلاغ والحظر =====
//
// تشترطهما سياسة المتاجر على كل تطبيقٍ فيه محتوىً ينشئه المستخدمون:
// الإبلاغ متاحٌ لكل عضو (فقد يكون المسيء هو من يشرف عليه)، والبتّ في
// البلاغات لإدارة الدار.
router.post(
  '/reports',
  [
    body('chatId').isString().trim().notEmpty()
      .withMessage('معرّف المحادثة مطلوب'),
    body('reason').isIn(['harassment', 'sexual', 'violence', 'spam', 'other'])
      .withMessage('اختر سبب البلاغ'),
    // مطلوب لا اختياري: الفهرس الفريد الذي يمنع تكرار البلاغ جزئيٌّ
    // معلَّقٌ عليه، فلو غاب لأمكن إغراق الإدارة ببلاغاتٍ بلا حدّ
    body('messageId').isString().trim().notEmpty()
      .withMessage('معرّف الرسالة مطلوب'),
    body('reportedUserId').optional().isMongoId(),
    body('reportedName').optional().isString().trim().isLength({ max: 120 }),
    body('messageText').optional().isString().isLength({ max: 2000 }),
    body('messageMediaUrl').optional().isString().isLength({ max: 500 }),
    body('note').optional().isString().trim().isLength({ max: 1000 })
  ],
  validate,
  createReport
);

// الشيخ مستثنىً عمداً وإن كان يُشرف على حلقته في غير هذا الباب: أكثر
// ما يُبلَّغ عنه يقع في حلقةٍ هو شيخها، فلو مَلَك البتَّ لأمكنه أن يُغلق
// بلاغاً عن نفسه.
router.get('/reports', authorize('super_admin', 'admin'), listReports);

router.patch(
  '/reports/:id',
  authorize('super_admin', 'admin'),
  [
    param('id').isMongoId().withMessage('معرّف غير صحيح'),
    body('status').isIn(['actioned', 'dismissed'])
      .withMessage('حالة غير معروفة'),
    body('reviewNote').optional().isString().trim().isLength({ max: 1000 })
  ],
  validate,
  reviewReport
);

router.get('/block', listBlocked);
router.post(
  '/block/:userId',
  [param('userId').isMongoId().withMessage('معرف عضو غير صحيح')],
  validate,
  blockUser
);
router.delete(
  '/block/:userId',
  [param('userId').isMongoId().withMessage('معرف عضو غير صحيح')],
  validate,
  unblockUser
);

module.exports = router;
