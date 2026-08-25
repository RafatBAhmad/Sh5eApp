const crypto = require('crypto');
const ChatMedia = require('../models/ChatMedia');
const logger = require('../utils/logger');

/**
 * رفع وسائط المحادثات وخدمتها من خادم الدار.
 *
 * البديل عن Firebase Storage: هو يشترط خطة Blaze على المشاريع الحديثة،
 * فإن تعذّرت الفوترة تعطّلت الصور والملاحظات الصوتية والملصقات كلها.
 * والدار تدفع لخادمها أصلاً.
 */

/** حدّ حجم كل نوع (بايت) — بعد فكّ الترميز لا قبله */
const LIMITS = {
  image: 3 * 1024 * 1024,
  voice: 3 * 1024 * 1024,
  sticker: 800 * 1024,
  file: 3 * 1024 * 1024,
  // الفيديو أكبرها، وسقفه ليس اختياراً: وثيقة MongoDB لا تتجاوز ١٦ م.ب
  // بحالٍ، والمحتوى يُحفظ في الوثيقة نفسها. فتسعةٌ تترك فسحةً لبقيّة
  // الحقول ولترميز BSON. والتطبيق يحدّ المدّة عند الاختيار كي لا يبلغه.
  video: 9 * 1024 * 1024
};

/** أنواع المحتوى المقبولة لكل نوع */
const TYPES = {
  image: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  sticker: ['image/webp', 'image/png', 'image/gif'],
  voice: ['audio/mp4', 'audio/mpeg', 'audio/aac', 'audio/ogg', 'audio/wav'],
  video: ['video/mp4', 'video/quicktime', 'video/webm'],
  file: null // بلا قيد نوع
};

/** الامتداد من نوع المحتوى — يُلحق بالرابط ليعرف من يحفظه صيغته */
const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm'
};

/** الأصل الذي تُبنى منه روابط الوسائط */
const publicOrigin = (req) => {
  const configured = process.env.PUBLIC_URL || process.env.API_PUBLIC_URL;
  if (configured) return configured.replace(/\/+$/, '');
  // خلف وسيطٍ عاكس نثق بالترويسة التي يضعها (Railway يضبطها)
  const proto = req.get('x-forwarded-proto') || req.protocol;
  return `${proto}://${req.get('host')}`;
};

// @desc    رفع وسيطة محادثة
// @route   POST /api/chat/media
// @access  Private (institute members)
//
// يُرسَل المحتوى بترميز base64 لا بصيغة multipart: لا حاجة إلى اعتمادية
// جديدة، والملفات هنا صغيرة (صورة مضغوطة، ملاحظة صوتية قصيرة، ملصق).
exports.uploadChatMedia = async (req, res) => {
  try {
    const { chatId, kind, contentType, data } = req.body;

    if (!chatId || !kind || !contentType || !data) {
      return res.status(400).json({
        success: false,
        message: 'أرسل chatId وkind وcontentType وdata'
      });
    }
    if (!Object.prototype.hasOwnProperty.call(LIMITS, kind)) {
      return res.status(400).json({ success: false, message: 'نوع الوسيطة غير معروف' });
    }

    const allowed = TYPES[kind];
    if (allowed && !allowed.includes(contentType)) {
      return res.status(400).json({
        success: false,
        message: 'صيغة الملف غير مدعومة'
      });
    }

    // نقبل base64 الخام و«data:...;base64,...» معاً
    const raw = String(data);
    const base64 = raw.startsWith('data:')
      ? raw.slice(raw.indexOf(',') + 1)
      : raw;

    let buffer;
    try {
      buffer = Buffer.from(base64, 'base64');
    } catch (_) {
      buffer = null;
    }
    if (!buffer || buffer.length === 0) {
      return res.status(400).json({ success: false, message: 'محتوى الملف غير صالح' });
    }
    if (buffer.length > LIMITS[kind]) {
      const mb = (LIMITS[kind] / (1024 * 1024)).toFixed(1);
      return res.status(400).json({
        success: false,
        message: `حجم الملف أكبر من الحدّ المسموح (${mb} م.ب)`
      });
    }

    const accessKey = crypto.randomBytes(24).toString('hex');
    const media = await ChatMedia.create({
      institute: req.user.institute,
      uploadedBy: req.user._id,
      chatId: String(chatId).slice(0, 200),
      kind,
      contentType,
      size: buffer.length,
      accessKey,
      data: buffer
    });

    // الامتداد في آخر الرابط: منه يعرف من يحفظ الملصق صيغته
    const ext = EXTENSIONS[contentType];
    const suffix = ext ? `.${ext}` : '';
    const url =
      `${publicOrigin(req)}/api/chat/media/${media._id}${suffix}?k=${accessKey}`;

    res.status(201).json({
      success: true,
      data: { id: media._id, url, size: buffer.length }
    });
  } catch (error) {
    logger.error('Error in uploadChatMedia:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر رفع الملف' });
  }
};

