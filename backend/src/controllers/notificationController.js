const Notification = require('../models/Notification');
const NotificationCampaign = require('../models/NotificationCampaign');
const User = require('../models/User');
const Group = require('../models/Group');
const Recitation = require('../models/Recitation');
const { notify } = require('../utils/notify');
const { canViewStudent } = require('../utils/studentScope');
const { formatDateArabic } = require('../utils/dateFormat');
const logger = require('../utils/logger');

// @desc    Get my notifications (paginated) with unread count
// @route   GET /api/notifications
// @access  Private
exports.getNotifications = async (req, res) => {
  try {
    const { page, limit, unreadOnly } = req.query;

    // ما انقضى أجله لا يُعرض ولو لم يحذفه فهرس TTL بعد (يمرّ كل دقيقة)
    const query = {
      recipient: req.user._id,
      $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }]
    };
    if (unreadOnly === 'true') query.isRead = false;

    const pageNumber = Math.max(parseInt(page) || 1, 1);
    const limitNumber = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

    const [total, unreadCount, notifications] = await Promise.all([
      Notification.countDocuments(query),
      Notification.countDocuments({ ...query, isRead: false }),
      Notification.find(query)
        .populate('sender', 'name')
        .sort({ createdAt: -1 })
        .skip((pageNumber - 1) * limitNumber)
        .limit(limitNumber)
        .lean()
    ]);

    res.status(200).json({
      success: true,
      count: notifications.length,
      unreadCount,
      data: notifications,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        pages: Math.ceil(total / limitNumber)
      }
    });
  } catch (error) {
    logger.error('Error in getNotifications:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الإشعارات' });
  }
};

// @desc    Get unread notifications count only (lightweight badge polling)
// @route   GET /api/notifications/unread-count
// @access  Private
exports.getUnreadCount = async (req, res) => {
  try {
    const unreadCount = await Notification.countDocuments({
      recipient: req.user._id,
      isRead: false
    });

    res.status(200).json({ success: true, data: { unreadCount } });
  } catch (error) {
    logger.error('Error in getUnreadCount:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب عدد الإشعارات' });
  }
};

// @desc    Mark a notification as read
// @route   PUT /api/notifications/:id/read
// @access  Private
exports.markAsRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.user._id },
      { isRead: true, readAt: new Date() },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ success: false, message: 'الإشعار غير موجود' });
    }

    res.status(200).json({ success: true, data: notification });
  } catch (error) {
    logger.error('Error in markAsRead:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الإشعار' });
  }
};

