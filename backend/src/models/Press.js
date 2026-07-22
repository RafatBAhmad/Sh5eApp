const mongoose = require('mongoose');

/// مطبعة — كيان مستقل يطبع شهادات الدور المرتبطة به.
/// المالك (owner) هو مدير/مشرف المطبعة، ويولّد رمز ربط تستخدمه الدور للارتباط.
const pressSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  logo: {
    type: String,
    default: null
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // رمز ربط تستخدمه الدور للارتباط بالمطبعة — صالح 24 ساعة من توليده
  linkCode: {
    type: String,
    required: true,
    unique: true
  },
  linkCodeExpiresAt: {
    type: Date,
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

pressSchema.index({ owner: 1 });

pressSchema.methods.isLinkCodeValid = function () {
  return !!(this.linkCodeExpiresAt && this.linkCodeExpiresAt > new Date());
};

const Press = mongoose.model('Press', pressSchema);

module.exports = Press;
