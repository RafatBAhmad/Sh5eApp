const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  // رقم الهاتف للمالك فقط — الملفات الفرعية تحت حساب واحد لا تملك رقماً
  // (الفهرس المتفرّق sparse يسمح بغياب الرقم لعدة ملفات)
  phoneNumber: {
    type: String,
    trim: true,
    default: undefined
  },
  name: {
    type: String,
    required: true,
    trim: true
  },
  // مالك الحساب: null = هذا حساب رئيسي (له رقم وكلمة سر)؛
  // غير null = ملف فرعي يدخل عبر جلسة المالك (بلا رقم/كلمة سر خاصة)
  accountOwner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  password: {
    type: String,
    select: false // Don't include password by default in queries
  },
  role: {
    type: String,
    enum: ['super_admin', 'admin', 'teacher', 'student', 'parent'],
    default: 'student'
  },
  // الدار النشطة حالياً (لقطة من العضوية النشطة) — المستخدم قد يكون
  // عضواً في عدة دور عبر memberships ويبدّل بينها
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    default: null
  },
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    default: null
  },
  // كل عضويات المستخدم — دار واحدة أو أكثر، لكل عضوية دورها وحلقتها
  memberships: [{
    institute: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Institute',
      required: true
    },
    role: {
      type: String,
      enum: ['super_admin', 'admin', 'teacher', 'student', 'parent'],
      default: 'student'
    },
    group: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      default: null
    },
    // المستحقات المالية وتجميد العضوية (على مستوى هذه الدار)
    dues: {
      amount: { type: Number, default: 0, min: 0 },
      frozen: { type: Boolean, default: false },
      note: { type: String, trim: true, default: '' },
      updatedAt: { type: Date, default: null }
    },
    // تجاوز إعدادات الفصل لهذا الطالب (null = استخدم قاعدة الحلقة/الدار)
    semesterOverride: {
      months: { type: Number, default: null },
      sessions: { type: Number, default: null }
    },
    // المحفوظ قبل الانضمام للتطبيق: الدار قائمة على أرض الواقع قبل
    // استخدام التطبيق، فللطالب رصيد حفظ سابق لا تسميعات مسجَّلة له.
    // يُحتسب ضمن نسبة الحفظ ويُميَّز في التقرير عن المسمَّع داخل التطبيق.
    priorMemorization: {
      parts: [{ type: Number, min: 1, max: 30 }],
      note: { type: String, trim: true, default: '' },
      recordedAt: { type: Date, default: null },
      recordedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null
      }
    }
  }],
  parentId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  avatar: {
    type: String,
    default: null
  },
  // رقم واتساب (بصيغة دولية بلا +، مثل 970599...) لعرض زر مراسلة
  whatsapp: {
    type: String,
    trim: true,
    default: null
  },
  // FCM device tokens for push notifications (a user may have several devices)
  fcmTokens: {
    type: [String],
    default: []
  },
  isActive: {
    type: Boolean,
    default: true
  },
  isPhoneVerified: {
    type: Boolean,
    default: false
  },
  lastLogin: {
    type: Date
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  // حذف مؤجَّل من لوحة المطوّر: الحساب يُجمَّد فوراً ويُحذف نهائياً في
  // scheduledFor (مهلة قابلة للإلغاء). null = لا طلب حذف.
  deletion: {
    requestedAt: { type: Date, default: null },
    scheduledFor: { type: Date, default: null },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    }
  }
}, {
  timestamps: true
});

// Index for better query performance
userSchema.index({ institute: 1, role: 1 });
userSchema.index({ 'memberships.institute': 1, 'memberships.role': 1 });
userSchema.index({ 'memberships.group': 1 });
userSchema.index({ group: 1 });
userSchema.index({ parentId: 1 });
userSchema.index({ accountOwner: 1 });
userSchema.index({ 'deletion.scheduledFor': 1 });
// رقم الهاتف فريد لكنه متفرّق (الملفات الفرعية بلا رقم)
userSchema.index({ phoneNumber: 1 }, { unique: true, sparse: true });

// Hash password before saving (only if password is modified)
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) {
    return next();
  }

  if (this.password) {
    try {
      const salt = await bcrypt.genSalt(10);
      this.password = await bcrypt.hash(this.password, salt);
    } catch (error) {
      return next(error);
    }
  }

  next();
});

// Method to compare password for login
userSchema.methods.comparePassword = async function(candidatePassword) {
  if (!this.password) {
    return false;
  }
  return await bcrypt.compare(candidatePassword, this.password);
};

// معرّف مالك الحساب (نفسه إن كان حساباً رئيسياً) — تُوجَّه إشعاراته لجهاز المالك
userSchema.methods.ownerId = function() {
  return this.accountOwner || this._id;
};

// العضوية في دار معينة (أو undefined إن لم يكن عضواً)
userSchema.methods.membershipFor = function(instituteId) {
  if (!instituteId) return undefined;
  const id = instituteId.toString();
  return this.memberships.find((m) => m.institute.toString() === id);
};

// تفعيل عضوية كدار نشطة (أو null لإفراغ الدار النشطة)
userSchema.methods.setActiveMembership = function(membership) {
  this.institute = membership ? membership.institute : null;
  this.role = membership ? membership.role : 'student';
  this.group = membership ? membership.group : null;
};

// شرط mongoose جاهز: "عضو في الدار X بدور Y" (يشمل غير النشطين فيها حالياً)
userSchema.statics.memberQuery = function(instituteId, roles = null) {
  const elem = { institute: instituteId };
  if (roles) elem.role = Array.isArray(roles) ? { $in: roles } : roles;
  return { memberships: { $elemMatch: elem }, isActive: true };
};

const User = mongoose.model('User', userSchema);

module.exports = User;
