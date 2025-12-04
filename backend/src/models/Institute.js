const mongoose = require('mongoose');

const instituteSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  logo: {
    type: String,
    default: null
  },
  inviteCode: {
    type: String,
    required: true,
    unique: true
  },
  owner: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  settings: {
    allowStudentRegistration: {
      type: Boolean,
      default: true
    },
    requireParentApproval: {
      type: Boolean,
      default: false
    },
    timezone: {
      type: String,
      default: 'Asia/Riyadh'
    }
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

// Index for invite code lookup
instituteSchema.index({ inviteCode: 1 });

const Institute = mongoose.model('Institute', instituteSchema);

module.exports = Institute;
