const mongoose = require('mongoose');

/// طلب طباعة — ترسله الدار إلى مطبعتها المرتبطة لطباعة شهادة.
/// المطبعة تتابع حالته (بانتظار → قيد الطباعة → مكتمل / ملغى).
const printOrderSchema = new mongoose.Schema({
  press: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Press',
    required: true
  },
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  certificate: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Certificate',
    required: true
  },
  // من أرسل الطلب (مدير/مشرف الدار)
  requestedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  status: {
    type: String,
    enum: ['pending', 'printing', 'completed', 'cancelled'],
    default: 'pending'
  },
  notes: {
    type: String,
    trim: true
  }
}, {
  timestamps: true
});

/**
 * كشفُ المطبعة يُقرأ مرتَّباً مُصفَّحاً — والفهرسُ يتبع القراءة.
 *
 * وهو `press` ثم `createdAt` نازلاً ثمّ `_id` نازلاً: بترتيب الفرز نفسِه
 * الذي يُصفَّح به الكشف. ولولا `_id` في آخره لَبقي فرزُ المتساوياتِ في
 * الذاكرة — ومطبعةٌ خدمت الدورَ حولاً تُجاوز طلباتُها ما تسعه، فيسقط
 * الاستعلامُ كلُّه بحدّ الفرز لا بنقصٍ في البيانات.
 */
printOrderSchema.index({ press: 1, createdAt: -1, _id: -1 });
// والتصفيةُ بالحالة تسبق الترتيب في مفتاحها — و`{press, status}` وحدَه
// يبقى مُغطّىً ببادئة هذا الفهرس، فلا يُحتاج إليه منفرداً
printOrderSchema.index({ press: 1, status: 1, createdAt: -1, _id: -1 });
printOrderSchema.index({ institute: 1 });

/**
 * **وكشفُ شهادات الدار يسأل عن الطلبات بالشهادة.**
 *
 * `find({ certificate: { $in } })` لصفحة الشهادات كلِّها — ليُعرَف أيُّها
 * أُرسل إلى المطبعة وأيُّها لم يُرسَل. وما من فهرسٍ يبدأ بالشهادة، فكان
 * يمسح المجموعةَ كلَّها. و`createdAt` و`_id` بعده يخدمان الترتيبَ الذي
 * يُنتقى به **آخرُ** طلبٍ لكلِّ شهادة.
 */
printOrderSchema.index({ certificate: 1, createdAt: -1, _id: -1 });

const PrintOrder = mongoose.model('PrintOrder', printOrderSchema);

module.exports = PrintOrder;
