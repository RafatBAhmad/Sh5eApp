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
