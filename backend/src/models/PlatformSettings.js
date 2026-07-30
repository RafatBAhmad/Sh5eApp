const mongoose = require('mongoose');

/**
 * إعدادات المنصة — وثيقة مفردة (singleton) يديرها مطوّر التطبيق.
 * تضم أسعار الباقات ومدد التجربة والمهل ورقم واتساب التواصل للدفع.
 */
const platformSettingsSchema = new mongoose.Schema({
  // مفتاح ثابت يضمن وجود وثيقة واحدة فقط
  key: {
    type: String,
    default: 'main',
    unique: true,
    immutable: true
  },
  pricing: {
    monthly: {
      price: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: 'ILS', trim: true },
      label: { type: String, default: 'شهرية', trim: true },
      enabled: { type: Boolean, default: true }
    },
    semiannual: {
      price: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: 'ILS', trim: true },
      label: { type: String, default: 'نصف سنوية (6 أشهر)', trim: true },
      enabled: { type: Boolean, default: true }
    },
    yearly: {
      price: { type: Number, default: 0, min: 0 },
      currency: { type: String, default: 'ILS', trim: true },
      label: { type: String, default: 'سنوية', trim: true },
      enabled: { type: Boolean, default: true }
    }
  },
  // مدة التجربة المجانية بالأيام (تُمنح عند الموافقة على الدار)
  trialDays: { type: Number, default: 7, min: 0 },
  // مهلة السماح بعد انتهاء الاشتراك بالساعات
  graceHours: { type: Number, default: 72, min: 0 },
  // مهلة الحذف المؤجَّل بالأيام
  deletionGraceDays: { type: Number, default: 30, min: 1 },
  // قبل كم يوم يُرسل تنبيه قرب الانتهاء
  expiryNoticeDays: { type: Number, default: 3, min: 0 },
  // رقم واتساب التواصل مع المطوّر للدفع والتفعيل
  contactWhatsapp: { type: String, default: '+970598662581', trim: true },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

/** تُعيد الوثيقة المفردة، وتُنشئها بالقيم الافتراضية إن لم توجد. */
platformSettingsSchema.statics.get = async function () {
  let doc = await this.findOne({ key: 'main' });
  if (!doc) doc = await this.create({ key: 'main' });
  return doc;
};

module.exports = mongoose.model('PlatformSettings', platformSettingsSchema);
