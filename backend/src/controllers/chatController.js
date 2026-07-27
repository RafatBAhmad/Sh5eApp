const Group = require('../models/Group');
const User = require('../models/User');
const logger = require('../utils/logger');
const { createChatToken } = require('../utils/firebaseAdmin');
const { pushToRecipients } = require('../utils/notify');

// @desc    إصدار رمز Firebase مخصّص للمستخدم لتوثيق المحادثات (Firestore)
// @route   POST /api/chat/token
// @access  Private (institute members)
exports.getChatToken = async (req, res) => {
  try {
    const user = req.user;

    // حلقات المستخدم في الدار (لتكوين/عضوية شات الحلقة على العميل)
    let groupIds = [];
    if (['super_admin', 'admin'].includes(user.role)) {
      const groups = await Group.find({ institute: user.institute }).select('_id');
      groupIds = groups.map((g) => g._id.toString());
    } else if (user.role === 'teacher') {
      const groups = await Group.find({
        institute: user.institute,
        teacher: user._id
      }).select('_id');
      groupIds = groups.map((g) => g._id.toString());
    } else {
      const membership = user.membershipFor
        ? user.membershipFor(user.institute)
        : null;
      if (membership?.group) groupIds = [membership.group.toString()];
    }

    const token = await createChatToken(user._id, {
      institute: user.institute?.toString() || null,
      role: user.role
    });

    res.status(200).json({
      success: true,
      data: {
        token,
        uid: user._id.toString(),
        name: user.name,
        avatar: user.avatar || null,
        institute: user.institute?.toString() || null,
        role: user.role,
        groupIds
      }
    });
  } catch (error) {
    if (error.message === 'FIREBASE_NOT_CONFIGURED') {
      return res.status(503).json({
        success: false,
        message: 'خدمة المحادثات غير مُهيّأة على الخادم'
      });
    }
    logger.error('Error in getChatToken:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تهيئة المحادثات' });
  }
};

// @desc    إرسال Push لمستلمي رسالة محادثة (push فقط، بلا تخزين)
// @route   POST /api/chat/notify
// @access  Private (institute members)
exports.notifyMessage = async (req, res) => {
  try {
    const { recipientIds, title, body, chatId } = req.body;
    if (!Array.isArray(recipientIds) || recipientIds.length === 0) {
      return res.status(200).json({ success: true }); // لا مستلمين
    }

    // نتأكد أن المستلمين أعضاء في دار المرسِل (حماية) ونستبعد المرسِل
    const members = await User.find({
      _id: { $in: recipientIds },
      ...User.memberQuery(req.user.institute)
    }).select('_id');
    const targets = members
      .map((m) => m._id.toString())
      .filter((id) => id !== req.user._id.toString());

    // إرسال في الخلفية — لا نُبطئ استجابة العميل
    pushToRecipients(targets, {
      title: (title || 'رسالة جديدة').toString().slice(0, 80),
      body: (body || '').toString().slice(0, 120),
      data: chatId ? { deepLink: `/chat/${chatId}` } : {}
    }).catch(() => {});

    res.status(200).json({ success: true, data: { sent: targets.length } });
  } catch (error) {
    logger.error('Error in notifyMessage:', { error: error.message });
    res.status(200).json({ success: true }); // الإشعار ثانوي — لا نُفشل الإرسال
  }
};
