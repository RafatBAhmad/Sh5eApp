const mongoose = require('mongoose');

/**
 * ذكرٌ واحد داخل بابه: نصُّه، وكم يُقال، ومرجعُه، وفضلُه.
 *
 * ولا انتساب لدارٍ هنا كذلك — انظر `DhikrCategory`.
 */
const dhikrItemSchema = new mongoose.Schema({
  // مفتاحٌ ثابت تُطابَق به البذرة فتُحدَّث ولا تُكرَّر
  key: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    match: [/^[a-z0-9_-]{2,60}$/, 'مفتاح الذكر حروفٌ لاتينية صغيرة وأرقام']
  },
  // البابُ بمفتاحه لا بمعرّفه: البذرة تُكتب بيدٍ، والمفاتيح تُقرأ
  // ولا `index: true` هنا: الفهرس المركّب أدناه يبدأ بـ`category` فيخدم
  // الاستعلامَ عنها وحدها، وفهرسٌ ثانٍ يُصان مع كل كتابةٍ بلا فائدة
  category: {
    type: String,
    required: true,
    trim: true,
    lowercase: true
  },
  // عنوانٌ قصير يُعرَض فوق النصّ («آية الكرسي»)، وقد يخلو
  title: { type: String, trim: true, default: '', maxlength: 160 },
  // نصُّ الذكر كاملاً مشكولاً
  text: { type: String, required: true, trim: true, maxlength: 4000 },
  // كم مرّةً يُقال — عليه تدور المسبحة في الشاشة
  repeat: { type: Number, default: 1, min: 1, max: 1000 },
  // مرجعُه: «رواه البخاري»، «البقرة: ٢٥٥» — ليتحقّق منه أهلُ العلم
  source: { type: String, trim: true, default: '', maxlength: 200 },
  // فضلُه إن ورد فيه شيء
  virtue: { type: String, trim: true, default: '', maxlength: 600 },
  // تلاوةٌ مسجّلة إن وُجدت (رابط مطلق) — والذكر يعمل بدونها.
  // وحدُّه في النموذج كإخوته: المتحكّمُ يحدّه أيضاً، لكنّ بذرةً أو
  // ترحيلاً أو متحكّماً آخر لا يمرّ به — والحدُّ في النموذج يمرّ به كلُّ
  // كاتب
  audioUrl: { type: String, trim: true, default: '', maxlength: 500 },
  order: { type: Number, default: 100 },
  isActive: { type: Boolean, default: true },

  /**
   * **أُخفي هذا الذكرُ تبعاً لبابه لا بذاته.**
   *
   * وإخفاءُ الباب يُخفي أذكارَه معه (وإلّا بقيت نشِطةً في الأجهزة).
   * فإذا رُدَّ البابُ وجب أن يعود معه ما أُخفي به — وإلّا كان الوعدُ
   * في شاشة التأكيد («يُخفى البابُ وأذكارُه… ويُمكن ردُّه») نصفَ وعد.
   *
   * ولا يُردّ ما أخفاه المحرِّرُ **بذاته** قبل ذلك: أراد إخفاءه فيبقى
   * مخفيّاً. فيُفرَّق بين الإخفاءين بهذا الوسم، ويُمحى متى أُخفي الذكرُ
   * أو رُدَّ بذاته — فلا يبقى وسمُ تبعيّةٍ على ما صار أمرُه إلى صاحبه.
   */
  hiddenWithCategory: { type: Boolean, default: false }
}, { timestamps: true });

// «أذكار هذا الباب بترتيبها» — استعلام الشاشة
dhikrItemSchema.index({ category: 1, isActive: 1, order: 1 });
dhikrItemSchema.index({ updatedAt: 1 });

module.exports = mongoose.model('DhikrItem', dhikrItemSchema);
