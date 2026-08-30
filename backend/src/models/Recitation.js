const mongoose = require('mongoose');

// ملاحظة على التسمية: `student` هو **من يُسمِّع** و`teacher` هو **من
// يستمع**، لا أكثر. صار الطالب يسمّع لزميله والشيخ يسمّع لشيخ، فالحقلان
// طرفان في جلسة لا دوران في الدار. أبقينا الاسمين كما هما كي لا تُهاجَر
// آلاف السجلات القائمة والفهارس المبنية عليها.
const recitationSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    default: null
  },
  teacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // شيخٌ بديل اختياري — يُشعَر بالموعد كالأصيل، فإن تعذّر على الأصيل
  // الحضور وجد الطالبُ من يُسمّع له بدل أن يضيع اللقاء
  substitute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  supervisor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // نوع الجلسة في مسار الحفظ:
  //   memorization      = تسميع بناء (آيات/صفحات أو جزء لأول مرة)
  //   block_review      = سرد كتلة خماسية في جلسة واحدة
  //   cumulative_review = سرد تراكمي من الجزء الأول
  kind: {
    type: String,
    enum: ['memorization', 'block_review', 'cumulative_review'],
    default: 'memorization'
  },
  // نطاق السرد (لجلسات block_review و cumulative_review)
  reviewRange: {
    from: { type: Number, min: 1, max: 30, default: null },
    to: { type: Number, min: 1, max: 30, default: null }
  },
  // الأجزاء (للتسميع بالجزء) — اختياري
  parts: [{
    partNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 30
    },
    partName: {
      type: String,
      required: true
    }
  }],
  // مدى الصفحات — يملؤه التسميع المُنشأ من جدول الخطة.
  //
  // سجلّ التسميع كان بالأجزاء والسور وحدها، وجدول الخطة يُقسَّم بالصفحات
  // («صفحة في اللقاء»). فبلا هذين الحقلين لا يُعرف ما سُمّع فعلاً من
  // الجدول، ولا يُستأنف الجدول من موضع الطالب.
  //
  // اختياريّان: التسميع المُدخَل يدوياً بالجزء أو بالسورة يبقى كما كان.
  pageFrom: { type: Number, default: null, min: 1, max: 604 },
  pageTo: { type: Number, default: null, min: 1, max: 604 },
  // اللقاء الذي نشأت عنه هذه الجلسة في جدول الخطة — به تُختم علامتُها
  // في الجدول تلقائياً، فلا يضعها الشيخ مرّتين
  planProgress: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PlanProgress',
    default: null
  },
  planItemIndex: { type: Number, default: null, min: 1 },
  // مقاطع محددة: سورة من آية إلى آية (تسميع أقل/أكثر من جزء) — اختياري
  passages: [{
    surah: { type: String, required: true, trim: true }, // اسم السورة
    fromAyah: { type: Number, min: 1 },
    toAyah: { type: Number, min: 1 }
  }],
  scheduledDate: {
    type: Date,
    required: true
  },
  scheduledTime: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['scheduled', 'completed', 'failed', 'cancelled', 'rescheduled'],
    default: 'scheduled'
  },
  result: {
    passed: {
      type: Boolean,
      default: null
    },
    grade: {
      type: String,
      enum: ['excellent', 'very_good', 'good', 'acceptable', 'fail', null],
      default: null
    },
    score: {
      type: Number,
      min: 0,
      max: 100,
      default: null
    },
    notes: {
      type: String,
      trim: true
    },
    mistakes: [{
      type: {
        type: String,
        enum: ['tajweed', 'memorization', 'pronunciation']
      },
      description: String
    }],
    // ما عدّه المستمع في الجلسة — منه تُحتسب العلامة بأوزان الدار
    errors: {
      open: { type: Number, min: 0, default: null },
      hesitation: { type: Number, min: 0, default: null },
      prompt: { type: Number, min: 0, default: null }
    },
    completedAt: Date
  },
  // Certificate tracking
  certificateRequested: {
    type: Boolean,
    default: false
  },
  certificateRequestedAt: {
    type: Date
  },
  // إخفاء من القوائم دون حذف السجل — الإحصائيات والتقارير تبقى كما هي
  archived: {
    type: Boolean,
    default: false
  },
  archivedAt: { type: Date, default: null },
  archivedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  certificateStatus: {
    type: String,
    enum: ['not_requested', 'requested', 'printing', 'printed', 'delivered'],
    default: 'not_requested'
  },
  notes: {
    type: String,
    trim: true
  }
}, {
  timestamps: true
});

// Indexes for better query performance
recitationSchema.index({ student: 1, status: 1 });
recitationSchema.index({ student: 1, kind: 1, status: 1 });
recitationSchema.index({ teacher: 1, scheduledDate: 1 });
recitationSchema.index({ institute: 1, status: 1 });
recitationSchema.index({ certificateStatus: 1 });
recitationSchema.index({ institute: 1, archived: 1, scheduledDate: -1 });
recitationSchema.index({ scheduledDate: 1 });

// Atomic conflict prevention: a teacher/student cannot have two active
// bookings at the same date+time. Enforced at the DB level so concurrent
// requests cannot both succeed (the check in the controller is a fast path).
const activeStatuses = { status: { $in: ['scheduled', 'rescheduled'] } };
recitationSchema.index(
  { teacher: 1, scheduledDate: 1, scheduledTime: 1 },
  { unique: true, partialFilterExpression: activeStatuses }
);
recitationSchema.index(
  { student: 1, scheduledDate: 1, scheduledTime: 1 },
  { unique: true, partialFilterExpression: activeStatuses }
);

const Recitation = mongoose.model('Recitation', recitationSchema);

module.exports = Recitation;
