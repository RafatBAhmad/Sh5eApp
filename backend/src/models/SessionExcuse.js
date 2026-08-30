const mongoose = require('mongoose');

/**
 * اعتذار طالبٍ عن لقاءٍ قبل وقوعه.
 *
 * كان الطالب إن عرف أنه لن يحضر لا يملك أن يُخبر أحداً من التطبيق:
 * يتصل بشيخه إن كان يعرف رقمه، وإلا سُجّل غائباً كمن تخلّف بلا عذر.
 * فيستوي في الدفتر من اعتذر ومن أهمل.
 *
 * والاعتذار **إخبارٌ لا إذن**: لا يُغيّر الحضور من تلقاء نفسه — الشيخ
 * يراه عند تسجيل الحضور فيقرّر: يُثبته «معذوراً» أو يعدّه غياباً إن لم
 * يقتنع بعذره. فالدفتر يبقى بيده.
 *
 * وهو مستقلٌّ عن `SessionCancellation`: تلك إلغاءُ اللقاء كلِّه من
 * الشيخ، وهذا تخلّفُ طالبٍ واحدٍ عنه.
 */
const REASONS = ['sick', 'occasion', 'travel', 'other'];

const sessionExcuseSchema = new mongoose.Schema({
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true,
    index: true
  },
  group: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Group',
    required: true,
    index: true
  },
  student: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  // تاريخ اللقاء المعتذَر عنه — تقويميّ محض (منتصف ليل UTC)
  date: { type: Date, required: true },
  reason: { type: String, enum: REASONS, required: true },
  // تفصيلٌ اختياري — يلزم مع «سبب آخر» وإلا لم يقل الاعتذار شيئاً
  note: { type: String, trim: true, default: '', maxlength: 300 },
  // من قدّمه: الطالب نفسه أو وليّ أمره
  submittedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  }
}, { timestamps: true });

// اعتذارٌ واحد لكل طالبٍ في كل لقاء — وإعادةُ الإرسال تُحدِّث السبب
sessionExcuseSchema.index(
  { student: 1, group: 1, date: 1 },
  { unique: true }
);
// «اعتذارات هذه الحلقة اليوم» — يقرؤها الشيخ عند تسجيل الحضور
sessionExcuseSchema.index({ group: 1, date: 1 });

sessionExcuseSchema.statics.REASONS = REASONS;

/** السبب بالعربية — يُكتب في الإشعار وفي كشف الشيخ */
sessionExcuseSchema.statics.reasonLabel = (reason) => ({
  sick: 'مرض',
  occasion: 'مناسبة',
  travel: 'سفر',
  other: 'سبب آخر'
}[reason] || 'سبب آخر');

module.exports = mongoose.model('SessionExcuse', sessionExcuseSchema);
