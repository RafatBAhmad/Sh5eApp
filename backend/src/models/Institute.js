const mongoose = require('mongoose');
const { DEFAULT_TZ } = require('../utils/zonedTime');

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
      // ومن `zonedTime` يُؤخَذ الافتراضُ لا من نصٍّ ههنا: هو الذي
      // يملك شأنَ المناطق، وإليه يرجع المناولُ عند تعذُّر القراءة
      default: DEFAULT_TZ
    },
    /**
     * **رسومُ الطلاب — شهريةٌ يضعها صاحبُ الدار.**
     *
     * وهي غيرُ `subscription.monthlyFee`: تلك رسمُ الدار للمنصّة،
     * وهذه رسمُ الطالب للدار.
     *
     * **و`enabled` ليست زينةً**: أكثرُ الدور مجّانيةٌ أو مُحتسِبة،
     * فلا يُقحَم عليها بابٌ ماليٌّ لم تطلبه — ومن أطفأه لا يراه
     * شيوخُه أصلاً.
     */
    studentFee: {
      enabled: { type: Boolean, default: false },
      // بعملة الدار — صفرٌ يعني «لا رسم»
      amount: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: 'شيكل', trim: true, maxlength: 12 },
      // يومُ الاستحقاق من الشهر — ومن تجاوزه ولم يُتِمَّ فهو متأخّر.
      // ويُقصَر على آخر الشهر فيما لا يبلغه (شباطُ والثلاثون)
      dueDay: { type: Number, default: 5, min: 1, max: 31 }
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
  // قاعدة احتساب العلامة من الأخطاء. الشيخ يعدّ ما وقع في التسميع —
  // فتحاً وتعتّةً وتنبيهاً — والتطبيق يحسب الباقي من مئة ويحكم بالنجاح.
  // الأوزان هنا لا في الشيفرة: لكل دارٍ ميزانها.
  gradingRules: {
    // ما دونها راسب
    passScore: { type: Number, default: 60, min: 0, max: 100 },
    // الفتح: توقّف فلقّنه الشيخ الكلمة التالية
    openPenalty: { type: Number, default: 5, min: 0, max: 100 },
    // التعتّة: تردّد وتلعثم ثم مضى
    hesitationPenalty: { type: Number, default: 3, min: 0, max: 100 },
    // التنبيه: نبّهه على لحنٍ يسير فصحّحه
    promptPenalty: { type: Number, default: 2, min: 0, max: 100 },
    // إن أُطفئ كتب الشيخ العلامة بيده كما كان
    enabled: { type: Boolean, default: true },
    // حدُّ التنبيه: من نزلت علامته في اللقاء عنه يُشعَر هو ووليّ أمره.
    // صفرٌ يُطفئ التنبيه — كما تُطفأ أوزان الأخطاء بصفرها.
    lowScoreAlert: { type: Number, default: 60, min: 0, max: 100 }
  },
  // بانر إعلان عام يظهر أعلى الصفحة الرئيسية لكل الأعضاء.
  //
  // يبقى مع `banners` أدناه ولا يُحذف: النسخ المثبَّتة على أجهزة الأعضاء
  // تقرؤه وحده، ولا تُحدَّث كلُّها في يوم. فيُكتب فيه أوّلُ إعلانٍ مُفعَّل،
  // فيرى القديمُ إعلاناً والجديدُ الإعلانات كلَّها.
  banner: {
    title: { type: String, trim: true, default: '' },
    body: { type: String, trim: true, default: '' },
    active: { type: Boolean, default: false },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedAt: { type: Date, default: null }
  },
  // حتى خمسة إعلانات تُعرض بطاقاتٍ متتالية تُمرَّر
  banners: {
    type: [{
      title: { type: String, trim: true, default: '', maxlength: 120 },
      body: { type: String, trim: true, default: '', maxlength: 600 },
      active: { type: Boolean, default: true }
    }],
    default: [],
    // الحدّ في النموذج لا في المتحكّم وحده: هو آخر ما يحرس القاعدة
    validate: {
      validator: (v) => !v || v.length <= 5,
      message: 'الإعلانات خمسةٌ على الأكثر'
    }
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
  /**
   * لحظةُ الردّ — ولا يكفي عنها `updatedAt`.
   *
   * فذاك آخرُ كتابةٍ على الوثيقة أيّاً كانت: تُمسّ الدارُ المردودة لأمرٍ
   * آخر فينزاح تاريخُ ردِّها في السجلّ عن يومه الحقيقي. وسجلُّ القرارات
   * يُقرأ لتُراجَع به المواعيد، فتاريخٌ يزيغ أسوأُ من لا تاريخ.
   */
  rejectedAt: { type: Date, default: null },

  /**
   * **من فُصل عن الدار بالردّ — يُحفَظ ليُعاد إن قُبلت.**
   *
   * فالردُّ يفصل أهلَ الدار كلَّهم كي لا يُحبَسوا في شاشة انتظارٍ لا
   * تنقضي. ثم قد يُراجَع الطلبُ فيُقبل — وحينها يُعاد وصلُ المُنشئ لأنّه
   * معلومٌ من `owner`، أمّا من انضمّ برمز الدعوة قبل البتّ فلا يُعرَف من
   * الوثيقة، فيبقى مفصولاً بلا خبر ولا سبيلَ له إلّا رمزُ دعوةٍ قد
   * انقضى.
   *
   * فالردُّ لا يُتلف الخبر: يُنحّيه. والقَبولُ يردّه.
   */
  detachedOnReject: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // ويُقيَّد الدورُ بما تقبله العضويّةُ نفسُها: لو كُتب هنا دورٌ لا
    // تعرفه لَسقط عند الردّ — أي عند إعادة العضويّة — لا عند كتابته،
    // فيُطلَب العطبُ في غير موضعه
    role: {
      type: String,
      enum: ['super_admin', 'admin', 'teacher', 'student', 'parent']
    },
    group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', default: null }
  }],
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
    // trial = تجربة 7 أيام، monthly/semiannual/yearly = باقات مدفوعة،
    // free = معفاة دائماً (بقرار المطوّر).
    // lifetime/paid مُبقاة للتوافق مع بيانات سابقة فقط.
    plan: {
      type: String,
      enum: ['trial', 'free', 'monthly', 'semiannual', 'yearly', 'lifetime', 'paid'],
      default: 'trial'
    },
    // الرسوم الشهرية المفروضة على الدار (0 = مجانية) — يُحتفظ بها للتوافق
    monthlyFee: {
      type: Number,
      default: 0,
      min: 0
    },
    // المبلغ المدفوع فعلياً عند تفعيل الباقة الحالية
    amountPaid: {
      type: Number,
      default: 0,
      min: 0
    },
    // سجلّ الفوترة لحظة التفعيل: عدد الأعضاء وسعر العضو الشهري المعتمدان
    membersAtActivation: {
      type: Number,
      default: 0,
      min: 0
    },
    pricePerMember: {
      type: Number,
      default: 0,
      min: 0
    },
    // active = تعمل، grace = انتهت وفي مهلة 72 ساعة، suspended = مجمّدة
    status: {
      type: String,
      enum: ['active', 'grace', 'suspended'],
      default: 'active'
    },
    // بداية الاشتراك الحالي (أو بداية التجربة)
    startedAt: {
      type: Date,
      default: null
    },
    expiresAt: {
      type: Date,
      default: null // null = بلا انتهاء (lifetime أو free)
    },
    // نهاية مهلة الـ 72 ساعة بعد الانتهاء
    graceUntil: {
      type: Date,
      default: null
    },
    // منع تكرار تنبيه «٣ أيام قبل الانتهاء» لنفس الاشتراك
    expiryNoticeSentAt: {
      type: Date,
      default: null
    },
    // سبب التجميد: manual = بقرار المطوّر، expired = لعدم التجديد،
    // pending_deletion = مجمّدة بداعي الحذف
    suspendReason: {
      type: String,
      enum: ['manual', 'expired', 'pending_deletion', null],
      default: null
    },
    notes: {
      type: String,
      trim: true
    }
  },

  // حذف مؤجَّل: تُجمَّد الدار فوراً ثم تُحذف نهائياً بعد 30 يوماً،
  // وتُستعاد إن أُلغي الطلب خلال المهلة.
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

