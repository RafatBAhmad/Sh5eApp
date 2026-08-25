const mongoose = require('mongoose');
const ChatReport = require('../models/ChatReport');
const User = require('../models/User');
const logger = require('../utils/logger');

/**
 * الإبلاغ والحظر — ما تشترطه المتاجر على كل تطبيقٍ فيه محتوىً ينشئه
 * المستخدمون: أن يملك كلُّ عضوٍ الإبلاغَ عمّا يسيء إليه وحجبَ من يسيء،
 * لا أن يكون ذلك بيد إدارة الدار وحدها.
 */

/** أسباب البلاغ كما تُعرض للعضو */
const REASONS = {
  harassment: 'مضايقة أو إساءة',
  sexual: 'محتوى جنسي',
  violence: 'عنف أو تهديد',
  spam: 'إزعاج أو إعلانات',
  other: 'سبب آخر'
};

// @desc    الإبلاغ عن رسالة
// @route   POST /api/chat/reports
// @access  Private (أي عضو)
exports.createReport = async (req, res) => {
  try {
    const {
      chatId, messageId, reportedUserId, reportedName,
      messageText, messageMediaUrl, reason, note
    } = req.body;

    // المُبلَّغ عنه يجب أن يكون في الدار نفسها — لا يُبلَّغ عن غريب
    let reportedUser = null;
    if (reportedUserId && mongoose.isValidObjectId(reportedUserId)) {
      const found = await User.findOne({
        _id: reportedUserId,
        ...User.memberQuery(req.user.institute)
      }).select('_id name');
      if (found) reportedUser = found;
    }

    // لا يُبلِّغ المرء عن نفسه
    if (reportedUser && reportedUser._id.equals(req.user._id)) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكنك الإبلاغ عن رسالتك'
      });
    }

    const report = await ChatReport.create({
      institute: req.user.institute,
      reporter: req.user._id,
      reportedUser: reportedUser?._id || null,
      reportedName: reportedUser?.name || reportedName || null,
      chatId,
      messageId: messageId || null,
      messageText: messageText || null,
      messageMediaUrl: messageMediaUrl || null,
      reason,
      note: note || null
    });

    logger.warn(
      `Chat report ${report._id}: ${req.user._id} reported ` +
      `${reportedUser?._id || 'unknown'} (${reason}) in ${chatId}`
    );

    res.status(201).json({
      success: true,
      message: 'وصل بلاغك، وستنظر فيه الإدارة',
      data: { id: report._id }
    });
  } catch (error) {
    // البلاغ المكرّر عن الرسالة نفسها: نطمئنه ولا نُفشله
    if (error.code === 11000) {
      return res.status(200).json({
        success: true,
        message: 'سبق أن أبلغت عن هذه الرسالة'
      });
    }
    logger.error('Error in createReport:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر إرسال البلاغ' });
  }
};

// @desc    بلاغات الدار — لمالكها ومشرفيها
// @route   GET /api/chat/reports
// @access  Private (super_admin, admin)
exports.listReports = async (req, res) => {
  try {
    const { status, page, limit } = req.query;

    const query = { institute: req.user.institute };
    if (['pending', 'actioned', 'dismissed'].includes(status)) {
      query.status = status;
    }

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 30, 1), 100);

    const [total, pending, items] = await Promise.all([
      ChatReport.countDocuments(query),
      ChatReport.countDocuments({ institute: req.user.institute, status: 'pending' }),
      ChatReport.find(query)
        .populate('reporter', 'name')
        .populate('reportedUser', 'name avatar')
        .populate('reviewedBy', 'name')
        .sort({ status: 1, createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      count: items.length,
      data: items.map((r) => ({
        id: r._id,
        reporter: r.reporter?.name || 'عضو محذوف',
        reportedUser: r.reportedUser?._id || null,
        reportedName: r.reportedUser?.name || r.reportedName || 'غير معروف',
        chatId: r.chatId,
        messageId: r.messageId,
        messageText: r.messageText,
        messageMediaUrl: r.messageMediaUrl,
        reason: r.reason,
        reasonLabel: REASONS[r.reason] || r.reason,
        note: r.note,
        status: r.status,
        reviewedBy: r.reviewedBy?.name || null,
        reviewNote: r.reviewNote,
        createdAt: r.createdAt
      })),
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pending,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in listReports:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب البلاغات' });
  }
};

// @desc    البتّ في بلاغ
// @route   PATCH /api/chat/reports/:id
// @access  Private (super_admin, admin)
exports.reviewReport = async (req, res) => {
  try {
    const { status, reviewNote } = req.body;

    // بلاغ هذه الدار وحدها — لا يبتّ مشرفُ دارٍ في بلاغ غيرها
    const report = await ChatReport.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!report) {
      return res.status(404).json({ success: false, message: 'البلاغ غير موجود' });
    }

    report.status = status;
    report.reviewNote = reviewNote || null;
    report.reviewedBy = req.user._id;
    report.reviewedAt = new Date();
    await report.save();

    res.status(200).json({
      success: true,
      message: status === 'actioned' ? 'سُجّل أنه عولج' : 'أُغلق البلاغ',
      data: { id: report._id, status: report.status }
    });
  } catch (error) {
    logger.error('Error in reviewReport:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر تحديث البلاغ' });
  }
};

// @desc    حظر عضو
// @route   POST /api/chat/block/:userId
// @access  Private (أي عضو)
exports.blockUser = async (req, res) => {
  try {
    const { userId } = req.params;

    if (userId === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'لا يمكنك حظر نفسك'
      });
    }

    // من داخل الدار فقط — ولا معنى لحظر من لا تلتقيه
    const target = await User.findOne({
      _id: userId,
      ...User.memberQuery(req.user.institute)
    }).select('_id name');
    if (!target) {
      return res.status(404).json({ success: false, message: 'العضو غير موجود' });
    }

    // $addToSet: الضغط مرتين لا يُكرّر
    await User.updateOne(
      { _id: req.user._id },
      { $addToSet: { blockedUsers: target._id } }
    );

    res.status(200).json({
      success: true,
      message: `حُظر ${target.name}. لن تصلك رسائله`,
      data: { blocked: target._id }
    });
  } catch (error) {
    logger.error('Error in blockUser:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر الحظر' });
  }
};

// @desc    رفع الحظر
// @route   DELETE /api/chat/block/:userId
// @access  Private (أي عضو)
exports.unblockUser = async (req, res) => {
  try {
    await User.updateOne(
      { _id: req.user._id },
      { $pull: { blockedUsers: req.params.userId } }
    );
    res.status(200).json({ success: true, message: 'رُفع الحظر' });
  } catch (error) {
    logger.error('Error in unblockUser:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر رفع الحظر' });
  }
};

// @desc    من حظرتُهم
// @route   GET /api/chat/block
// @access  Private (أي عضو)
exports.listBlocked = async (req, res) => {
  try {
    const me = await User.findById(req.user._id)
      .populate('blockedUsers', 'name avatar')
      .select('blockedUsers')
      .lean();

    res.status(200).json({
      success: true,
      data: (me?.blockedUsers || []).map((u) => ({
        id: u._id,
        name: u.name,
        avatar: u.avatar || null
      }))
    });
  } catch (error) {
    logger.error('Error in listBlocked:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب القائمة' });
  }
};

module.exports.REASONS = REASONS;
