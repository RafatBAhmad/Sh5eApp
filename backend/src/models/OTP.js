const mongoose = require('mongoose');
const crypto = require('crypto');

// مدة صلاحية رمز التحقق بالدقائق — أُطيلت لأن رسائل SMS قد تتأخر بالوصول
const OTP_EXPIRY_MINUTES = parseInt(process.env.OTP_EXPIRY_MINUTES) || 15;

const otpSchema = new mongoose.Schema({
  phoneNumber: {
    type: String,
    required: true
  },
  // OTP is stored as a salted SHA-256 hash — never in plain text
  otpHash: {
    type: String,
    required: true
  },
  salt: {
    type: String,
    required: true
  },
  expiresAt: {
    type: Date,
    required: true,
    default: () => new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000)
  },
  verified: {
    type: Boolean,
    default: false
  },
  attempts: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

// Index for phone number and expiration
otpSchema.index({ phoneNumber: 1 });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // Auto-delete expired OTPs

const hashOTP = (otp, salt) => {
  return crypto.createHash('sha256').update(`${salt}:${otp}`).digest('hex');
};

// Create an OTP record from a plain code
otpSchema.statics.createForPhone = async function(phoneNumber, plainOtp) {
  const salt = crypto.randomBytes(16).toString('hex');
  return this.create({
    phoneNumber,
    salt,
    otpHash: hashOTP(plainOtp, salt),
    expiresAt: new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000)
  });
};

// Constant-time comparison of a candidate code against the stored hash
otpSchema.methods.verifyCode = function(candidateOtp) {
  const candidateHash = hashOTP(String(candidateOtp), this.salt);
  const a = Buffer.from(candidateHash, 'hex');
  const b = Buffer.from(this.otpHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const OTP = mongoose.model('OTP', otpSchema);

module.exports = OTP;
