const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  recipient: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  sender: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  type: {
    type: String,
    enum: ['recitation_scheduled', 'recitation_reminder', 'result_published', 'certificate_ready', 'attendance_alert', 'behavior', 'fee_reminder', 'general'],
    required: true
  },
  title: {
    type: String,
    required: true
  },
  message: {
    type: String,
    required: true
  },
  data: {
    type: mongoose.Schema.Types.Mixed
  },
  isRead: {
    type: Boolean,
    default: false
  },
  readAt: {
    type: Date
  },
  // متى يختفي الإشعار من تلقائه.
  //
  // إشعارات الدار (الإعلانات) تعيش يوماً واحداً: لوحة الإشعارات كانت
  // تتراكم فيها إعلانات قديمة لا معنى لها، ويبقى إعلان «حلقة اليوم»
  // أسبوعاً. غيرها (نتيجة، شهادة، موعد) يبقى بلا انتهاء — هو سجلّ لا
  // إعلان عابر، فحقل فارغ = لا انتهاء (فهرس TTL يتجاهل ما ليس تاريخاً).
  expiresAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

// Indexes
notificationSchema.index({ recipient: 1, isRead: 1 });
notificationSchema.index({ createdAt: -1 });
// حذف تلقائي عند بلوغ expiresAt (المهلة صفر: الوقت مكتوب في الحقل نفسه)
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// مفتاح التذكير: تبحث عنه مهمّة تذكير الحلقات كل خمس دقائق، فبلا فهرس
// يصير مسحاً لكل الإشعارات المتراكمة لا لتذكيرات اليوم
notificationSchema.index(
  { type: 1, 'data.reminderKey': 1 },
  { sparse: true }
);

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = Notification;
