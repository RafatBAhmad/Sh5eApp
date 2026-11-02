const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const rateLimit = require('express-rate-limit');
const validate = require('../middlewares/validate');
const {
  createInstitute,
  joinInstitute,
  leaveInstitute,
  switchInstitute,
  getMyInstitute,
  getInstituteByInviteCode,
  updateMyInstitute,
  regenerateInviteCode,
  getInstituteStats,
  updateSemesterRules,
  updateBanner,
  updateBanners,
  updateRules,
  updateGradingRules
} = require('../controllers/instituteController');
const { getMySubscription } = require('../controllers/subscriptionController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

// Public route: preview an institute before joining
//
// **وهو البابُ الوحيدُ الذي يُجيب عن رمزٍ بلا توثيق**: يقول لمن سأل
// أصحيحٌ هو أم لا، ويُعطيه اسمَ الدار. فمن أراد أن يتحسّس رمزاً
// فمن ههنا — ولا حدَّ عليه إلّا الحدُّ العامّ (٣٠٠ كلَّ ربع ساعة)،
// وهو موضوعٌ لحركةِ تطبيقٍ لا لتحسُّسٍ متتابع.
//
// والفحصُ قبل الانضمام حاجةٌ حقيقية — يرى اسمَ الدار قبل أن يدخلها —
// فلا يُغلق البابُ، ولكن يُضيَّق على قدر الحاجة: اثنتا عشرة محاولةً
// في ربع ساعة تكفي من يُصحّح طبعةَ إصبع، ولا تكفي من يَمسح.
const invitePreviewLimiter = rateLimit({
  windowMs: parseInt(process.env.INVITE_PREVIEW_WINDOW_MS, 10) || 15 * 60 * 1000,
  max: parseInt(process.env.INVITE_PREVIEW_MAX, 10) || 12,
  message: {
    success: false,
    message: 'تم تجاوز عدد المحاولات المسموحة، يرجى المحاولة لاحقاً'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test'
});

router.get('/invite/:code', invitePreviewLimiter, getInstituteByInviteCode);

// Protected routes
router.use(protect);

const createInstituteValidation = [
  body('name').trim().notEmpty().withMessage('اسم الدار مطلوب')
    .isLength({ max: 100 }).withMessage('اسم الدار طويل جداً'),
  body('description').optional().trim().isLength({ max: 500 })
];

router.post('/', createInstituteValidation, validate, createInstitute);

router.post(
  '/join',
  [body('inviteCode').trim().notEmpty().withMessage('رمز الدعوة مطلوب')],
  validate,
  joinInstitute
);

router.post('/leave', requireInstitute, leaveInstitute);
router.post(
  '/switch',
  [body('instituteId').isMongoId().withMessage('معرف الدار غير صحيح')],
  validate,
  switchInstitute
);

router.get('/me', requireInstitute, getMyInstitute);
router.put('/me', requireInstitute, authorize('super_admin', 'admin'), updateMyInstitute);
router.post('/me/regenerate-invite', requireInstitute, authorize('super_admin', 'admin'), regenerateInviteCode);
router.get('/me/stats', requireInstitute, authorize('super_admin', 'admin'), getInstituteStats);
router.put('/me/semester-rules', requireInstitute, authorize('super_admin', 'admin'), updateSemesterRules);
router.put('/me/banner', requireInstitute, authorize('super_admin', 'admin'), updateBanner);
// حتى خمسة إعلانات تُعرض بطاقاتٍ متتالية
router.put('/me/banners', requireInstitute, authorize('super_admin', 'admin'), updateBanners);
// قاعدة احتساب العلامة من الأخطاء (الفتح والتعتّة والتنبيه)
router.put('/me/grading-rules', requireInstitute, authorize('super_admin', 'admin'), updateGradingRules);
router.put('/me/rules', requireInstitute, authorize('super_admin', 'admin'), updateRules);
// حالة الاشتراك + الأسعار ورقم واتساب التواصل (لشاشة الاشتراك)
router.get('/me/subscription', requireInstitute,
  authorize('super_admin', 'admin'), getMySubscription);

module.exports = router;
