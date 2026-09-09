const mongoose = require('mongoose');
const { halfId } = require('../utils/planDistribution');

/**
 * جدول طالبٍ واحد في مسارٍ واحد من خطّة.
 *
 * الجدول يُولَّد مرةً عند إسناد الخطة، ثم **يُملك بعدها للشيخ**: يعدّل
 * كمية أي لقاء، ويسجّل الغياب، ويضع العلامة، ويعيد توليد ما لم يُنفَّذ
 * بسرعةٍ جديدة. فالمولِّد يقترح والشيخ يقرّر — لا العكس.
 *
 * ولماذا نُثبّت الجدول في وثيقةٍ بدل حسابه عند كل طلب؟ لأن ما جرى قد
 * جرى: من عُدّلت كميته أو سُجّل غيابه لا يجوز أن يتبدّل تحت يده لأن
 * إعدادات الخطة تغيّرت بعده.
 *
 * والتراكم عند الغياب لا يحتاج شيئاً: اللقاءات متراكمة أصلاً داخل
 * الكتلة (اللقاء الثالث يشمل ١-٣)، فمن غاب عن الثاني وجد صفحاته في
 * الثالث. الذي يضيع هو الوقت لا المادّة — ولذلك تُحسب «السرعة اللازمة»
 * لإتمام الفصل في موعده، ويرفع الشيخ الكمية إن لزم.
 */
const itemSchema = new mongoose.Schema({
  index: { type: Number, required: true },
  type: { type: String, enum: ['new', 'test'], required: true },
  fromPage: { type: Number, required: true, min: 1, max: 604 },
  toPage: { type: Number, required: true, min: 1, max: 604 },
  // صفحات الجديد في هذا اللقاء (للقاءات الجديد فقط) — بها يُعرف موضع
  // الحفظ، إذ مدى التسميع يشمل ما تراكم قبله
  newFromPage: { type: Number, default: null, min: 1, max: 604 },
  newToPage: { type: Number, default: null, min: 1, max: 604 },
  pages: { type: Number, required: true, min: 0 },

  /**
   * المقرَّرُ بالآيات — حين تكون الآيةُ وحدةَ القسمة لا الصفحة.
   *
   * ولمَ؟ لأنّ الصفحة ليست أصغرَ ما يُقسَم: من له خمسون لقاءً وأربعون
   * صفحةً يبقى عندهُ عشرةُ لقاءاتٍ بلا مقرَّر إن قُسّمت بالصفحات، ويبقى
   * كلُّ لقاءٍ ذا مقرَّرٍ إن قُسّمت بالآيات.
   *
   * والرقمُ متّصلٌ من أوّل الفاتحة إلى آخر الناس (١…٦٢٣٦)، لا
   * «سورة:آية» — فالمدى بين سورتين يُوصف بطرفين لا بأربعة. والاسمُ
   * يُشتقّ عند العرض (`ayahs.js`).
   *
   * و`pages` معه يبقى صادقاً: كسرُ الصفحة لا عددُ الآيات — به تُقاس
   * السرعةُ وما بقي من الفصل، فلا يُخلَط مكيالان.
   */
  fromAyah: { type: Number, default: null, min: 1, max: 6236 },
  toAyah: { type: Number, default: null, min: 1, max: 6236 },
  newFromAyah: { type: Number, default: null, min: 1, max: 6236 },
  newToAyah: { type: Number, default: null, min: 1, max: 6236 },

  /**
   * **وموضعُ النصف من الصفحة** — صفرٌ لأعلاها وواحدٌ لأسفلها.
   *
   * وبين الصفحة والآية درجةٌ ثالثة: نصفُ الصفحة، وهو أقلُّ ما يُطلَب من
   * مبتدئ. والآيةُ مكيالٌ لا يقوله الشيخُ في الدرس، والصفحةُ تُخلي
   * اللقاءات إذا فاضت — وأمّا النصفُ فيراه الطالبُ في مصحفه: سبعةُ
   * أسطرٍ ثمّ ستّة (`pageLines.js`).
   *
   * ولا يُكتبان إلا لمن قُسّم بالأنصاف. **وبدونهما في هذا النموذج كان
   * الوسمُ يُمحى عند الحفظ**: يُبنى الجدولُ بأنصافه ثم تُسقطها Mongoose
   * لأنّها ليست في الشكل، فيُقرأ نصفا الصفحة الواحدة لقاءين متطابقين
   * — «الصفحة ٣٤٢» مرّتين — ويظنّهما الشيخُ تكراراً.
   *
   * و`pages` يبقى هو المكيال: نصفٌ يُكتب ٠٫٥، فلا يُخلَط مكيالان.
   */
  fromHalf: { type: Number, default: null, min: 0, max: 1 },
  toHalf: { type: Number, default: null, min: 0, max: 1 },
  newFromHalf: { type: Number, default: null, min: 0, max: 1 },
  newToHalf: { type: Number, default: null, min: 0, max: 1 },

  /**
   * نصيبُ اللقاء بوحدة التسلسل — صفحاتٍ كان أم آيات.
   *
   * وبه تُحسب المواضع في إعادة التوزيع. وكان `pages` يقوم بالأمرين
   * معاً، فلمّا صارت الآيةُ وحدةً لم يعد يصلح: كسرُ الصفحة لا يُعدّ به
   * موضع. والقديمُ بلا هذا الحقل يُقرأ `pages` كما كان.
   */
  units: { type: Number, default: null, min: 0 },
  part: { type: Number, default: null, min: 1, max: 30 },
  testNumber: { type: Number, default: null, min: 1 },

  status: {
    type: String,
    enum: ['pending', 'done', 'absent'],
    default: 'pending'
  },
  score: { type: Number, default: null, min: 0, max: 100 },
  doneAt: { type: Date, default: null },
  // يومُ الجلسة التي وقع فيها هذا اللقاء.
  //
  // به يُربط اللقاء بسجلّ الحضور، وبه يكون تسجيلُ الحضور **مُعاداً بلا
  // أثر**: الشيخ يصحّح حضور يومٍ مضى فيُصيب اللقاء نفسه، لا يدفع الجدول
  // خطوةً أخرى في كل مرة يحفظ فيها.
  sessionDate: { type: Date, default: null },
  // التسميع الذي سُجّل من هذا اللقاء — به يُربط الجدول بسجلّ التسميع
  recitation: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Recitation',
    default: null
  },
  // عُدّل مداه بيد الشيخ: إعادة التوليد لا تدهسه
  edited: { type: Boolean, default: false },
  note: { type: String, trim: true, default: '', maxlength: 300 }
}, { _id: false });

