const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getOverview,
  getInstitutes,
  createUser,
  broadcast,
  setSubscription,
  getPendingInstitutes,
  approveInstitute,
  rejectInstitute,
  listAccounts,
  setAccountFrozen,
  setAccountPassword,
  requestAccountDeletion,
  cancelAccountDeletion,
  deleteAccountNow
} = require('../controllers/adminController');
const {
  getSettings,
  updateSettings,
  activatePlan,
  freezeInstitute,
  unfreezeInstitute,
  requestDeletion,
  cancelDeletion,
  deleteInstituteNow
} = require('../controllers/subscriptionController');
const {
  getStorageUsage,
  listChatMedia,
  deleteChatMedia,
  purgeChatMedia
} = require('../controllers/storageController');
const {
  listAll: listDhikr,
  createCategory,
  updateCategory,
  removeCategory,
  reorderCategories,
  createItem,
  updateItem,
  removeItem,
  reorderItems
} = require('../controllers/dhikrAdminController');
const ChatMedia = require('../models/ChatMedia');
const { protect, requirePlatformAdmin } = require('../middlewares/auth');

// كل المسارات لمطوّر المنصة فقط
router.use(protect, requirePlatformAdmin);

router.get('/overview', getOverview);
router.get('/institutes', getInstitutes);

// ===== مساحة القاعدة ووسائط المحادثة =====
//
// الوسائط صارت تُحفظ عندنا لا في Firebase Storage، وهي أثقل ما في
// القاعدة — فمن يدير المنصّة يرى الرقم ويملك تقليمه.
router.get('/storage', getStorageUsage);
router.get('/storage/media', listChatMedia);
router.delete(
  '/storage/media/:id',
  [param('id').isMongoId().withMessage('معرّف غير صحيح')],
  validate,
  deleteChatMedia
);
router.post(
  '/storage/media/purge',
  [
    body('olderThanDays').isInt({ min: 1 })
      .withMessage('حدّد عدد الأيام (يوم فأكثر)'),
    body('instituteId').optional().isMongoId(),
    body('kind').optional().isIn(ChatMedia.KINDS),
    // strict: وإلا قَبِل النصّ "false" — وهو صادقٌ في جافاسكربت، فتُقرأ
    // معاينةً طلبَ حذفٍ صريح. نردّه ٤٠٠ ولا نخمّن مراد صاحبه.
    body('dryRun').optional().isBoolean({ strict: true })
  ],
  validate,
  purgeChatMedia
);

router.post(
  '/users',
  [
    body('name').trim().notEmpty().withMessage('الاسم مطلوب'),
    body('phoneNumber')
      .matches(/^\+[1-9]\d{1,14}$/)
      .withMessage('رقم الهاتف يجب أن يكون بصيغة E.164 (مثال: +970599000000)'),
    body('role')
      .optional()
      .isIn(['super_admin', 'admin', 'teacher', 'student', 'parent'])
      .withMessage('الدور غير صحيح'),
    body('instituteId').optional().isMongoId().withMessage('معرف الدار غير صحيح'),
    // كلمة سر اختيارية — بها يدخل المستخدم فوراً بلا رمز تحقق
    body('password')
      .optional({ checkFalsy: true })
      .isLength({ min: 6, max: 64 })
      .withMessage('كلمة السر من 6 أحرف على الأقل')
  ],
  validate,
  createUser
);

router.post(
  '/broadcast',
  [
    body('title').trim().notEmpty().isLength({ max: 100 }).withMessage('العنوان مطلوب (حتى 100 حرف)'),
    body('message').trim().notEmpty().isLength({ max: 500 }).withMessage('نص الإشعار مطلوب (حتى 500 حرف)'),
    body('target').isIn(['all', 'institute', 'role']).withMessage('الهدف غير صحيح'),
    body('instituteId').optional().isMongoId(),
    body('role').optional().isIn(['super_admin', 'admin', 'teacher', 'student', 'parent'])
  ],
  validate,
  broadcast
);

router.put(
  '/institutes/:id/subscription',
  [
    param('id').isMongoId().withMessage('معرف غير صحيح'),
    body('plan').optional().isIn(['trial', 'free', 'paid']).withMessage('الخطة غير صحيحة'),
    body('status').optional().isIn(['active', 'suspended']).withMessage('الحالة غير صحيحة'),
    body('expiresAt').optional({ nullable: true }).isISO8601().withMessage('تاريخ غير صحيح'),
    body('notes').optional().trim().isLength({ max: 500 }),
    body('monthlyFee').optional().isFloat({ min: 0 }).withMessage('الرسوم غير صحيحة')
  ],
  validate,
  setSubscription
);

// طلبات إنشاء الدور (موافقة/رفض)
router.get('/institutes/pending', getPendingInstitutes);
router.post('/institutes/:id/approve',
  [param('id').isMongoId()], validate, approveInstitute);
router.post('/institutes/:id/reject',
  [param('id').isMongoId(), body('reason').optional().trim().isLength({ max: 300 })],
  validate, rejectInstitute);

// ===== إعدادات المنصة والأسعار =====
router.get('/settings', getSettings);
router.put('/settings', updateSettings);

