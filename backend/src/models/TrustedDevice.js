const mongoose = require('mongoose');
const crypto = require('crypto');

/**
 * **جهازٌ مأذونٌ له بالدخول بالبصمة.**
 *
 * فصاحبُ الدار يفتح تطبيقَه بعد أيّام فيجد جلستَه انقضت (رمزُ التجديد
 * سبعةُ أيّام)، فيكتب كلمةَ مروره من جديد. وطُلب أن يدخل ببصمته.
 *
 * **ولا تُخزَّن كلمةُ المرور في الجهاز لأجل ذلك.** فهي واحدةٌ يُعيدها
 * الناسُ في مواضعَ أخرى، ومن كسر جهازاً بلغها، ولا تُبطَل عن بُعد إلّا
 * بتغييرها كلِّها. فيُمنَح الجهازُ **رمزاً له وحده**: يُحفَظ خلف بصمة
 * صاحبه، ويُبطَل وحدَه إن ضاع الجهاز، ولا يُغني عن كلمة المرور فتبقى
 * في ذاكرة صاحبها.
 *
 * **ويُخزَّن مُجزَّأً لا خاماً.** ورمزُ التجديد في هذا المستودع يُخزَّن
 * خاماً، ولم أتبعه: ذاك عمرُه سبعةُ أيّام، وهذا عمرُه شهور — ومن بلغ
 * قاعدةَ البيانات قرأها كلَّها فدخل بها بلا بصمةٍ ولا كلمة. والتجزئةُ
 * لا تُكلّف شيئاً هاهنا: الرمزُ عشوائيٌّ طويل، فلا يُبحَث عنه بقاموس،
 * ويكفيه `sha256` بلا مِلح.
 */
const trustedDeviceSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  /** جُزاءةُ الرمز — والخامُ لا يُكتب في مكان، يُردّ مرّةً عند الإصدار */
  tokenHash: { type: String, required: true, unique: true },

  /**
   * اسمُ الجهاز كما يقوله هو — به يعرف صاحبُه أيَّها يُبطل.
   *
   * وهو نصٌّ يكتبه العميل، فيُقَصّ ويُنقّى: لا يُعرَض إلّا في قائمة
   * أجهزة صاحبه، ولكنّ حدَّ الطول يمنع أن يُثقَل السجلّ بما لا يُقرأ.
   */
  name: { type: String, trim: true, default: 'جهاز', maxlength: 60 },
  platform: { type: String, enum: ['android', 'ios', 'other'], default: 'other' },

  expiresAt: { type: Date, required: true, index: true },
  lastUsedAt: { type: Date, default: null },
  revokedAt: { type: Date, default: null }
}, { timestamps: true });

// «أجهزةُ هذا الحساب العاملة» — أكثرُ ما يُطلب
trustedDeviceSchema.index({ user: 1, revokedAt: 1 });

/** الرمزُ الخام: عشوائيٌّ لا يُشتقّ من شيءٍ يُعرَف */
trustedDeviceSchema.statics.newToken = () =>
  crypto.randomBytes(48).toString('base64url');

trustedDeviceSchema.statics.hash = (token) =>
  crypto.createHash('sha256').update(String(token)).digest('hex');

trustedDeviceSchema.methods.isActive = function isActive() {
  return !this.revokedAt && this.expiresAt > new Date();
};

module.exports = mongoose.model('TrustedDevice', trustedDeviceSchema);
