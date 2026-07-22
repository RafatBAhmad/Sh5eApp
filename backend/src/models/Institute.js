const mongoose = require('mongoose');

const instituteSchema = new mongoose.Schema({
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
  inviteCode: {
    type: String,
    required: true,
    unique: true
  },
  // رمز الدعوة صالح 24 ساعة من لحظة توليده — بعدها يجب توليد رمز جديد
  inviteCodeExpiresAt: {
    type: Date,
    default: null // null = منتهي (الدور القديمة تحتاج توليد رمز جديد)
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  settings: {
    allowStudentRegistration: {
      type: Boolean,
      default: true
    },
    requireParentApproval: {
      type: Boolean,
      default: false
    },
    timezone: {
      type: String,
      default: 'Asia/Riyadh'
    }
  },
  isActive: {
    type: Boolean,
    default: true
  },
  // المطبعة المرتبطة بهذه الدار (لطباعة الشهادات) — null إن لم ترتبط بمطبعة.
  // أي طرف (الدار أو المطبعة) يستطيع فك الارتباط وقتما شاء.
  press: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Press',
    default: null
  },
  pressLinkedAt: {
    type: Date,
    default: null
  },
  // اشتراك الدار — يديره مطوّر التطبيق من لوحة التحكم.
  // ملاحظة: مستقل عن isActive أعلاه عمداً — isActive حذف/أرشفة للدار نفسها،
  // بينما subscription.status إيقاف تجاري مؤقت قابل للتجديد.
  subscription: {
    plan: {
      type: String,
      enum: ['trial', 'free', 'paid'],
      default: 'trial'
    },
    status: {
      type: String,
      enum: ['active', 'suspended'],
      default: 'active'
    },
    expiresAt: {
      type: Date,
      default: null // null = بلا انتهاء
    },
    notes: {
      type: String,
      trim: true
    }
  }
}, {
  timestamps: true
});

// هل رمز الدعوة ما زال صالحاً؟
instituteSchema.methods.isInviteCodeValid = function() {
  return !!(this.inviteCodeExpiresAt && this.inviteCodeExpiresAt > new Date());
};

// هل اشتراك الدار ساري المفعول؟
instituteSchema.methods.isSubscriptionActive = function() {
  if (this.subscription?.status === 'suspended') return false;
  if (this.subscription?.expiresAt && this.subscription.expiresAt < new Date()) return false;
  return true;
};

const Institute = mongoose.model('Institute', instituteSchema);

module.exports = Institute;
