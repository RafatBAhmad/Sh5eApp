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

printOrderSchema.index({ press: 1, status: 1 });
printOrderSchema.index({ institute: 1 });

const PrintOrder = mongoose.model('PrintOrder', printOrderSchema);

module.exports = PrintOrder;