const planProgressSchema = new mongoose.Schema({
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true,
    index: true
  },
  plan: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'StudyPlan',
    required: true,
    index: true
  },
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  track: {
    type: String,
    enum: ['memorize', 'review'],
    required: true
  },
  // الحلقة التي أُسند فيها — بها يُعرف شيخُه المخوَّل بالتعديل
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    default: null,
    index: true
  },
  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  // نسخةٌ من إعدادات التوليد وقت الإسناد — بها يُعاد التوليد، وبها
  // يُعرف ما كان عليه الجدول لو تغيّرت الخطة بعده
  config: { type: mongoose.Schema.Types.Mixed, default: {} },
  items: { type: [itemSchema], default: [] },
  isActive: { type: Boolean, default: true },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

// جدول الطالب في مسارٍ من خطّة واحدٌ لا يتكرّر
planProgressSchema.index(
  { plan: 1, student: 1, track: 1 },
  { unique: true }
);
// «جداول هذا الطالب النشِطة» — أكثر ما يُطلب: شاشة التسميع تفتحه بها
planProgressSchema.index({ institute: 1, student: 1, isActive: 1 });

/** أول لقاءٍ لم يُنفَّذ — هو ما يُعرَض على الشيخ اليوم */
planProgressSchema.methods.nextItem = function nextItem() {
  return this.items.find((i) => i.status === 'pending') || null;
};

/**
 * **جديدُ اللقاء بالصفحات** — والمكيالُ قد يكون أدقَّ من الصفحة.
 *
 * وكان يُحسَب بطرح الطرفين `إلى − من + ١`، وهو صادقٌ في القسمة
 * بالصفحات وحدَها. فلقاءُ نصفٍ طرفاه صفحةٌ واحدة، فيُحسَب **صفحةً
 * كاملة** — ضِعفَ ما فيه؛ وستةُ أنصافٍ على ثلاث صفحاتٍ تُقرأ ستَّ صفحات.
 * وكذلك القسمةُ بالآيات: ستُّ آياتٍ في صفحةٍ تُحسَب صفحةً تامّة.
 *
 * وليس هذا رقماً يُقرأ ويُنسى: عليه تُبنى «السرعةُ اللازمة»، وبها يُوسَم
 * الطالبُ متأخّراً في شاشة الجدول (`requiredPerMeeting > pagesPerMeeting`)
 * — فمن هو على قدر خطته تماماً كان يُوسَم متأخّراً، ويُقال له إنّ عليه
 * صفحةً وإنّما عليه نصفُها.
 *
 * فيُؤخَذ بمكيال اللقاء نفسِه: بالأنصاف يُعَدّ نصفاً نصفاً، وبالآيات
 * يُؤخَذ كسرُ الصفحة المحفوظ في `pages` (وهو ما تساويه آياتُه)، وبالصفحات
 * يبقى الطرحُ كما كان.
 *
 * و`pages` لا يُؤخَذ في القسمة بالصفحات: في الجدول المدَويّ هو **مجموعٌ
 * متراكم** (يُسمّع اللقاءُ ما قبله معه) لا نصيبُ اللقاء وحدَه.
 */
