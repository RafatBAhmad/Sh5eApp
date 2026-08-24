const mongoose = require('mongoose');
const ChatMedia = require('../models/ChatMedia');
const Institute = require('../models/Institute');
const logger = require('../utils/logger');

/**
 * مساحة قاعدة البيانات: ما استُهلك، وممّن، وحذف ما يُستغنى عنه.
 *
 * وسائط المحادثة صارت تُحفظ هنا (لا في Firebase Storage)، وهي أثقل ما
 * في القاعدة. فلا بدّ لمن يدير المنصّة أن يرى الرقم ويملك تقليمه قبل أن
 * تمتلئ المساحة فتتوقّف الكتابة كلها.
 */

/** بايت إلى نصٍّ مقروء */
const human = (bytes) => {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} بايت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} ك.ب`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} م.ب`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} غ.ب`;
};

// @desc    مساحة القاعدة وتفصيل الوسائط
// @route   GET /api/admin/storage
// @access  Private (platform admin)
exports.getStorageUsage = async (req, res) => {
  try {
    const db = mongoose.connection.db;

    // إحصاء القاعدة كلّها — الحجم المخزَّن لا المنطقي
    let database = null;
    try {
      const stats = await db.stats();
      database = {
        dataSize: stats.dataSize,
        storageSize: stats.storageSize,
        indexSize: stats.indexSize,
        totalSize: (stats.storageSize || 0) + (stats.indexSize || 0),
        objects: stats.objects,
        // الحدّ الأقصى إن ضُبط (الطبقة المجانية 512 م.ب) — يُقرأ من البيئة
        limitBytes: Number(process.env.DB_SIZE_LIMIT_BYTES) || null
      };
      database.humanTotal = human(database.totalSize);
      if (database.limitBytes) {
        database.usedPercent = Number(
          ((database.totalSize / database.limitBytes) * 100).toFixed(1)
        );
      }
    } catch (error) {
      logger.warn('db.stats unavailable', { error: error.message });
    }

    // أثقل المجموعات — لتُعرف مصادر الحجم لا الوسائط وحدها
    let collections = [];
    try {
      const names = await db.listCollections().toArray();
      const sized = await Promise.all(
        names.map(async (c) => {
          try {
            const s = await db.command({ collStats: c.name });
            return {
              name: c.name,
              size: (s.storageSize || 0) + (s.totalIndexSize || 0),
              count: s.count || 0
            };
          } catch (_) {
            return null;
          }
        })
      );
      collections = sized
        .filter(Boolean)
        .sort((a, b) => b.size - a.size)
        .slice(0, 12)
        .map((c) => ({ ...c, humanSize: human(c.size) }));
    } catch (error) {
      logger.warn('collStats unavailable', { error: error.message });
    }

    // وسائط المحادثة: الإجمالي، وبحسب النوع، وبحسب الدار
    const [totals, byKind, byInstitute] = await Promise.all([
      ChatMedia.aggregate([
        { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: '$size' } } }
      ]),
      ChatMedia.aggregate([
        { $group: { _id: '$kind', count: { $sum: 1 }, bytes: { $sum: '$size' } } },
        { $sort: { bytes: -1 } }
      ]),
      ChatMedia.aggregate([
        { $group: { _id: '$institute', count: { $sum: 1 }, bytes: { $sum: '$size' } } },
        { $sort: { bytes: -1 } },
        { $limit: 20 }
      ])
    ]);

    const instituteNames = new Map(
      (await Institute.find({
        _id: { $in: byInstitute.map((i) => i._id).filter(Boolean) }
      }).select('name').lean()).map((i) => [i._id.toString(), i.name])
    );

    const oldest = await ChatMedia.findOne().sort({ createdAt: 1 })
      .select('createdAt').lean();

    res.status(200).json({
      success: true,
      data: {
        database,
        collections,
        media: {
          count: totals[0]?.count || 0,
          bytes: totals[0]?.bytes || 0,
          humanBytes: human(totals[0]?.bytes || 0),
          oldestAt: oldest?.createdAt || null,
          byKind: byKind.map((k) => ({
            kind: k._id,
            count: k.count,
            bytes: k.bytes,
            humanBytes: human(k.bytes)
          })),
          byInstitute: byInstitute.map((i) => ({
            institute: i._id,
            name: instituteNames.get(i._id?.toString()) || 'دار محذوفة',
            count: i.count,
            bytes: i.bytes,
            humanBytes: human(i.bytes)
          }))
        }
      }
    });
  } catch (error) {
    logger.error('Error in getStorageUsage:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر قراءة المساحة' });
  }
};

// @desc    قائمة وسائط المحادثة (الأكبر أولاً أو الأقدم أولاً)
// @route   GET /api/admin/storage/media
// @access  Private (platform admin)
exports.listChatMedia = async (req, res) => {
  try {
    const { instituteId, kind, sort, page, limit } = req.query;

    const query = {};
    if (instituteId && mongoose.isValidObjectId(instituteId)) {
      query.institute = instituteId;
    }
    if (['image', 'voice', 'sticker', 'file'].includes(kind)) query.kind = kind;

    const order = sort === 'oldest' ? { createdAt: 1 } : { size: -1 };
    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 30, 1), 100);

    const [total, items] = await Promise.all([
      ChatMedia.countDocuments(query),
      ChatMedia.find(query)
        // لا نُعيد data أبداً — قد تكون ميغابايتات لكل عنصر
        .select('kind contentType size chatId institute uploadedBy createdAt')
        .populate('institute', 'name')
        .populate('uploadedBy', 'name')
        .sort(order)
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      count: items.length,
      data: items.map((m) => ({
        id: m._id,
        kind: m.kind,
        contentType: m.contentType,
        size: m.size,
        humanSize: human(m.size),
        chatId: m.chatId,
        institute: m.institute?.name || null,
        uploadedBy: m.uploadedBy?.name || null,
        createdAt: m.createdAt
      })),
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in listChatMedia:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب الوسائط' });
  }
};

// @desc    حذف وسيطة بعينها
// @route   DELETE /api/admin/storage/media/:id
// @access  Private (platform admin)
exports.deleteChatMedia = async (req, res) => {
  try {
    const media = await ChatMedia.findById(req.params.id).select('size kind');
    if (!media) {
      return res.status(404).json({ success: false, message: 'الملف غير موجود' });
    }
    await media.deleteOne();

    logger.warn(
      `Platform admin ${req.user.phoneNumber} deleted chat media ${req.params.id}`
    );
    res.status(200).json({
      success: true,
      message: 'حُذف الملف',
      data: { freed: media.size, humanFreed: human(media.size) }
    });
  } catch (error) {
    logger.error('Error in deleteChatMedia:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حذف الملف' });
  }
};

// @desc    حذف الوسائط الأقدم من مدّة
// @route   POST /api/admin/storage/media/purge
// @access  Private (platform admin)
//
// حذفٌ لا رجعة فيه: الرسالة تبقى في المحادثة ويتعذّر ملفّها. لذلك
// نشترط تأكيداً صريحاً، ونعرض ما سيُحذف قبل حذفه (dryRun).
exports.purgeChatMedia = async (req, res) => {
  try {
    const { olderThanDays, instituteId, kind, dryRun } = req.body;

    const days = Number(olderThanDays);
    if (!Number.isFinite(days) || days < 1) {
      return res.status(400).json({
        success: false,
        message: 'حدّد عدد الأيام (يوم فأكثر)'
      });
    }

    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const query = { createdAt: { $lt: cutoff } };
    if (instituteId && mongoose.isValidObjectId(instituteId)) {
      query.institute = instituteId;
    }
    if (['image', 'voice', 'sticker', 'file'].includes(kind)) query.kind = kind;

    const summary = await ChatMedia.aggregate([
      { $match: query },
      { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: '$size' } } }
    ]);
    const count = summary[0]?.count || 0;
    const bytes = summary[0]?.bytes || 0;

    // معاينة: نقول ماذا سيُحذف ولا نحذف.
    // مقارنةٌ صريحة: المسار الآخر لا رجعة فيه، فلا يُسلك بقيمةٍ «تُشبه» الصدق.
    if (dryRun === true) {
      return res.status(200).json({
        success: true,
        message: count === 0
          ? 'لا وسائط أقدم من هذه المدّة'
          : `سيُحذف ${count} ملفاً (${human(bytes)})`,
        data: { count, bytes, humanBytes: human(bytes), cutoff, dryRun: true }
      });
    }

    const result = await ChatMedia.deleteMany(query);
    logger.warn(
      `Platform admin ${req.user.phoneNumber} purged ${result.deletedCount} ` +
      `chat media files older than ${days} days (${human(bytes)})`
    );

    res.status(200).json({
      success: true,
      message: result.deletedCount === 0
        ? 'لا وسائط أقدم من هذه المدّة'
        : `حُذف ${result.deletedCount} ملفاً وأُفرغ ${human(bytes)}`,
      data: {
        deleted: result.deletedCount,
        freed: bytes,
        humanFreed: human(bytes),
        cutoff
      }
    });
  } catch (error) {
    logger.error('Error in purgeChatMedia:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حذف الوسائط' });
  }
};

module.exports.human = human;
