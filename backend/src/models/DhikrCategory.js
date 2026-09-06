const mongoose = require('mongoose');

/**
 * بابٌ من أبواب الأذكار: أذكار الصباح، أذكار المساء، دعاء الاستخارة…
 *
 * **ولا انتساب لدارٍ هنا ولا لعضوية**: الذكر ليس درساً في حلقة، بل
 * مفتوحٌ لكل من فتح التطبيق ولو لم يدخل فيه أصلاً. ولذلك خلا هذا النموذج
 * من `institute` الذي يلزم كلَّ نموذجٍ سواه — وذاك مقصودٌ لا سهو، فمن
 * أضافه بعدُ أغلق الباب على الناس.
 */
const dhikrCategorySchema = new mongoose.Schema({
  /**
   * مفتاحٌ ثابت لا يتغيّر (`morning`, `evening`, `istikhara`…).
   *
   * به تُطابَق البذرةُ ما في القاعدة فتُحدَّث ولا تُكرَّر، وبه يعرف
   * التطبيق البابَ ولو تغيّر اسمُه العربي.
   */
  key: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    match: [/^[a-z0-9_-]{2,40}$/, 'مفتاح الباب حروفٌ لاتينية صغيرة وأرقام']
  },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  subtitle: { type: String, trim: true, default: '', maxlength: 200 },
  // اسم أيقونة تُعرَض في الشبكة — يُختار من جدولٍ في التطبيق
  icon: { type: String, trim: true, default: 'auto_awesome' },
  // ترتيب العرض: الصباحُ قبل المساء وإن تأخّر إنشاؤه
  order: { type: Number, default: 100 },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

// «الأبواب المفعَّلة بترتيبها» — الاستعلام الوحيد الذي تطلبه الشاشة
dhikrCategorySchema.index({ isActive: 1, order: 1 });
// المزامنة تسأل عمّا تغيّر بعد تاريخ، فيلزم فهرسٌ عليه
dhikrCategorySchema.index({ updatedAt: 1 });

module.exports = mongoose.model('DhikrCategory', dhikrCategorySchema);