const newPagesOf = (item) => {
  /**
   * **ولا مقرَّرَ فلا صفحات.**
   *
   * اللقاءُ الفارغ — يقع حين تفيض اللقاءاتُ عن المادّة — **يُوسَم بموضعه**
   * كي لا يلتبس بما بعده، فطرفاه صفحةٌ واحدةٌ ونصفٌ واحد. وهو بعينه
   * ترميزُ لقاءٍ له نصفُ صفحةٍ حقيقيّ، فلا يفترقان بالطرفين — إنّما
   * يفترقان بأنّ الفارغ لا شيءَ فيه (`emptyAt`: صفرُ صفحاتٍ وصفرُ وحدات).
   *
   * فكان يُحسَب للفارغ نصفُ صفحةٍ بالأنصاف، و**صفحةٌ كاملةٌ بالصفحات** —
   * وهذه أقدمُ من الأنصاف كلِّها: ثلاثُ صفحاتٍ على ستّة لقاءاتٍ تُقرأ
   * ستَّ صفحات، فيُقال للطالب إنّ عليه ضِعفَ ما عليه وهو مُتِمٌّ خطتَه.
   *
   * والقياسُ واحدٌ لِما لا مقرَّرَ له في المكاييل الثلاثة — وهو نفسُ ما
   * يقيس به `planLabel#rangeOf` قبل أن يمتنع عن وصفه.
   */
  if (!(Number(item.pages) > 0) && !(Number(item.units) > 0)) return 0;

  const from = item.newFromPage || item.fromPage;
  const to = item.newToPage || item.toPage;
  const fromHalf = item.newFromHalf ?? item.fromHalf;
  const toHalf = item.newToHalf ?? item.toHalf;
  // ومعرّفُ النصف يُؤخَذ من موضعه (`halfId`) لا يُعاد حسابُه هنا: صيغةٌ
  // واحدةٌ في موضعين تفترقان يوماً ولا يُدرى أيُّهما الصواب
  if (fromHalf != null && toHalf != null) {
    return Math.max(0, (halfId(to, toHalf) - halfId(from, fromHalf) + 1) / 2);
  }
  // وبالآيات: كسرُ الصفحة محفوظٌ في `pages`، ولقاءُ الكمية نصيبُه وحدَه.
  // ويُقرأ الوسمُ من `new*` قبل الأصل كما في الفرعين قبله — وهما اليومَ
  // سواءٌ (`stampAyahs` يكتبهما معاً)، وإنّما تُسوَّى الفروعُ الثلاثة كي
  // لا يُقرأ الفرعُ الثالثُ يوماً على غير ما يُقرأ أخواه
  if ((item.newFromAyah ?? item.fromAyah) != null
      && (item.newToAyah ?? item.toAyah) != null) {
    return Math.max(0, Number(item.pages) || 0);
  }
  return Math.max(0, to - from + 1);
};

/**
 * حال الطالب من فصله: كم بقي عليه وكم بقي له من لقاءات، وبكم صفحةً
 * في اللقاء يُتمّه في موعده.
 *
 * الغياب لا يُنقص المادّة بل الوقت، فهذا هو الرقم الذي يحتاجه الشيخ
 * ليقرّر رفع الكمية — وهو ما طلبته الدار صراحةً.
 */
planProgressSchema.methods.pace = function pace() {
  const remaining = this.items.filter((i) => i.status === 'pending');
  const doneNew = this.items.filter(
    (i) => i.type === 'new' && i.status === 'done'
  );
  const lastDone = doneNew.length
    ? Math.max(...doneNew.map((i) => i.newToPage || i.toPage))
    : null;

  const newRemaining = remaining.filter((i) => i.type === 'new');
  const pagesLeft = Math.round(
    newRemaining.reduce((sum, i) => sum + newPagesOf(i), 0) * 100
  ) / 100;

  return {
    total: this.items.length,
    done: this.items.filter((i) => i.status === 'done').length,
    absent: this.items.filter((i) => i.status === 'absent').length,
    remaining: remaining.length,
    pagesLeft,
    lastMemorizedPage: lastDone,
    // السرعة اللازمة: ما بقي من صفحاتٍ على ما بقي من لقاءات
    requiredPerMeeting: newRemaining.length
      ? Math.ceil((pagesLeft / newRemaining.length) * 100) / 100
      : 0
  };
};

module.exports = mongoose.model('PlanProgress', planProgressSchema);
