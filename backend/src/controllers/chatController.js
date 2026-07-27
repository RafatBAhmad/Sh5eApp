const Group = require('../models/Group');
const logger = require('../utils/logger');
const { createChatToken } = require('../utils/firebaseAdmin');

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
