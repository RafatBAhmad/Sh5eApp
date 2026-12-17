const mongoose = require('mongoose');

/**
 * ما استهلكه «شيخي AI» من خدمةٍ تُحاسِب — صفٌّ لكل عضوٍ في كل شهر.
 *
 * **ولمَ سجلٌّ وعلى `User` عدّادٌ أصلاً؟** لأنّ `ai.usedSeconds` عددٌ
 * تراكميٌّ منذ أوّل يوم: يقول كم استعمل هذا العضو في عمره كلِّه، ولا
 * يقول كم أنفق صاحبُ التطبيق هذا الشهر. وفاتورةُ جوجل شهريةٌ، فمن أراد
 * أن يعرف ما عليه قبل أن يصله يحتاج قسمةً بالشهور.
 *
 * **والشهرُ بتوقيت غرينتش لا بتوقيت العضو** — خلافاً لـ`ReciteDay`.
 * والفرقُ عن قصد: ذاك يُحسَب للطالب فيُقسَم بيومه هو، وهذا يُقابَل
 * بفاتورةٍ تصدرها جوجل بتوقيتها. ومن قسمه بتوقيت كل عضوٍ على حدةٍ لم
 * يستطع جمعَ شهرٍ واحدٍ يُقارَن بفاتورة.
 *
 * **ويُفصَل التسميعُ عن المحادثة عن التحليل**: أسعارُها مختلفة (نموذجٌ
 * لكلٍّ)، فجمعُها في عددٍ واحدٍ لا يُترجَم إلى مال.
 */

/** أبوابُ الاستهلاك — ولكلٍّ نموذجُه وسعرُه */
const KINDS = ['recite', 'talk', 'tajweed'];

const aiUsageSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // "YYYY-MM" بتوقيت غرينتش
  month: {
    type: String,
    required: true,
    match: [/^\d{4}-\d{2}$/, 'صيغة الشهر YYYY-MM']
  },
  // ثوانٍ وعددُ مرّات، لكل باب
  recite: {
    seconds: { type: Number, default: 0, min: 0 },
    calls: { type: Number, default: 0, min: 0 }
  },
  talk: {
    seconds: { type: Number, default: 0, min: 0 },
    calls: { type: Number, default: 0, min: 0 }
  },
  tajweed: {
    seconds: { type: Number, default: 0, min: 0 },
    calls: { type: Number, default: 0, min: 0 }
  }
}, { timestamps: true });

aiUsageSchema.index({ user: 1, month: 1 }, { unique: true });
// وبه تُقرأ الشهورُ مجموعةً في لوحة المطوّر
aiUsageSchema.index({ month: 1 });

/** شهرُ تاريخٍ بتوقيت غرينتش — "YYYY-MM" */
aiUsageSchema.statics.monthKey = function monthKey(at = new Date()) {
  const d = at instanceof Date ? at : new Date(at);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
};

/**
 * يُضاف ما استُهلك إلى صفّ هذا الشهر، ويُنشَأ الصفُّ إن لم يكن.
 *
 * **ولا يُرمى خطؤه على المستعمل.** هذا سجلٌّ للمحاسبة لا إذنٌ: من فشل
 * حفظُه لا تُقطَع جلسةُ طالبٍ ولا يُردّ تحليلُه — يُسجَّل في السجلّ
 * ويمضي. والمستدعي يستدعيه بلا `await` حيث يضرّ الانتظار.
 */
aiUsageSchema.statics.record = async function record(userId, kind, {
  seconds = 0,
  calls = 1,
  at = new Date()
} = {}) {
  if (!KINDS.includes(kind)) throw new Error(`بابُ استهلاكٍ غير معروف: ${kind}`);
  const add = Math.max(0, Math.round(Number(seconds) || 0));
  const times = Math.max(0, Math.trunc(Number(calls) || 0));
  if (add === 0 && times === 0) return null;

  return this.findOneAndUpdate(
    { user: userId, month: this.monthKey(at) },
    { $inc: { [`${kind}.seconds`]: add, [`${kind}.calls`]: times } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
};

aiUsageSchema.statics.KINDS = KINDS;

module.exports = mongoose.models.AiUsage
  || mongoose.model('AiUsage', aiUsageSchema);
module.exports.KINDS = KINDS;
