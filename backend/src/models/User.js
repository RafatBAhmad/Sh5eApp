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
    // الحلقة الأساسية (تُستخدم للتسميع والسلوك ولقطة الدار النشطة)
    group: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group',
      default: null
    },
    // كل حلقات العضو في هذه الدار — العضو قد ينتسب لأكثر من حلقة،
    // والشيخ نفسه قد يكون طالباً في حلقة غيره. أول عنصر هو الأساسية.
    // (السجلات القديمة قد تحمل group وحدها، فالقراءة تجمع الاثنين)
    /**
     * **رسمُ هذا الطالب في هذه الدار — إن خالف رسمَها العامّ.**
     *
     * ولا بدّ منه: في كلّ دارٍ يتيمٌ أو ابنُ شيخٍ أو إخوةٌ ثلاثةٌ لأبٍ
     * واحد. فلو كان الرسمُ واحداً لا يُخَصّ لَاضطُرّ صاحبُ الدار أن
     * يُسجّل عنهم دفعاتٍ لم تُقبَض، فيكذب الدفترُ ليصدُق الحساب.
     *
     * `null` يعني «رسمَ الدار»، و`0` يعني **معفى** — وهما غيران:
     * المعفى لا يُعَدّ متأخّراً ولا يدخل في «كم باقٍ».
     */
    feeAmount: { type: Number, default: null, min: 0 },
    groups: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Group'
    }],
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
    },
    // المسرود قبل الانضمام: قد يكون سرد في حلقته عشرة أجزاء قبل التطبيق،
    // فلو بدأنا به من الصفر لأُلزم بسردها ثانيةً. تُحتسب محطاته منجزةً.
    priorSard: {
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
  // من حظرهم هذا العضو: لا تصله رسائلهم ولا إشعاراتهم ولا يبدأ معهم
  // محادثة. الحظر من طرفٍ واحد — لا يعلم المحظور أنه محظور.
  blockedUsers: {
    type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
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
  /**
   * اشتراك «شيخي AI» ورصيدُه — **للشخص لا للدار**.
   *
   * وذاك مقصود: الأذكار مفتوحةٌ للناس كافّة، والذكاء مدفوعٌ على من
   * أراده — ولو لم يكن في دارٍ أصلاً. ولو عُلّق على اشتراك الدار لَحُرم
   * منه من لا دار له، ولَدفعت الدارُ عن أعضاءٍ لا يستعملونه.
   *
   * وبابان للإذن: اشتراكٌ ساري المدّة، أو رصيدُ ثوانٍ يُنقَص بالاستعمال.
   * فمن اشترك لم يُنقَص رصيدُه، ومن لم يشترك أنفق ممّا عنده.
   */
  ai: {
    subscription: {
      // active = مشترك، none = لا اشتراك (والرصيد وحده يُغني)
      status: {
        type: String,
        enum: ['none', 'active'],
        default: 'none'
      },
      expiresAt: { type: Date, default: null }
    },
    /**
     * الرصيد بالثواني لا بالدقائق: المحادثة تُحاسَب بما استُهلك فعلاً،
     * والتقريبُ إلى دقيقةٍ يظلم من تكلّم عشرين ثانية.
     */
    creditSeconds: { type: Number, default: 0, min: 0 },
    // ما أُنفق منذ البداية — للعرض وللمحاسبة، ولا يُنقَص أبداً
    usedSeconds: { type: Number, default: 0, min: 0 },
    // آخر جلسة — يراها صاحبُها في شاشة الاشتراك
    lastUsedAt: { type: Date, default: null },
    /**
     * هدفُ اليوم: كم آيةً يريد أن يتلوَ كلَّ يوم.
     *
     * وهو على الحساب لا على اشتراك: المواظبةُ والهدفُ لا يكلّفان
     * تشغيلاً، فهما لكل عضوٍ ولو لم يدفع. والخمسُ عددٌ يُبلَغ في
     * دقائق — والهدفُ الذي لا يُبلَغ يُترَك بعد يومين.
     */
    dailyGoal: { type: Number, default: 5, min: 1, max: 300 },
    /**
     * إقرارُ العضو أنه لا يستطيع الدفع — **شرطٌ في رخصة نموذج التجويد.**
     *
     * رخصةُ «معلّم القرآن» (QML 1.0 §2.3(b)) تُلزم من أخذ أجراً أن
     * يفتح سبيلاً مجّانياً داخل التطبيق لمن لا يستطيع، **بإقرارٍ ذاتيٍّ
     * بلا تحقّقٍ ولا مراجعةِ دعمٍ ولا سؤالٍ عن حاله**. فيُحفَظ إقرارُه
     * ويُفتَح له التجويد، ولا يُطلَب منه بعده شيء.
     *
     * **ولا يفتح سواه**: التسميعُ الحيُّ يُستهلَك بالثانية من مال صاحب
     * التطبيق، والرخصةُ لا تُلزم بمجّانيته — وإنما بمجّانية ما تقدّمه
     * هي.
     */
    cannotAfford: { type: Boolean, default: false }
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
userSchema.index({ 'memberships.groups': 1 });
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

/**
 * حالُ المستخدم من «شيخي AI»: أيؤذَن له؟ وبأيّ سبب؟
 *
 * وموضعٌ واحد للحكم يخدم الحارسَ وشاشةَ الاشتراك معاً: لو حسبت كلٌّ
 * منهما بنفسها لَجاء يومٌ تقول فيه الشاشة «رصيدُك يكفي» ويردّه الحارس.
 *
 * @returns {{allowed:boolean, reason:string, subscribed:boolean,
 *            creditSeconds:number, usedSeconds:number, expiresAt:Date|null}}
 */
userSchema.methods.aiAccess = function aiAccess(now = new Date()) {
  const ai = this.ai || {};
  const expiresAt = ai.subscription?.expiresAt || null;
  // اشتراكٌ انقضت مدّتُه ليس اشتراكاً وإن بقيت حالتُه `active`: المدّة
  // تنقضي بمرور الوقت لا بكتابةِ أحد
  const subscribed = ai.subscription?.status === 'active'
    && (!expiresAt || expiresAt > now);
  const creditSeconds = Math.max(0, Number(ai.creditSeconds) || 0);

  let reason = 'ok';
  if (!subscribed && creditSeconds <= 0) {
    // ويُفرَّق بين من لم يشترك قطّ ومن انقضى اشتراكه: لكلٍّ كلامُه في
    // شاشة الاشتراك
    reason = expiresAt && expiresAt <= now ? 'expired' : 'no_access';
  }

  return {
    allowed: reason === 'ok',
    reason,
    subscribed,
    creditSeconds,
    usedSeconds: Math.max(0, Number(ai.usedSeconds) || 0),
    expiresAt
  };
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

// كل حلقات العضو في دار: الأساسية + الإضافية بلا تكرار (نصوص)
userSchema.methods.groupIdsFor = function(instituteId) {
  const m = this.membershipFor(instituteId);
  if (!m) return [];
  const out = [];
  if (m.group) out.push(m.group.toString());
  (m.groups || []).forEach((g) => {
    const id = g?.toString();
    if (id && !out.includes(id)) out.push(id);
  });
  return out;
};

// هل العضو منتسب لهذه الحلقة في هذه الدار؟
userSchema.methods.isInGroup = function(instituteId, groupId) {
  if (!groupId) return false;
  return this.groupIdsFor(instituteId).includes(groupId.toString());
};

// شرط mongoose: "منتسب للحلقة G" — يقرأ الحقلين معاً حتى لا تحتاج
// السجلات القديمة (group وحدها) إلى ترحيل.
// instituteId اختياري (يُترك فارغاً عند البحث بالحلقة وحدها).
userSchema.statics.inGroupQuery = function(instituteId, groupId, roles = null) {
  const elem = { $or: [{ group: groupId }, { groups: groupId }] };
  if (instituteId) elem.institute = instituteId;
  if (roles) elem.role = Array.isArray(roles) ? { $in: roles } : roles;
  return { memberships: { $elemMatch: elem }, isActive: true };
};

// مراحل تجميع تُخرج حقل g لكل حلقة ينتسب لها العضو (بعد $unwind للعضويات)
userSchema.statics.groupUnwindStages = function() {
  return [
    {
      $addFields: {
        _allGroups: {
          $setUnion: [
            { $ifNull: ['$memberships.groups', []] },
            {
              $cond: [
                { $ne: ['$memberships.group', null] },
                ['$memberships.group'],
                []
              ]
            }
          ]
        }
      }
    },
    { $unwind: '$_allGroups' }
  ];
};

const User = mongoose.model('User', userSchema);

module.exports = User;