// ===== الاشتراكات: تفعيل الباقات =====
router.post(
  '/institutes/:id/activate',
  [
    param('id').isMongoId(),
    body('plan').isIn(['monthly', 'semiannual', 'yearly', 'free'])
      .withMessage('الباقة غير صحيحة'),
    body('amountPaid').optional().isFloat({ min: 0 }),
    body('startDate').optional().isISO8601()
  ],
  validate,
  activatePlan
);

// ===== التجميد وفك التجميد =====
router.post('/institutes/:id/freeze',
  [param('id').isMongoId()], validate, freezeInstitute);
router.post('/institutes/:id/unfreeze',
  [param('id').isMongoId()], validate, unfreezeInstitute);

// ===== الحذف المؤجَّل (30 يوماً) واستعادته =====
router.post('/institutes/:id/request-deletion',
  [param('id').isMongoId()], validate, requestDeletion);
router.post('/institutes/:id/cancel-deletion',
  [param('id').isMongoId()], validate, cancelDeletion);
// حذفٌ نهائيّ الآن بلا مهلة — يُشترط كتابة اسم الدار في الجسم
router.delete('/institutes/:id',
  [
    param('id').isMongoId(),
    body('confirmName').trim().notEmpty().withMessage('اكتب اسم الدار للتأكيد')
  ],
  validate,
  deleteInstituteNow);

// ===== إدارة الحسابات: تجميد، حذف مؤجَّل 30 يوماً، حذف نهائي فوري =====
router.get('/accounts', listAccounts);
// كلمةُ سرٍّ جديدةٍ لحسابٍ نسي صاحبُه كلمتَه — بلا القديمة، وتُنهى
// جلساتُه كلُّها إذ هذا بابُ «فقدتُها»
router.put(
  '/accounts/:id/password',
  [
    param('id').isMongoId().withMessage('معرف غير صحيح'),
    body('newPassword').isLength({ min: 6 })
      .withMessage('كلمة السر الجديدة 6 أحرف على الأقل')
  ],
  validate,
  setAccountPassword
);

router.post('/accounts/:id/freeze',
  [param('id').isMongoId()], validate, setAccountFrozen(true));
router.post('/accounts/:id/unfreeze',
  [param('id').isMongoId()], validate, setAccountFrozen(false));
router.post('/accounts/:id/request-deletion',
  [param('id').isMongoId()], validate, requestAccountDeletion);
router.post('/accounts/:id/cancel-deletion',
  [param('id').isMongoId()], validate, cancelAccountDeletion);
router.delete('/accounts/:id',
  [param('id').isMongoId()], validate, deleteAccountNow);

/**
 * ===== الأذكار: تحريرُها من اللوحة =====
 *
 * وقراءتُها للناس مفتوحةٌ بلا توثيق (`/api/public/dhikr`)، وتحريرُها
 * هنا خلف حارس اللوحة — فالنصُّ يقرؤه الناسُ كلَّ صباحٍ ومساء، ولا
 * يكتبه إلا مطوّرُ المنصّة.
 *
 * **والترتيبُ قبل `:key`**: لولا ذلك لَابتلع المسارُ المتغيّر كلمةَ
 * `order` فقُرئت مفتاحَ بابٍ اسمُه «order»، فيُردّ «الباب غير موجود»
 * على كلّ محاولة ترتيب.
 */
// وطولُ المفتاح يتبع نموذجَه: البابُ أربعون والذكرُ ستّون. ولو وُحّدا
// على الأوسع لَمرّ مفتاحُ بابٍ طويلٌ من الحارس ثمّ ردّه النموذج، فيخرج
// خطأُ خادمٍ في موضعِ ردٍّ مفهوم
const keyRule = (where, max = 60) => where.trim().toLowerCase()
  .matches(new RegExp(`^[a-z0-9_-]{2,${max}}$`))
  .withMessage(`المفتاح حروفٌ لاتينية صغيرة وأرقام (٢-${max})`);

router.get('/dhikr', listDhikr);

router.put('/dhikr/categories/order',
  [body('keys').isArray({ min: 1 }).withMessage('أرسل ترتيب الأبواب')],
  validate, reorderCategories);
router.post('/dhikr/categories',
  [body('title').trim().notEmpty().withMessage('عنوان الباب مطلوب')],
  validate, createCategory);
router.put('/dhikr/categories/:key',
  [keyRule(param('key'), 40)], validate, updateCategory);
router.delete('/dhikr/categories/:key',
  [keyRule(param('key'), 40)], validate, removeCategory);

router.put('/dhikr/items/order',
  [
    keyRule(body('category'), 40),
    body('keys').isArray({ min: 1 }).withMessage('أرسل ترتيب الأذكار')
  ],
  validate, reorderItems);
router.post('/dhikr/items',
  [
    keyRule(body('category'), 40),
    body('text').trim().notEmpty().withMessage('نصّ الذكر مطلوب')
  ],
  validate, createItem);
router.put('/dhikr/items/:key',
  [keyRule(param('key'))], validate, updateItem);
router.delete('/dhikr/items/:key',
  [keyRule(param('key'))], validate, removeItem);

module.exports = router;
