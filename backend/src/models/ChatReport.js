const mongoose = require('mongoose');

/**
 * بلاغٌ عن رسالة مسيئة في المحادثات.
 *
 * تشترط سياسة المتاجر على كل تطبيقٍ فيه محتوىً ينشئه المستخدمون أن
 * يُمكِّن أيَّ عضوٍ من الإبلاغ عمّا يسيء إليه — لا أن يقتصر الأمر على
 * إشراف الدار. فالطالب الذي تصله صورةٌ مسيئة يلزمه طريقٌ لا يمرّ
 * بمن قد يكون هو المسيء.
 *
 * ونحفظ نسخةً من نصّ الرسالة ورابط وسيطتها وقت الإبلاغ: الرسائل في
 * Firestore ويملك صاحبها حذفها، فلولا النسخة لضاع الدليل مع الحذف.
 */
const chatReportSchema = new mongoose.Schema({
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  reporter: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // المُبلَّغ عنه: قد يكون قد حُذف حسابه قبل النظر في البلاغ
  reportedUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reportedName: { type: String, trim: true, default: null },
  chatId: { type: String, required: true, trim: true },
  messageId: { type: String, trim: true, default: null },
  // لقطةٌ من الرسالة وقت الإبلاغ — لا تُمحى بمحو الأصل
  messageText: { type: String, trim: true, maxlength: 2000, default: null },
  messageMediaUrl: { type: String, trim: true, default: null },
  reason: {
    type: String,
    enum: ['harassment', 'sexual', 'violence', 'spam', 'other'],
    required: true
  },
  note: { type: String, trim: true, maxlength: 1000, default: null },
  status: {
    type: String,
    enum: ['pending', 'actioned', 'dismissed'],
    default: 'pending'
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, trim: true, maxlength: 1000, default: null }
}, { timestamps: true });

// عرض بلاغات الدار، والمعلَّق منها أولاً
chatReportSchema.index({ institute: 1, status: 1, createdAt: -1 });
// عرض البلاغات كلها في لوحة المطوّر
chatReportSchema.index({ status: 1, createdAt: -1 });
// كشف المُبلَّغ عنه المتكرّر
chatReportSchema.index({ reportedUser: 1, createdAt: -1 });
// بلاغٌ واحد لكل مبلِّغ عن كل رسالة — لا يُكرّر الضغطُ البلاغَ
chatReportSchema.index(
  { reporter: 1, messageId: 1 },
  { unique: true, partialFilterExpression: { messageId: { $type: 'string' } } }
);

const ChatReport = mongoose.model('ChatReport', chatReportSchema);

module.exports = ChatReport;
