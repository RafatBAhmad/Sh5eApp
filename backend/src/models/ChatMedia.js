const mongoose = require('mongoose');

/**
 * وسائط المحادثات: صورة أو ملاحظة صوتية أو ملصق.
 *
 * كانت تُرفع إلى Firebase Storage، وهو يشترط خطة Blaze على المشاريع
 * الحديثة — والفوترة قد لا تتيسّر. فنحفظها هنا في قاعدة بيانات الدار
 * نفسها ونخدمها من خادمها، فلا تتعطّل المحادثة على حسابٍ لدى غيرنا.
 *
 * الوصول برابطٍ حامل (capability URL): الرابط يحمل مفتاحاً عشوائياً لا
 * يُخمَّن، ومن ملكه قرأ الملف. وهو مذهب روابط تنزيل Firebase نفسها،
 * والرابط لا يُكتب إلا في رسالةٍ لا يقرؤها إلا أعضاء الغرفة.
 */
/** أنواع الوسائط — مصدرٌ واحد يستورده المتحكّم والمسار والتصفية */
const KINDS = ['image', 'voice', 'sticker', 'video', 'file'];

const chatMediaSchema = new mongoose.Schema({
  institute: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Institute',
    required: true
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  // معرّف الغرفة في Firestore (نصّ لا ObjectId)
  chatId: { type: String, required: true, trim: true },
  kind: {
    type: String,
    enum: KINDS,
    required: true
  },
  contentType: { type: String, required: true, trim: true },
  size: { type: Number, required: true, min: 0 },
  // المفتاح الحامل — يُولَّد عشوائياً عند الرفع
  accessKey: { type: String, required: true },
  data: { type: Buffer, required: true }
}, { timestamps: true });

// حذف وسائط دارٍ عند حذفها، ومتابعة ما تستهلكه
chatMediaSchema.index({ institute: 1, createdAt: -1 });
// القراءة بالمعرّف والمفتاح معاً
chatMediaSchema.index({ accessKey: 1 });
// صفحة المساحة تُستعمل حين تكبر المجموعة — وهذان ترتيباها. والمركّب
// أعلاه لا يخدم واحداً منهما: الحذف بالمدّة على المنصّة كلها لا يذكر
// institute، و«الأكبر أولاً» ترتيبٌ في الذاكرة بلا فهرس.
chatMediaSchema.index({ createdAt: 1 });
chatMediaSchema.index({ size: -1 });

const ChatMedia = mongoose.model('ChatMedia', chatMediaSchema);

module.exports = ChatMedia;
module.exports.KINDS = KINDS;
