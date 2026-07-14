const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead
} = require('../controllers/notificationController');
const { protect } = require('../middlewares/auth');

router.use(protect);

router.get('/', getNotifications);
router.get('/unread-count', getUnreadCount);
router.put('/read-all', markAllAsRead);
router.put(
  '/:id/read',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  markAsRead
);

module.exports = router;
