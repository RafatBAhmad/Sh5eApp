const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  sendCampaign,
  getCampaigns
} = require('../controllers/notificationController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect);

router.get('/', getNotifications);
router.get('/unread-count', getUnreadCount);
router.put('/read-all', markAllAsRead);

// إشعارات مركزية مستهدفة + أرشيفها (مدير/مشرف الدار)
router.post('/campaign', requireInstitute, authorize('super_admin', 'admin'), sendCampaign);
router.get('/campaigns', requireInstitute, authorize('super_admin', 'admin'), getCampaigns);
router.put(
  '/:id/read',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  markAsRead
);

module.exports = router;
