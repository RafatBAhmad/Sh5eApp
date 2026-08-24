const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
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
  date: {
    type: Date,
    required: true
  },
  status: {
    type: String,
    enum: ['present', 'absent', 'late', 'excused'],
    required: true
  },
  notes: {
    type: String,
    trim: true
  },
  // تقييم الشيخ للطالب في هذه الجلسة (نجمة إلى خمس) — يراه أعضاء الحلقة
  rating: {
    type: Number,
    min: 1,
    max: 5,
    default: null
  },
  // ما أنجزه الطالب في هذه الجلسة: الحفظ الجديد ومراجعة القديم، ولكلٍّ
  // مقداره (نص حر: «صفحة»، «من الآية 5 إلى 20»، «جزء عمّ») وعلامته من 10
  session: {
    // العلامة من 100 — كانت من 10 وطلبت الدور مقياساً أدقّ، والسجلات
    // القديمة تبقى صحيحة (علامةٌ من 10 تقع ضمن 100 ولا تُكسر شيئاً)
    memorization: {
      amount: { type: String, trim: true, default: '' },
      grade: { type: Number, min: 0, max: 100, default: null },
      // ما عدّه الشيخ في التسميع — منه تُحتسب العلامة بأوزان الدار
      errors: {
        open: { type: Number, min: 0, default: null },
        hesitation: { type: Number, min: 0, default: null },
        prompt: { type: Number, min: 0, default: null }
      }
    },
    review: {
      amount: { type: String, trim: true, default: '' },
      grade: { type: Number, min: 0, max: 100, default: null },
      errors: {
        open: { type: Number, min: 0, default: null },
        hesitation: { type: Number, min: 0, default: null },
        prompt: { type: Number, min: 0, default: null }
      }
    }
  },
  // واجب الحلقة القادمة الذي حدده الشيخ لهذا الطالب
  nextAssignment: {
    memorization: { type: String, trim: true, default: '' },
    review: { type: String, trim: true, default: '' }
  },
  markedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, {
  timestamps: true
});

// Compound index to prevent duplicate attendance records
attendanceSchema.index({ student: 1, group: 1, date: 1 }, { unique: true });
attendanceSchema.index({ group: 1, date: 1 });
attendanceSchema.index({ student: 1, date: -1 });
attendanceSchema.index({ institute: 1, date: 1 });

const Attendance = mongoose.model('Attendance', attendanceSchema);

module.exports = Attendance;
