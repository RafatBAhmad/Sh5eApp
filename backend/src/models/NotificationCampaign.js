const mongoose = require('mongoose');

// أرشيف الإشعارات الجماعية المرسلة من مدير/مشرف الدار — للسجل والمتابعة.
const notificationCampaignSchema = new mongoose.Schema({
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  title: {
    type: String,
    required: true,
    trim: true
  },
  body: {
    type: String,
    required: true,
    trim: true
  },
  // رابط داخلي اختياري (Deep Link) — مثل: /dues أو /announcements
  deepLink: {
    type: String,
    trim: true,
    default: null
  },
  // نوع الاستهداف: all=كل الأعضاء، groups=حلقات محددة، custom=أفراد محددون
  targetType: {
    type: String,
    enum: ['all', 'groups', 'custom'],
    required: true
  },
  // الحلقات المستهدفة (عند targetType=groups)
  targetGroups: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group'
  }],
  recipientCount: {
    type: Number,
    default: 0
  },
  sentBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true
});

notificationCampaignSchema.index({ institute: 1, createdAt: -1 });

module.exports = mongoose.model('NotificationCampaign', notificationCampaignSchema);