// @desc    إرسال إشعار جماعي مستهدف من مدير/مشرف الدار + تسجيله في الأرشيف
// @route   POST /api/notifications/campaign
// @access  Private (super_admin, admin)
exports.sendCampaign = async (req, res) => {
  try {
    const { title, body, deepLink, targetType, groupIds, userIds } = req.body;
    const instituteId = req.user.institute;

    if (!title || !body) {
      return res.status(400).json({ success: false, message: 'العنوان والنص مطلوبان' });
    }
    if (!['all', 'groups', 'custom'].includes(targetType)) {
      return res.status(400).json({ success: false, message: 'نوع الاستهداف غير صحيح' });
    }

    // بناء قائمة المستلمين ضمن هذه الدار حسب الاستهداف
    let recipientIds = [];
    let targetGroups = [];

    if (targetType === 'all') {
      const members = await User.find({
        ...User.memberQuery(instituteId)
      }).select('_id');
      recipientIds = members.map((m) => m._id.toString());
    } else if (targetType === 'groups') {
      if (!Array.isArray(groupIds) || groupIds.length === 0) {
        return res.status(400).json({ success: false, message: 'اختر حلقة واحدة على الأقل' });
      }
      targetGroups = groupIds;
      const students = await User.find({
        memberships: { $elemMatch: { institute: instituteId, group: { $in: groupIds }, role: 'student' } },
        isActive: true
      }).select('_id parentId');
      students.forEach((s) => {
        recipientIds.push(s._id.toString());
        if (s.parentId) recipientIds.push(s.parentId.toString());
      });
    } else { // custom
      if (!Array.isArray(userIds) || userIds.length === 0) {
        return res.status(400).json({ success: false, message: 'اختر عضواً واحداً على الأقل' });
      }
      // نتأكد أن المختارين أعضاء في هذه الدار (حماية IDOR)
      const members = await User.find({
        _id: { $in: userIds },
        ...User.memberQuery(instituteId)
      }).select('_id parentId');
      members.forEach((m) => {
        recipientIds.push(m._id.toString());
        if (m.parentId) recipientIds.push(m.parentId.toString());
      });
    }

    // إزالة التكرار
    recipientIds = [...new Set(recipientIds)];
    if (recipientIds.length === 0) {
      return res.status(400).json({ success: false, message: 'لا يوجد مستلمون مطابقون' });
    }

    const data = deepLink ? { deepLink: String(deepLink).trim() } : {};
    await notify({
      recipient: recipientIds,
      sender: req.user._id,
      type: 'general',
      title: title.trim(),
      message: body.trim(),
      data,
      // إعلان الدار عابر: يختفي بعد يوم من إرساله فلا تتراكم لوحة
      // الإشعارات بإعلانات انقضى وقتها. وأرشيف الحملات يبقى للإدارة.
      expiresInHours: 24
    });

    const campaign = await NotificationCampaign.create({
      institute: instituteId,
      title: title.trim(),
      body: body.trim(),
      deepLink: deepLink ? String(deepLink).trim() : null,
      targetType,
      targetGroups,
      recipientCount: recipientIds.length,
      sentBy: req.user._id
    });

    res.status(201).json({
      success: true,
      message: `تم إرسال الإشعار إلى ${recipientIds.length} مستلماً`,
      data: campaign
    });
  } catch (error) {
    logger.error('Error in sendCampaign:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إرسال الإشعار' });
  }
};

/**
 * تنبيهٌ يدويّ عن شيءٍ بعينه: تسميعٍ أو حلقةٍ أو طالب.
 *
 * الإشعارات كلُّها كانت تلقائية تقع عند حدثها ثم تنقضي: يُحجز التسميع
 * فيصل إشعارٌ واحد، ثم يمرّ أسبوع فينساه الطالب ولا يملك الشيخ أن
 * يُذكِّره إلا أن يعدّل الموعد ليصل إشعارُ التعديل — فيُفسد الموعد
 * ليُنبِّه عليه.
 *
 * وهذا زرٌّ يُكبَس متى شاء صاحبه ومهما شاء: لا مفتاحَ يمنع تكراره،
 * لأن التكرار هو المقصود.
 */
const NUDGE_SUBJECTS = ['recitation', 'group', 'student'];

/** مستلمو التنبيه ونصُّه الافتراضي، حسب موضوعه — أو null إن لم يُصرَّح به */
const resolveNudge = async (req, subject, id) => {
  const instituteId = req.user.institute;
  const isManager = ['super_admin', 'admin'].includes(req.user.role);

  if (subject === 'recitation') {
    const rec = await Recitation.findOne({ _id: id, institute: instituteId })
      .populate('student', 'name parentId')
      .lean();
    if (!rec) return { error: 404, message: 'الجلسة غير موجودة' };

    // طرفا الجلسة يُنبِّهان عليها، والإدارة على أي جلسة
    const isParty = [rec.teacher, rec.substitute, rec.student?._id]
      .filter(Boolean)
      .some((p) => p.toString() === req.user._id.toString());
    if (!isManager && !isParty) {
      return { error: 403, message: 'ليست جلستك' };
    }

    const recipients = [rec.teacher, rec.substitute, rec.student?._id,
      rec.student?.parentId];
    return {
      recipients,
      title: 'تذكير بموعد التسميع',
      body: `تسميع ${rec.student?.name || 'الطالب'} يوم `
        + `${formatDateArabic(rec.scheduledDate)} الساعة ${rec.scheduledTime}`,
      deepLink: `/recitations/${rec._id}`
    };
  }

  if (subject === 'group') {
    const group = await Group.findOne({ _id: id, institute: instituteId })
      .select('_id name teacher').lean();
    if (!group) return { error: 404, message: 'الحلقة غير موجودة' };
    if (!isManager && group.teacher?.toString() !== req.user._id.toString()) {
      return { error: 403, message: 'حلقتك أنت فقط' };
    }

    const members = await User.find(
      User.inGroupQuery(instituteId, group._id)
    ).select('_id parentId').lean();
    const recipients = [];
    members.forEach((m) => {
      recipients.push(m._id);
      if (m.parentId) recipients.push(m.parentId);
    });
    return {
      recipients,
      title: `تنبيه من حلقة ${group.name}`,
      body: `رسالة من شيخ حلقة ${group.name}`,
      deepLink: `/groups/${group._id}`
    };
  }

  // student
  const student = await User.findOne({
    _id: id,
    ...User.memberQuery(instituteId)
  }).select('name parentId').lean();
  if (!student) return { error: 404, message: 'العضو غير موجود' };
  // من يرى الطالب يُنبِّهه — والشيخ لا يرى إلا طلاب حلقاته
  if (!(await canViewStudent(req, student._id))) {
    return { error: 403, message: 'غير مصرّح' };
  }

  return {
    recipients: [student._id, student.parentId],
    title: 'تنبيه من الدار',
    body: `رسالة تخصّ ${student.name}`,
    // صفحة الطالب في التطبيق تقريرُه — لا مسار «/students/:id»
    deepLink: `/reports/student/${student._id}`
  };
};

