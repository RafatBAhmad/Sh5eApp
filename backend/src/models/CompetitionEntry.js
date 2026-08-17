const mongoose = require('mongoose');

/** اشتراك عضو في مسابقة/نشاط وتقدّمه فيه */
const competitionEntrySchema = new mongoose.Schema({
  competition: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Competition',
    required: true
  },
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
  // للأنشطة: هل سيحضر؟
  attending: { type: Boolean, default: true },

  // جلسات تسميع المتن: من وحدة إلى وحدة مع علامتها
  sessions: [{
    from: { type: Number, min: 1 },
    to: { type: Number, min: 1 },
    grade: { type: Number, min: 0, max: 10, default: null },
    date: { type: Date, default: Date.now },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
  }],

  // أقصى وحدة بلغها (التقدّم) ومتوسط علاماته
  progress: { type: Number, default: 0, min: 0 },
  completedAt: { type: Date, default: null }
}, { timestamps: true });

competitionEntrySchema.index({ competition: 1, student: 1 }, { unique: true });
competitionEntrySchema.index({ student: 1 });

module.exports = mongoose.model('CompetitionEntry', competitionEntrySchema);
