const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  phoneNumber: {
    type: String,
    required: true,
    unique: true,
    trim: true
  },
  name: {
    type: String,
    required: true,
    trim: true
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