// @desc    خدمة وسيطة محادثة
// @route   GET /api/chat/media/:id
// @access  Public بالمفتاح الحامل (لا جلسة: يفتحه مشغّل الصوت وعارض الصور)
//
// لا يمرّ بـ protect عمداً: `Image.network` ومشغّل الصوت يطلبان الرابط
// بلا ترويسة تفويض. والحراسة في المفتاح العشوائي، كما تفعل روابط تنزيل
// Firebase نفسها — والرابط لا يُكتب إلا في رسالةٍ لا يقرؤها إلا أعضاء
// الغرفة.
exports.getChatMedia = async (req, res) => {
  try {
    // الامتداد زينةٌ في الرابط — نُسقطه قبل البحث
    const id = String(req.params.id).replace(/\.[a-z0-9]+$/i, '');
    const key = String(req.query.k || '');

    if (!key || !/^[0-9a-f]{24}$/i.test(id)) {
      return res.status(404).end();
    }

    const media = await ChatMedia.findById(id).select('contentType data accessKey');
    if (!media) return res.status(404).end();

    // مقارنة ثابتة الزمن — المفتاح سرٌّ
    const a = Buffer.from(media.accessKey);
    const b = Buffer.from(key);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(404).end();
    }

    res.set('Content-Type', media.contentType);
    // الملف لا يتغيّر أبداً — يُخزَّن في الجهاز فلا يُطلب مرّتين
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    // نُعلن قبول الطلب الجزئي: مشغّل الفيديو يقرؤها فيعلم أنه يستطيع
    // القفز. وبدونها يُنزّل المقطع كاملاً قبل أن يبدأ، ولا يعمل السحب.
    res.set('Accept-Ranges', 'bytes');

    const total = media.data.length;
    const range = req.get('range');

    // طلبٌ جزئيّ: يُرسله مشغّل الفيديو عند القفز في المقطع
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match || (match[1] === '' && match[2] === '')) {
        res.set('Content-Range', `bytes */${total}`);
        return res.status(416).end();
      }

      // «bytes=-500» تعني الخمسمئة الأخيرة لا البدء من ناقص
      let start;
      let end;
      if (match[1] === '') {
        const suffix = parseInt(match[2], 10);
        start = Math.max(total - suffix, 0);
        end = total - 1;
      } else {
        start = parseInt(match[1], 10);
        end = match[2] === '' ? total - 1 : parseInt(match[2], 10);
      }
      end = Math.min(end, total - 1);

      if (!Number.isFinite(start) || !Number.isFinite(end) ||
          start > end || start >= total) {
        res.set('Content-Range', `bytes */${total}`);
        return res.status(416).end();
      }

      const chunk = media.data.subarray(start, end + 1);
      res.status(206);
      res.set('Content-Range', `bytes ${start}-${end}/${total}`);
      res.set('Content-Length', String(chunk.length));
      return res.end(chunk);
    }

    res.set('Content-Length', String(total));
    res.send(media.data);
  } catch (error) {
    logger.error('Error in getChatMedia:', { error: error.message });
    res.status(404).end();
  }
};

module.exports.LIMITS = LIMITS;
