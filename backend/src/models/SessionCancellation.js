const mongoose = require('mongoose');

// إلغاء لقاء حلقة في تاريخ محدد — يسجّله الشيخ/المشرف/المدير،
// ويُرسَل إشعار لطلاب الحلقة المعنية حصراً.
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
