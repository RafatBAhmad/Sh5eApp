const Notification = require('../models/Notification');
const logger = require('../utils/logger');

// @desc    Get my notifications (paginated) with unread count
// @route   GET /api/notifications
// @access  Private
exports.getNotifications = async (req, res) => {
  try {
    const { page, limit, unreadOnly } = req.query;

    const query = { recipient: req.user._id };
    if (unreadOnly === 'true') query.isRead = false;

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

    const [total, unreadCount, notifications] = await Promise.all([
      Notification.countDocuments(query),
      Notification.countDocuments({ recipient: req.user._id, isRead: false }),
      Notification.find(query)
        .populate('sender', 'name')
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      count: notifications.length,
      unreadCount,
      data: notifications,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in getNotifications:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الإشعارات' });
  }
};

// @desc    Get unread notifications count only (lightweight badge polling)
// @route   GET /api/notifications/unread-count
// @access  Private
exports.getUnreadCount = async (req, res) => {
  try {
    const unreadCount = await Notification.countDocuments({
      recipient: req.user._id,
      isRead: false
    });

    res.status(200).json({ success: true, data: { unreadCount } });
  } catch (error) {
    logger.error('Error in getUnreadCount:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب عدد الإشعارات' });
  }
};

// @desc    Mark a notification as read
// @route   PUT /api/notifications/:id/read
// @access  Private
exports.markAsRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id },
      { isRead: true, readAt: new Date() },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ success: false, message: 'الإشعار غير موجود' });
    }

    res.status(200).json({ success: true, data: notification });
  } catch (error) {
    logger.error('Error in markAsRead:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الإشعار' });
  }
};

// @desc    Mark all my notifications as read
// @route   PUT /api/notifications/read-all
// @access  Private
exports.markAllAsRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { recipient: req.user._id, isRead: false },
      { isRead: true, readAt: new Date() }
    );

    res.status(200).json({
      success: true,
      message: 'تم تحديد جميع الإشعارات كمقروءة'
    });
  } catch (error) {
    logger.error('Error in markAllAsRead:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الإشعارات' });
  }
};
