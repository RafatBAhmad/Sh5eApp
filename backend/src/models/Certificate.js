const mongoose = require('mongoose');

const certificateSchema = new mongoose.Schema({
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
  recitation: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Recitation',
    required: true
  },
  certificateNumber: {
    type: String,
    required: true,
    unique: true
  },
  partsCompleted: [{
    partNumber: Number,
    partName: String
  }],
  issueDate: {
    type: Date,
    default: Date.now
  },
  status: {
    type: String,
    enum: ['requested', 'in_printing', 'printed', 'delivered'],
    default: 'requested'
  },
  printedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  printedAt: {
    type: Date
  },
  deliveredAt: {
    type: Date
  },
  filePath: {
    type: String
  },
  notes: {
    type: String,
    trim: true
  }
}, {
  timestamps: true
});

// Indexes
certificateSchema.index({ student: 1 });
certificateSchema.index({ institute: 1, status: 1 });
certificateSchema.index({ certificateNumber: 1 });

const Certificate = mongoose.model('Certificate', certificateSchema);

module.exports = Certificate;
