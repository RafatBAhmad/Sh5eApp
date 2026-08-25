const mongoose = require('mongoose');

/**
 * مسابقة أو نشاط خارجي للدار: حفظ متن (الأربعين النووية، الجزرية…)
 * أو نشاط عام (رحلة، محاضرة) يُعلن ويُسجَّل فيه الأعضاء.
 */
const competitionSchema = new mongoose.Schema({
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  title: { type: String, required: true, trim: true },
  description: { type: String, trim: true, default: '' },
  // صورة المسابقة (Data URI) — كشعار الدار وصورة الحلقة
  image: { type: String, default: null },

  // مسابقة متن (بوحدات تُقاس) أو نشاط (حضور فقط)
  kind: {
    type: String,
    enum: ['matn', 'activity'],
    default: 'matn'
  },
  // مفتاح المتن من القائمة الجاهزة أو 'custom'
  matnKey: { type: String, trim: true, default: 'custom' },
  unit: { type: String, trim: true, default: 'وحدة' },   // حديث / بيت / صفحة
  totalUnits: { type: Number, min: 1, default: null },

  startDate: { type: Date, default: null },
  endDate: { type: Date, default: null },
  // مكان النشاط (للأنشطة)
  location: { type: String, trim: true, default: '' },

  // حلقات بعينها (فارغة = الدار كلها)
  groups: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Group' }],

  prizes: [{ type: String, trim: true }],
  isActive: { type: Boolean, default: true },

  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  }
}, { timestamps: true });

competitionSchema.index({ institute: 1, isActive: 1, endDate: -1 });

module.exports = mongoose.model('Competition', competitionSchema);
