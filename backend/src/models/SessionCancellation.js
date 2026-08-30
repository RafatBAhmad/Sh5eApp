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
  // ساعة اللقاء المؤجَّل من اليوم نفسه ("HH:MM") — فارغٌ يعني إلغاءً تامّاً
  postponedTo: {
    type: String,
    default: null,
    validate: {
      validator: (v) => v === null || /^([01]?\d|2[0-3]):[0-5]\d$/.test(v),
      message: 'وقت غير صحيح'
    }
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

module.exports = mongoose.model('SessionCancellation', sessionCancellationSchema);
