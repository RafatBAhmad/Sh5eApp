const mongoose = require('mongoose');

// سجل سلوك الطالب — نقطة إيجابية أو ملاحظة، يسجّلها الشيخ/المشرف/المدير
const behaviorSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    default: null
  },
  // تصنيف السلوك — يحدد إشارة النقاط (موجب/سالب)
  category: {
    type: String,
    enum: ['excellent', 'good', 'warning', 'violation'],
    required: true
  },
  // نقاط السلوك (موجبة للإيجابي، سالبة للمخالفات) — تُجمَع للترتيب
  points: {
    type: Number,
    required: true,
    min: -50,
    max: 50
  },
  note: {
    type: String,
    trim: true
  },
  date: {
    type: Date,
    default: Date.now
  },
  recordedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true
});

behaviorSchema.index({ student: 1, date: -1 });
behaviorSchema.index({ institute: 1, date: -1 });

const Behavior = mongoose.model('Behavior', behaviorSchema);

module.exports = Behavior;
