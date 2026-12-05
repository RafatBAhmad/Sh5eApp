const mongoose = require('mongoose');

/**
 * **دفعةُ رسومٍ واحدة — من دفع، وكم، وعن أيِّ شهر، ومن قبضها.**
 *
 * «الطالبُ يدفع للشيخ، فيفتح التطبيقَ عند اسمه ويكبس زرَّ دفع الرسوم.»
 *
 * **والشهرُ يُكتب صريحاً** (`year`/`month`) لا يُشتقّ من تاريخ القبض:
 * فمن تأخّر شهرين ثمّ دفعهما في يومٍ واحدٍ له دفعتان بشهرَيهما، ولو
 * اشتُقَّ من اليوم لَحُسبتا كلتاهما عن الشهر الجاري **فبقي الشهرُ
 * الماضي متأخّراً أبداً**.
 *
 * **ودفعاتُ الشهر الواحد تُجمَع ولا تُستبدَل**: من دفع نصفَ رسمه ثمّ
 * أتمّه له صفّان، والمحصَّلُ مجموعُهما. ولذلك لا فهرسَ فريدٌ على
 * (طالب، شهر) — فالفريدُ يمنع إتمامَ الناقص.
 *
 * **ومن قبضها مكتوبٌ** (`recordedBy`): مالٌ يُقبَض باليد، فلا يُترَك
 * بلا ذي يدٍ يُسأل عنه.
 */
const feePaymentSchema = new mongoose.Schema(
  {
    institute: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Institute',
      required: true,
      index: true
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    // الشهرُ المدفوعُ عنه — لا شهرُ القبض
    year: { type: Number, required: true, min: 2000, max: 2100 },
    month: { type: Number, required: true, min: 1, max: 12 },
    // **والمبلغُ يُكتب مع الدفعة ولا يُقرأ من الإعداد وقتَ العرض**:
    // الدارُ ترفع رسمَها فلا ينقلب ما قُبض في الشهور الماضية
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: '', trim: true, maxlength: 12 },
    paidAt: { type: Date, default: Date.now },
    recordedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    note: { type: String, default: '', trim: true, maxlength: 200 }
  },
  { timestamps: true }
);

// «ما قُبض من هذا الطالب في هذا الشهر» — أكثرُ ما يُطلَب
feePaymentSchema.index({ institute: 1, student: 1, year: 1, month: 1 });
// «كشفُ الدار لشهرٍ بعينه» — تُقرأ به شاشةُ الإحصاء كلُّها
feePaymentSchema.index({ institute: 1, year: 1, month: 1 });

module.exports = mongoose.model('FeePayment', feePaymentSchema);
