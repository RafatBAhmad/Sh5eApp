const mongoose = require('mongoose');

/**
 * إعدادات مسارٍ واحد (حفظ أو مراجعة) يُولَّد منه جدول اللقاءات.
 *
 * مساران مستقلّان لأن الدار تسير فيهما معاً بمادّتين مختلفتين: يحفظ
 * الطالب في جزءٍ ويراجع في آخر، ولكلٍّ سرعته واختباراته.
 */
const trackSchema = new mongoose.Schema({
  enabled: { type: Boolean, default: false },
  // الإدخال بالصفحة أو بالجزء — والحساب كلّه بالصفحات
  unit: { type: String, enum: ['page', 'part'], default: 'page' },
  from: { type: Number, default: null, min: 1 },
  to: { type: Number, default: null, min: 1 },
  // الجديد في كل لقاء: صفحة أو صفحتان أو ثلاث — حسب حاجة الشيخ.
  // صحيحةٌ لا كسرية: كتلة الاختبار تُقاس بالصفحات (انظر planSchedule).
  pagesPerMeeting: { type: Number, default: 1, min: 1, max: 20 },
  // اختبارات كل جزء (٤ في عُرف الدار، ٠ = بلا اختبارات)
  testsPerPart: { type: Number, default: 4, min: 0, max: 10 },
  // عدد اللقاءات في الفصل — يُقصّ الجدول عنده إن طال
  meetings: { type: Number, default: null, min: 1 },
  // من أين يبدأ جدول كل طالب في الخطة العامة:
  //   plan    = من نقطة الخطة نفسها (فصلٌ يبدأ الجميع فيه معاً)
  //   student = من آخر ما أتمّه هو (فمن دخل متأخراً لا يُرمى في الوسط)
  startFrom: { type: String, enum: ['plan', 'student'], default: 'plan' }
}, { _id: false });

/**
 * خطة دراسية.
 *
 * نوعان:
 *  - عامة (scope='institute'): يعمّمها المدير/المشرف على الدار، وتُطبَّق على
 *    الطلاب حسب نوع فصلهم الدراسي (semesterKind).
 *  - حلقة (scope='group'): يضعها شيخ الحلقة لطلابها، وتتجاوز خطة الدار.
 *  - فردية (scope='student'): مخصّصة لطالب واحد، وتتجاوز ما قبلها.
 *
 * الأولوية عند التطبيق: فردية ← حلقة ← دار.
 *
 * الأهداف تُوصف بعدد صفحات/أجزاء أو بسور محدّدة خلال مدة الخطة.
 */
const studyPlanSchema = new mongoose.Schema({
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true,
    index: true
  },
  title: { type: String, required: true, trim: true },
  // دورية الخطة
  period: {
    type: String,
    enum: ['weekly', 'monthly', 'term'],
    required: true
  },
  // نطاق التطبيق: الدار كاملة (حسب نوع الفصل) أو طالب بعينه
  scope: {
    type: String,
    enum: ['institute', 'group', 'student'],
    default: 'institute'
  },
  // للخطط على مستوى حلقة بعينها (يضعها شيخها)
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    default: null,
    index: true
  },
  // للخطط العامة: نوع الفصل الذي تنطبق عليه.
  // below = أقل من حدّ الأجزاء، atOrAbove = الحدّ فأكثر، any = الجميع.
  semesterKind: {
    type: String,
    enum: ['below', 'atOrAbove', 'any'],
    default: 'any'
  },
  // للخطط الفردية فقط
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  // أهداف الخطة
  targets: {
    pages: { type: Number, default: null, min: 0 }, // عدد صفحات الحفظ
    parts: { type: Number, default: null, min: 0 }, // عدد الأجزاء
    surahs: [{ type: String, trim: true }], // سور محدّدة
    sessions: { type: Number, default: null, min: 0 } // لقاءات مطلوبة
  },
  // مسارا الجدول: منهما يُولَّد جدول لقاءات كل طالب.
  // تبقى `targets` أعلاه كما هي: الخطط القديمة مبنيّة عليها، وحسابُ
  // «طالب الشهر» يقرؤها — فلا تُهدَم لأجل الجديد.
  tracks: {
    memorize: { type: trackSchema, default: () => ({}) },
    review: { type: trackSchema, default: () => ({}) }
  },
  notes: { type: String, trim: true, default: '' },
  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  isActive: { type: Boolean, default: true },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

// الخطط الفردية النشِطة لطالب — أكثر استعلام متكرر
studyPlanSchema.index({ institute: 1, student: 1, isActive: 1 });
// الخطط العامة حسب نوع الفصل
studyPlanSchema.index({ institute: 1, scope: 1, semesterKind: 1, isActive: 1 });
// خطط الحلقة
studyPlanSchema.index({ institute: 1, group: 1, isActive: 1 });

module.exports = mongoose.model('StudyPlan', studyPlanSchema);
