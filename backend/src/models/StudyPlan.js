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
  /**
   * الجديد في كل لقاء: نصفُ صفحة، أو صفحة، أو صفحةٌ ونصف — حسب حاجة
   * الشيخ. وكانت صحيحةً لا كسرية، فأقلُّ ما يُطلَب من طالبٍ صفحةٌ
   * كاملة ولا يجد الشيخُ ما يُعطيه المبتدئ.
   *
   * ولا يُقبَل دون النصف: ثلثُ صفحةٍ لا يراه الطالبُ في مصحفه ولا
   * يُقال في الدرس. والحارسُ في `validate` لا في `min` وحده.
   */
  pagesPerMeeting: {
    type: Number,
    default: 1,
    min: 0.5,
    max: 20,
    validate: {
      validator: (v) => v == null || Number.isInteger(v * 2),
      message: 'الكمية بالصفحة أو نصفها لا بأقلّ منه'
    }
  },
  // اختبارات كل جزء (٤ في عُرف الدار، ٠ = بلا اختبارات)
  testsPerPart: { type: Number, default: 4, min: 0, max: 10 },
  // عدد اللقاءات في الفصل — يُقصّ الجدول عنده إن طال
  meetings: { type: Number, default: null, min: 1 },

  /**
   * كيف يُبنى الجدول:
   *
   *   range    — المدى يقود: من صفحةٍ إلى صفحة بكذا في اللقاء، والجدول
   *              يطول أو يقصر بحسب ذلك. وهذا الأصل، وعليه الخطط القائمة.
   *   quantity — عددُ اللقاءات يقود: الفصل يبدأ في يومٍ وينتهي في يوم،
   *              فاللقاءات معدودةٌ مُلزِمة، والكميةُ تُقسَم عليها. وهذه
   *              هي الخطة الفصلية التي تشتقّها الحلقةُ من خطة الدار.
   *
   * والفرق ليس في الحساب بل في من يتكيّف: هناك الجدول، وهنا الكمية.
   */
  mode: { type: String, enum: ['range', 'quantity'], default: 'range' },
  /**
   * كمية الفصل في النمط الكمّي: كذا صفحةً أو كذا جزءاً يُحفظ أو يُراجع.
   *
   * و`memorized` للمراجعة وحدها: **كلُّ محفوظه** تُقسَم على لقاءات
   * الفصل بلا أن يُكتب عدد. فمن حفظ عشرة أجزاء يُراجعها كلَّها، ومن
   * صار له اثنا عشر راجع اثني عشر — والعددُ يتبعه ولا يُطارَد بالتعديل
   * في كل فصل. ويبقى العددُ الصريح لمن أراد أن يقصره على ثلاثة.
   */
  amountUnit: {
    type: String,
    enum: ['page', 'part', 'memorized'],
    default: 'part'
  },
  amount: { type: Number, default: null, min: 0 },

  /**
   * مكيالُ القسمة حين تفيض اللقاءات عن المادّة.
   *
   *   page — الصفحةُ أصغرُ ما يُقسَم، فما فاض من اللقاءات بلا مقرَّر.
   *   half — تُقسَم الصفحةُ نصفين بأسطرها هي: أعلاها ثمّ أسفلُها.
   *   ayah — تُقسَم الصفحاتُ آياتٍ فلا يبقى لقاءٌ فارغ.
   *
   * وخمسون لقاءً لأربعين صفحةً: بالأول عشرةُ لقاءاتٍ بلا مقرَّر،
   * وبالثاني نصفُ صفحةٍ في أكثرها، وبالثالث عشرُ آياتٍ في كل لقاء.
   * ويختار الشيخُ ما يوافق حلقتَه.
   *
   * والنصفُ وسطٌ بين طرفين: الصفحةُ تُخلي اللقاءات، والآيةُ مكيالٌ لا
   * يقوله الشيخُ في الدرس ولا يراه الطالبُ في مصحفه بحدٍّ ظاهر. وأمّا
   * النصفُ فيراه — سبعةُ أسطرٍ ثمّ ستّة — وهو أقلُّ ما يُطلَب من مبتدئ.
   */
  splitBy: { type: String, enum: ['page', 'half', 'ayah'], default: 'page' },
  // من أين يبدأ جدول كل طالب في الخطة العامة:
  //   plan    = من نقطة الخطة نفسها (فصلٌ يبدأ الجميع فيه معاً)
  //   student = من آخر ما أتمّه هو (فمن دخل متأخراً لا يُرمى في الوسط)
  startFrom: { type: String, enum: ['plan', 'student'], default: 'plan' },

  /**
   * اتجاه الحفظ: صاعداً من الجزء الأول أم نازلاً من الثلاثين.
   *
   * وكثيرٌ من دور التحفيظ تبدأ بالثلاثين ثم تنزل. والترتيبُ حينئذٍ ليس
   * عكسَ الصاعد: **صاعدٌ داخل الجزء، نازلٌ بين الأجزاء** — من كان في
   * الجزء ٢٨ يتلو ٥٤٢ ثم ٥٤٣ حتى ٥٦١، ثم يقفز إلى ٥٢٢ لا إلى ٥٦٢.
   *
   * و`auto` هو الأصل: يُستنبَط من محفوظ الطالب نفسِه (`sardPlan`)، فمن
   * حفظ ٣٠ و٢٩ اتجاهُه بيّن ولا يُسأل عنه. ويبقى الصريحُ لمن خالف
   * حلقتَه، أو لمن لا محفوظَ له بعدُ فلا يُستنبَط منه شيء.
   */
  direction: {
    type: String,
    enum: ['auto', 'asc', 'desc'],
    default: 'auto'
  },

  /**
   * أتدور المراجعةُ على المحفوظ أم تقف عند آخره؟ (للمراجعة وحدها)
   *
   * وهي تدور بطبعها في دور التحفيظ: يُراجَع المحفوظُ دورةً بعد دورة،
   * فمن أتمّ وعاءه في اللقاء الأربعين استأنفه في الحادي والأربعين. وبلا
   * دورانٍ يبقى آخرَ الفصل بلا مراجعةٍ وهو أحوجُ ما يكون إليها.
   *
   * وتُوقَف لمن أراد أن يُلزم الطالبَ صفحاتٍ بعينها قصّر فيها: يُضبَط
   * المدى بيده فلا يُدار عليه ما لم يقصده.
   */
  cycle: { type: Boolean, default: true }
}, { _id: false });

