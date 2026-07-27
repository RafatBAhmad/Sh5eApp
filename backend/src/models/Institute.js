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
  // إعدادات الفصل الدراسي — قيم افتراضية قابلة للتعديل من مدير/مشرف الدار.
  // القاعدة الافتراضية: الحافظ لأقل من 15 جزءاً → 4 أشهر و24 لقاءً،
  // ومن حفظ 15 جزءاً فأكثر → شهران و12 لقاءً. (قابلة للتجاوز لكل حلقة/طالب)
  semesterRules: {
    thresholdJuz: { type: Number, default: 15, min: 1, max: 30 },
    belowMonths: { type: Number, default: 4, min: 1 },
    belowSessions: { type: Number, default: 24, min: 1 },
    atOrAboveMonths: { type: Number, default: 2, min: 1 },
    atOrAboveSessions: { type: Number, default: 12, min: 1 },
    // تواريخ الفصل الدراسي الحالي (اختيارية) — تُستخدم لحساب
    // اللقاءات المنقضية/المتبقية والمدة الفعلية للفصل
    termStartDate: { type: Date, default: null },
    termEndDate: { type: Date, default: null }
  },
  // بانر إعلان عام يظهر أعلى الصفحة الرئيسية لكل الأعضاء
  banner: {
    title: { type: String, trim: true, default: '' },
    body: { type: String, trim: true, default: '' },
    active: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedAt: { type: Date, default: null }
  },
  // قوانين وقواعد الدار (مرتبة) — يديرها صاحب الدار من لوحة التحكم
  rules: [{
    text: { type: String, trim: true, required: true },
    order: { type: Number, default: 0 }
  }],
  isActive: {
    type: Boolean,
    default: true
  },
  // موافقة إدارة التطبيق على إنشاء الدار:
  // pending = بانتظار الموافقة، approved = مقبولة، rejected = مرفوضة.
  // (الدور القديمة بلا قيمة تُعامَل كمقبولة تلقائياً)
  approvalStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected'],
    default: 'pending'
  },
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  rejectionReason: {
    type: String,
    trim: true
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
    // الرسوم الشهرية المفروضة على الدار (0 = مجانية)
    monthlyFee: {
      type: Number,
      default: 0,
      min: 0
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
