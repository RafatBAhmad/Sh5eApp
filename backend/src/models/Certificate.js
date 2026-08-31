const mongoose = require('mongoose');

const certificateSchema = new mongoose.Schema({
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
  recitation: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Recitation',
    required: true
  },
  certificateNumber: {
    type: String,
    required: true,
    unique: true
  },
  // نوع المكافأة: شهادة تسميع جزء، أو درع إتقان على سرد كل خمسة أجزاء
  kind: {
    type: String,
    enum: ['recitation', 'shield'],
    default: 'recitation'
  },
  // عدد الأجزاء التي استُحقّ بها الدرع (5، 10، … 30) — للدرع وحده
  awardParts: {
    type: Number,
    default: null
  },
  // مدى السرد الذي استُحقّ به الدرع. العدد وحده لا يُعرِّف المطبعة أيَّ
  // أجزاء تنقش: النازل يبدأ من ٣٠، فخمسته «٢٦–٣٠» لا «١–٥»
  awardRange: {
    from: { type: Number, min: 1, max: 30, default: null },
    to: { type: Number, min: 1, max: 30, default: null }
  },
  partsCompleted: [{
    partNumber: Number,
    partName: String
  }],
  issueDate: {
    type: Date,
    default: Date.now
  },
  status: {
    type: String,
    enum: ['requested', 'in_printing', 'printed', 'delivered'],
    default: 'requested'
  },
  printedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  printedAt: {
    type: Date
  },
  deliveredAt: {
    type: Date
  },
  filePath: {
    type: String
  },
  notes: {
    type: String,
    trim: true
  }
}, {
  timestamps: true
});

/// وصفٌ عربي للمكرمة — تعرضه المطبعة على طلب الطباعة لتعرف ما تطبع
certificateSchema.virtual('title').get(function () {
  if (this.kind === 'shield') {
    const { from, to } = this.awardRange || {};
    return from && to
      ? `درع إتقان ${this.awardParts || 0} أجزاء — من الجزء ${from} إلى الجزء ${to}`
      : `درع إتقان ${this.awardParts || 0} أجزاء`;
  }
  // رقم الجزء لا عدده: «شهادة إتمام ١ جزء» لا تقول للمطبعة أيَّ جزءٍ
  // تنقش. والأجزاء المتّصلة تُختصر مدىً، والمتفرّقة تُعدّ بأرقامها.
  const numbers = [...new Set(
    (this.partsCompleted || [])
      .map((p) => Number(p?.partNumber))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 30)
  )].sort((a, b) => a - b);

  if (numbers.length === 0) return 'شهادة تسميع';
  if (numbers.length === 1) return `شهادة إتمام الجزء ${numbers[0]}`;

  const contiguous = numbers[numbers.length - 1] - numbers[0] + 1
    === numbers.length;
  return contiguous
    ? `شهادة إتمام الأجزاء من ${numbers[0]} إلى ${numbers[numbers.length - 1]}`
    : `شهادة إتمام الأجزاء ${numbers.join('، ')}`;
});

// Indexes
certificateSchema.index({ student: 1 });
certificateSchema.index({ institute: 1, status: 1 });
// درعٌ واحد لكل **مدىً** لكل طالب في كل دار — يمنع تكرار الطلب على
// المطبعة. والمفتاح المدى لا العدد: الدروع كلُّها خمسة أجزاء منذ صار
// لكل كتلةٍ درعُها، فالعدد لا يميّز ٦–١٠ من ١–٥ ولو جُعل مفتاحاً لمنع
// الثانيةَ درعَها. والدار في المفتاح لأن العضو قد ينتسب لدارين، فيسرد
// في كلٍّ منهما ويستحق درعها.
//
// و`$type: 'number'` يُخرج دروع التراث التي صدرت بلا مدى: قيمتها null،
// ولو دخلت الفهرس لتصادمت nullاتها ولتعذّر بناؤه على قاعدةٍ قائمة.
// وهي تُكمَل بـ`repairShieldRanges` عند الإقلاع فتدخله بمداها.
certificateSchema.index(
  { student: 1, institute: 1, kind: 1, 'awardRange.from': 1, 'awardRange.to': 1 },
  {
    unique: true,
    partialFilterExpression: {
      kind: 'shield',
      'awardRange.from': { $type: 'number' }
    }
  }
);

const Certificate = mongoose.model('Certificate', certificateSchema);

module.exports = Certificate;