/**
 * خطة دراسية.
 *
 * نوعان:
 *  - عامة (scope='institute'): يعمّمها المدير/المشرف على الدار، وتُطبَّق على
 *    الطلاب حسب نوع فصلهم الدراسي (semesterKind).
 *  - حلقة (scope='group'): يضعها شيخ الحلقة لطلابها، وتتجاوز خطة الدار.
 *  - فردية (scope='student'): مخصّصة لطالب واحد **في حلقةٍ بعينها**،
 *    وتتجاوز ما قبلها فيها. فمن كان في حلقتين ووُضعت له فرديةٌ في
 *    إحداهما طُبّقت فيها وحدها، وبقيت الأخرى على خطّتها.
 *
 * والأولوية عند التطبيق ليست ثلاثاً بل خمساً، لأنّ المنسوب إلى حلقةٍ
 * أخرى ليس كالمنسوب إلى هذه — وهي مرتَّبةٌ في موضعٍ واحدٍ يقرؤه كلُّ
 * من يسأل: `services/planPriority`. **ولا تُعاد هاهنا** فتفترق النسختان.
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
  /**
   * الخطة التي اشتُقّت منها هذه: خطةُ الحلقة تُشير إلى خطة الدار
   * الفصلية، والفردية تُشير إلى خطة حلقتها.
   *
   * الاشتقاق نسبٌ لا نسخ: تُستورَد التواريخُ وعددُ اللقاءات مرةً عند
   * الإنشاء لتُعدَّل بعدها بحرية («كل شيء قابل للتعديل»)، ويبقى النسبُ
   * مكتوباً ليُعرف عند حساب المؤشرات ماذا يقيس أيَّ هدف.
   */
  parent: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudyPlan',
    default: null,
    index: true
  },
  /**
   * الإطار الزمني والأهداف الكلية.
   *
   * على مستوى الدار: تاريخا الفصل، وعددُ لقاءاته، وأهدافٌ كليّة تُقاس
   * بالأجزاء («حفظ ٢٠٠ جزء، مراجعة ٣٥٠») مع هدفٍ نصّي لا يُقاس بعدد
   * («تخريج دفعة جديدة من الحفظة») — فلا كلَّ هدفٍ رقم.
   *
   * وعلى مستوى الحلقة: العدد الكلي يضعه شيخُها فيُشتقّ منه نصيبُ
   * الأسبوع، ومنه يختار أيامه وأوقاته.
   */
  term: {
    totalMeetings: { type: Number, default: null, min: 1, max: 500 },
    meetingsPerWeek: { type: Number, default: null, min: 1, max: 7 },
    goalNote: { type: String, trim: true, default: '', maxlength: 500 },
    memorizeParts: { type: Number, default: null, min: 0 },
    reviewParts: { type: Number, default: null, min: 0 }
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
