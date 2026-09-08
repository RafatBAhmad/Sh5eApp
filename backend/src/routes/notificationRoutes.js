const express = require('express');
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

// فحصُ الإشعارات: إشعارٌ إلى أجهزة صاحب الطلب وحدها، وجوابٌ يقول ما جرى.
// بلا `requireInstitute`: من لا دارَ له يسأل عن إشعاراته كما يسأل غيره
router.post('/self-test', selfTest);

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
