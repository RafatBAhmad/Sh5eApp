const mongoose = require('mongoose');

/**
 * نموذج Refresh Token لتخزين وإدارة رموز التحديث
 * يستخدم للسماح للمستخدمين بتحديث access token بدون الحاجة لإعادة تسجيل الدخول
 */
const refreshTokenSchema = new mongoose.Schema({
  token: {
    type: String,
    required: true,
    unique: true,
    index: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  expiresAt: {
    type: Date,
    required: true,
    index: true
  },
  createdByIp: {
    type: String
  },
  revoked: {
    type: Boolean,
    default: false
  },
  revokedAt: {
    type: Date
  },
  revokedByIp: {
    type: String
  },
  replacedByToken: {
    type: String
  }
}, {
  timestamps: true
});

// Index للحذف التلقائي للـ tokens المنتهية
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Index مركب للاستعلامات الشائعة
refreshTokenSchema.index({ user: 1, revoked: 1 });

/**
 * التحقق من صلاحية الـ refresh token
 * @returns {boolean}
 */
refreshTokenSchema.methods.isExpired = function() {
  return Date.now() >= this.expiresAt.getTime();
};

/**
 * التحقق من أن الـ token نشط (غير ملغي وغير منتهي)
 * @returns {boolean}
 */
refreshTokenSchema.methods.isActive = function() {
  return !this.revoked && !this.isExpired();
};

const RefreshToken = mongoose.model('RefreshToken', refreshTokenSchema);

module.exports = RefreshToken;