// هل رمز الدعوة ما زال صالحاً؟
instituteSchema.methods.isInviteCodeValid = function() {
  return !!(this.inviteCodeExpiresAt && this.inviteCodeExpiresAt > new Date());
};

// هل اشتراك الدار ساري المفعول؟
// المجمّدة ممنوعة. المنتهية مسموحة ما دامت داخل مهلة الـ 72 ساعة (grace).
instituteSchema.methods.isSubscriptionActive = function() {
  const s = this.subscription || {};
  if (s.status === 'suspended') return false;
  if (s.expiresAt && s.expiresAt < new Date()) {
    // انتهى الاشتراك — يبقى مسموحاً حتى نهاية المهلة فقط
    return !!(s.graceUntil && s.graceUntil > new Date());
  }
  return true;
};

// الأيام المتبقية في الاشتراك (سالبة إن انتهى، null إن بلا انتهاء)
instituteSchema.methods.daysRemaining = function() {
  const exp = this.subscription?.expiresAt;
  if (!exp) return null;
  return Math.ceil((new Date(exp) - Date.now()) / (24 * 60 * 60 * 1000));
};

// ملخّص حالة الاشتراك للعرض في الواجهات
instituteSchema.methods.subscriptionSummary = function() {
  const s = this.subscription || {};
  return {
    plan: s.plan || 'trial',
    status: s.status || 'active',
    startedAt: s.startedAt || null,
    expiresAt: s.expiresAt || null,
    graceUntil: s.graceUntil || null,
    daysRemaining: this.daysRemaining(),
    suspendReason: s.suspendReason || null,
    amountPaid: s.amountPaid || 0,
    membersAtActivation: s.membersAtActivation || 0,
    pricePerMember: s.pricePerMember || 0,
    isActive: this.isSubscriptionActive(),
    pendingDeletion: !!this.deletion?.scheduledFor,
    deletionScheduledFor: this.deletion?.scheduledFor || null
  };
};

/**
 * **طلبٌ معلَّقٌ واحدٌ لكلّ صاحب — بحُكم القاعدة لا بفحصٍ في الشيفرة.**
 *
 * فالفحصُ قبل الإنشاء «انظر أله طلبٌ معلَّق ثم أنشئ» سباقٌ مكشوف:
 * طلبان متزامنان يجتازانه معاً قبل أن توجد الدارُ الأولى، فيصير له
 * معلَّقان — وهي الحالُ بعينها التي وُضعت القاعدةُ لمنعها. والفهرسُ
 * الفريد يحسمها حيث لا يُسبَق: في قاعدة البيانات.
 *
 * وهو جزئيٌّ على المعلَّقة وحدها، فلا يمنع أحداً أن يملك دُوراً مقبولةً
 * عدداً — وذاك مقصود.
 */
instituteSchema.index(
  { owner: 1 },
  {
    unique: true,
    partialFilterExpression: { approvalStatus: 'pending' },
    name: 'one_pending_request_per_owner'
  }
);

const Institute = mongoose.model('Institute', instituteSchema);

module.exports = Institute;
