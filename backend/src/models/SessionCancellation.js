const mongoose = require('mongoose');

// إلغاء لقاء حلقة في تاريخ محدد — يسجّله الشيخ/المشرف/المدير،
// ويُرسَل إشعار لطلاب الحلقة المعنية حصراً.
//
// ويحمل السجل حالتين: إلغاءٌ تامّ (postponedTo فارغ)، وتأجيلٌ إلى ساعةٍ
// من اليوم نفسه. فالشيخ الذي يتأخّر ساعةً لم يكن أمامه إلا أن يُلغي
// اللقاء كلَّه، فيُحرَم الطلاب لقاءً كان يمكن أن يقع.
const sessionCancellationSchema = new mongoose.Schema({
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    required: true
  },
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  // تاريخ اللقاء الملغى (منتصف الليل UTC لليوم)
  date: {
    type: Date,
    required: true
  },
  // ساعة اللقاء المؤجَّل ("HH:MM") — فارغٌ يعني إلغاءً تامّاً
  postponedTo: {
    type: String,
    default: null,
    validate: {
      validator: (v) => v === null || /^([01]?\d|2[0-3]):[0-5]\d$/.test(v),
      message: 'وقت غير صحيح'
    }
  },

  /**
   * يومُ اللقاء المؤجَّل إن نُقل إلى يومٍ آخر — فارغٌ يعني اليومَ نفسَه.
   *
   * وكان التأجيلُ محبوساً في يومه: الشيخُ الذي يسافر يوماً لم يكن أمامه
   * إلا أن يُلغي اللقاء، فيضيع على الطلاب لقاءٌ كان يمكن أن يقع بعد
   * يومين. والأعذارُ التي تُنقل اللقاءَ يوماً أكثرُ من التي تؤخّره ساعة.
   *
   * فصارت الحالاتُ ثلاثاً:
   *
   *   لا يومَ ولا ساعة  — إلغاءٌ تامّ
   *   ساعةٌ بلا يوم     — تأجيلٌ في اليوم نفسه (وعليه ما مضى من سجلّات)
   *   يومٌ وساعة        — نُقل إلى يومٍ آخر
   *
   * ولا يُكتب يومٌ بلا ساعة: السجلُّ يصف نفسَه، ومن قرأه بعد شهرٍ لا
   * يرجع إلى جدول الحلقة ليعرف متى وقع. فإن لم يذكر الشيخُ ساعةً
   * أُخذت ساعةُ اللقاء الأصلي وكُتبت هنا صريحة.
   */
  postponedDate: {
    type: Date,
    default: null
  },
  note: {
    type: String,
    trim: true,
    default: ''
  },
  cancelledBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true
});

sessionCancellationSchema.index({ group: 1, date: 1 }, { unique: true });
sessionCancellationSchema.index({ institute: 1, date: -1 });
// «ما نُقل إلى هذا اليوم» — تسأله دورةُ التذكير وعدّادُ المواعيد عن كل
// يوم، ويومُ الوصول غيرُ يوم السجلّ فلا يُغني عنه الفهرسُ الأول
sessionCancellationSchema.index({ group: 1, postponedDate: 1 });

module.exports = mongoose.model('SessionCancellation', sessionCancellationSchema);
