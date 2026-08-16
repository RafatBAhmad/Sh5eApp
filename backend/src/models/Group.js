const mongoose = require('mongoose');

const groupSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  teacher: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  schedule: [{
    day: {
      type: String,
      enum: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    },
    startTime: String,
    endTime: String
  }],
  maxStudents: {
    type: Number,
    default: 30
  },
  // تجاوز إعدادات الفصل لهذه الحلقة (null = استخدم قاعدة الدار)
  semesterOverride: {
    months: { type: Number, default: null },
    sessions: { type: Number, default: null }
  },
  // بداية ونهاية فصل هذه الحلقة — يضبطهما شيخها، وتتجاوز تواريخ الدار
  term: {
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null }
  },
  // صورة الحلقة (data URI مضغوطة أو رابط) — تظهر في قائمة الحلقات
  image: {
    type: String,
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

// Index for institute lookup
groupSchema.index({ institute: 1 });
groupSchema.index({ teacher: 1 });

const Group = mongoose.model('Group', groupSchema);

module.exports = Group;