// @desc    تنبيه يدويّ عن تسميعٍ أو حلقةٍ أو طالب — يُكبَس متى شاء صاحبه
// @route   POST /api/notifications/nudge
// @access  Private (الإدارة، وشيخ الحلقة، وطرفا الجلسة)
exports.sendNudge = async (req, res) => {
  try {
    const { subject, id, title, body } = req.body;

    if (!NUDGE_SUBJECTS.includes(subject)) {
      return res.status(400).json({ success: false, message: 'موضوع التنبيه غير صحيح' });
    }
    if (!id) {
      return res.status(400).json({ success: false, message: 'حدّد ما تُنبِّه عليه' });
    }

    const resolved = await resolveNudge(req, subject, id);
    if (resolved.error) {
      return res.status(resolved.error)
        .json({ success: false, message: resolved.message });
    }

    // المرسِل لا يُنبِّه نفسه، ولا يتكرّر مستلم
    const recipients = [...new Set(
      resolved.recipients.filter(Boolean).map((r) => r.toString())
    )].filter((r) => r !== req.user._id.toString());

    if (recipients.length === 0) {
      return res.status(400).json({ success: false, message: 'لا يوجد من يُنبَّه' });
    }

    await notify({
      recipient: recipients,
      sender: req.user._id,
      type: 'general',
      title: String(title || '').trim().slice(0, 120) || resolved.title,
      message: String(body || '').trim().slice(0, 500) || resolved.body,
      data: { deepLink: resolved.deepLink },
      // تنبيهٌ عابر كإعلان الدار: يُكبَس ثانيةً متى لزم
      expiresInHours: 24
    });

    res.status(200).json({
      success: true,
      message: `تم إرسال التنبيه إلى ${recipients.length} مستلماً`,
      data: { recipientCount: recipients.length }
    });
  } catch (error) {
    logger.error('Error in sendNudge:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إرسال التنبيه' });
  }
};

// @desc    أرشيف الإشعارات الجماعية المرسلة في الدار
// @route   GET /api/notifications/campaigns
// @access  Private (super_admin, admin)
exports.getCampaigns = async (req, res) => {
  try {
    const campaigns = await NotificationCampaign.find({ institute: req.user.institute })
      .populate('sentBy', 'name')
      .populate('targetGroups', 'name')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.status(200).json({ success: true, count: campaigns.length, data: campaigns });
  } catch (error) {
    logger.error('Error in getCampaigns:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الأرشيف' });
  }
};

// @desc    Mark all my notifications as read
// @route   PUT /api/notifications/read-all
// @access  Private
exports.markAllAsRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { recipient: req.user._id, isRead: false },
      { isRead: true, readAt: new Date() }
    );

    res.status(200).json({
      success: true,
      message: 'تم تحديد جميع الإشعارات كمقروءة'
    });
  } catch (error) {
    logger.error('Error in markAllAsRead:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الإشعارات' });
  }
};
