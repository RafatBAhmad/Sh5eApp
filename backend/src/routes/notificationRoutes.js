const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  sendCampaign,
  getCampaigns,
  sendNudge,
  selfTest
} = require('../controllers/notificationController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect);

router.get('/', getNotifications);
router.get('/unread-count', getUnreadCount);
router.put('/read-all', markAllAsRead);

/**
 * وللفحص حدٌّ: خمسٌ في الدقيقة تكفي من يجرّب، ولا تكفي من يعبث.
 *
 * ومداهُ ضيّقٌ أصلاً — لا يُرسل إلّا إلى أجهزة صاحبه — لكنّ كلَّ كبسةٍ
 * دفعةٌ تُحسَب على فايربيس، فلا يُترك بابٌ يُكبَس بلا عدد.
 *
 * والعدُّ بالعضو لا بالعنوان: الدارُ كلُّها قد تخرج من عنوانٍ واحد.
 */
const selfTestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: (req) => String(req.user?._id || req.ip),
  message: {
    success: false,
    message: 'تمهّلْ قليلاً — أكثرتَ من الفحص في دقيقة'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test'
});

// فحصُ الإشعارات: إشعارٌ إلى أجهزة صاحب الطلب وحدها، وجوابٌ يقول ما جرى.
// بلا `requireInstitute`: من لا دارَ له يسأل عن إشعاراته كما يسأل غيره
router.post('/self-test', selfTestLimiter, selfTest);

// إشعارات مركزية مستهدفة + أرشيفها (مدير/مشرف الدار)
router.post('/campaign', requireInstitute, authorize('super_admin', 'admin'), sendCampaign);
router.get('/campaigns', requireInstitute, authorize('super_admin', 'admin'), getCampaigns);

// تنبيه يدويّ على شيءٍ بعينه — بلا `authorize`: الصلاحية تُقاس بالموضوع
// نفسه (شيخ الحلقة، طرفا الجلسة، من يرى الطالب) لا بالدور وحده
router.post(
  '/nudge',
  requireInstitute,
  [
    body('subject').isIn(['recitation', 'group', 'student'])
      .withMessage('موضوع التنبيه غير صحيح'),
    body('id').isMongoId().withMessage('معرف غير صحيح'),
    body('title').optional().trim().isLength({ max: 120 }),
    body('body').optional().trim().isLength({ max: 500 })
  ],
  validate,
  sendNudge
);
router.put(
  '/:id/read',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  markAsRead
);

module.exports = router;
