const Notification = require('../models/Notification');
const NotificationCampaign = require('../models/NotificationCampaign');
const User = require('../models/User');
const Group = require('../models/Group');
const Recitation = require('../models/Recitation');
const { notify } = require('../utils/notify');
const { sendPush } = require('../utils/push');
const { APNS_AUTH_ERROR } = require('../utils/pushCodes');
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

/**
 * الأدوارُ التي تُخاطبها رسالةُ الحلقة.
 *
 * وهي الأدوارُ كلُّها إلا إدارةَ الدار: الحلقةُ تُسنَد في العضوية لأيّ
 * دور، فمشرفٌ أو مديرٌ عَلِقت به حلقةٌ يوماً يبقى في قائمة مستلميها
 * أبداً. والشيخُ المنتسبُ لحلقة غيره طالباً يبقى — فذاك انتسابٌ حقيقيّ
 * (انظر تعليق `memberships.groups` في نموذج المستخدم).
 */
const CIRCLE_AUDIENCE = ['student', 'teacher', 'parent'];

/**
 * «محمد» أو «محمد وأنس» — واوٌ بين كلِّ اسمين.
 *
 * وبالاسم الأول وحده: الأسماءُ في الدار رباعيّة، وعنوانُ الإشعار سطرٌ
 * يقصّه الدرجُ — فـ«محمد أديب عثمان الأحمد وأنس أديب عثمان الأحمد» لا
 * يُقرأ منه إلا أوّلُه.
 */
const arabicList = (names) => names
  .map((n) => String(n || '').trim().split(/\s+/)[0])
  .filter(Boolean)
  .join(' و');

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

    // **من تُخاطبهم رسالةُ الحلقة**: من انتسب إليها، لا كلُّ من حملها
    // في عضويّته. فالحلقةُ تُسنَد لأيّ دورٍ عند إنشاء العضو
    // (`createUser`) وعند تعديل حلقاته، فقد تعلق بمشرفِ الدار أو
    // بمديرها — ثم تصله «رسالةٌ من شيخ حلقةٍ» لا شأن له بها، ولا هو
    // في محادثتها أصلاً. والإدارةُ تُبلَّغ بغير هذا الباب.
    const members = await User.find(
      User.inGroupQuery(instituteId, group._id, CIRCLE_AUDIENCE)
    ).select('_id name parentId').lean();

    // وأولياءُ الأمور يُنبَّهون — لكن لا كما يُنبَّه أبناؤهم: صفحةُ
    // الحلقة محجوبةٌ عن الوليّ (`getGroup` يشترط انتسابَه هو إليها)،
    // فكانت ضغطتُه على الإشعار تنتهي إلى «لا تملك صلاحية عرض هذه
    // الحلقة». فيُساق إلى تقرير ابنه، ويُوسَم العنوانُ باسمه ليعرف
    // لِمَ وصله الخبر.
    const guardians = new Map();
    const recipients = [];
    members.forEach((m) => {
      recipients.push(m._id);
      if (!m.parentId) return;
      const key = m.parentId.toString();
      if (!guardians.has(key)) guardians.set(key, []);
      guardians.get(key).push({ id: m._id.toString(), name: m.name });
    });

    return {
      recipients,
      title: `تنبيه من حلقة ${group.name}`,
      body: `رسالة من شيخ حلقة ${group.name}`,
      deepLink: `/groups/${group._id}`,
      guardians: [...guardians.entries()].map(([parentId, children]) => ({
        recipients: [parentId],
        titleSuffix: arabicList(children.map((c) => c.name)),
        // ولا يُساق إلى ابنٍ بعينه من له فيها ابنان: أيُّهما يُختار
        // ظلمٌ للآخر، فيُترك الإشعار بلا وجهة ويُقرأ في مكانه
        deepLink: children.length === 1
          ? `/reports/student/${children[0].id}`
          : null
      }))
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

    const me = req.user._id.toString();
    // المرسِل لا يُنبِّه نفسه، ولا يتكرّر مستلم
    const recipients = [...new Set(
      resolved.recipients.filter(Boolean).map((r) => r.toString())
    )].filter((r) => r !== me);

    // وأولياءُ الأمور لهم وجهتُهم وعنوانُهم — ومن كان منهم مستلماً
    // أصلاً (وليٌّ هو نفسُه طالبٌ في الحلقة) لا يُنبَّه مرّتين
    const guardians = (resolved.guardians || [])
      .map((g) => ({
        ...g,
        recipients: g.recipients
          .map((r) => r.toString())
          .filter((r) => r !== me && !recipients.includes(r))
      }))
      .filter((g) => g.recipients.length > 0);

    if (recipients.length === 0 && guardians.length === 0) {
      return res.status(400).json({ success: false, message: 'لا يوجد من يُنبَّه' });
    }

    const finalTitle =
      String(title || '').trim().slice(0, 120) || resolved.title;
    const message = String(body || '').trim().slice(0, 500) || resolved.body;

    // ومتوازيةً لا متتابعة: كتابةُ كلِّ وليٍّ مستقلّةٌ عن أختها، ولو
    // تُوبعت لَطال الانتظارُ بعدد الأولياء في حلقةٍ فيها ثلاثون
    await Promise.all([
      recipients.length > 0
        ? notify({
          recipient: recipients,
          sender: req.user._id,
          type: 'general',
          title: finalTitle,
          message,
          data: { deepLink: resolved.deepLink },
          // تنبيهٌ عابر كإعلان الدار: يُكبَس ثانيةً متى لزم
          expiresInHours: 24
        })
        : null,
      ...guardians.map((g) => {
        // والوسمُ يسقط كلُّه إن لم يسعْه العنوان، ولا يُقصّ في وسط
        // اسمٍ: «— محمد وأن» أسوأُ من لا وسم
        const tagged = g.titleSuffix ? `${finalTitle} — ${g.titleSuffix}` : '';
        return notify({
          recipient: g.recipients,
          sender: req.user._id,
          type: 'general',
          title: tagged && tagged.length <= 180 ? tagged : finalTitle,
          message,
          data: g.deepLink ? { deepLink: g.deepLink } : {},
          expiresInHours: 24
        });
      })
    ]);

    const count = recipients.length
      + guardians.reduce((n, g) => n + g.recipients.length, 0);

    res.status(200).json({
      success: true,
      message: `تم إرسال التنبيه إلى ${count} مستلماً`,
      data: { recipientCount: count }
    });
  } catch (error) {
    logger.error('Error in sendNudge:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إرسال التنبيه' });
  }
};

// @desc    أرشيف الإشعارات الجماعية المرسلة في الدار
// @route   GET /api/notifications/campaigns
// @access  Private (super_admin, admin)
/**
 * **فحصُ الإشعارات: إشعارٌ إلى نفسك، وجوابٌ يقول ما جرى.**
 *
 * «لا يصلني إشعار» سؤالٌ لم يكن له جواب: الدفعُ يقع في الخلفية بعد
 * الردّ (`setImmediate` في `notify`)، فما فشل منه لا يبلغ صاحبَه ولا
 * يُسجَّل. فيبقى الشكُّ موزَّعاً بين الإذن ورمز الجهاز ومفتاح APNs
 * واعتماد فايربيس — وكلُّها صامتة.
 *
 * وهذا يُرسل ويَنتظر ويردّ بما ردّ به فايربيس بعينه. وأخصُّ ما يكشفه
 * `messaging/third-party-auth-error`: مفتاحُ APNs غائبٌ أو منتهٍ أو لا
 * يطابق التطبيق — وعندها لا يصل آيفونَ أحدٍ شيءٌ، وأندرويد يعمل فيُظنّ
 * الأمرُ بخير.
 *
 * ولا خطرَ في فتحه لكلّ مسجَّل: لا يُرسل إلا إلى أجهزة صاحبه.
 */
// @desc    إشعارٌ تجريبيّ إلى أجهزة صاحب الطلب، بجواب مفصَّل
// @route   POST /api/notifications/self-test
// @access  Private
exports.selfTest = async (req, res) => {
  try {
    // أجهزةُ المالك لا أجهزةُ الملفّ: الملفّاتُ الفرعية تصل إشعاراتُها
    // إلى هاتف مالك الحساب (انظر `notify`)
    const ownerId = req.user.accountOwner || req.user._id;
    const owner = await User.findById(ownerId).select('fcmTokens').lean();
    const tokens = (owner && owner.fcmTokens) || [];

    const result = await sendPush({
      tokens,
      title: 'فحص الإشعارات',
      body: 'وصلك هذا فالإشعارات تعمل على هذا الجهاز.',
      data: { deepLink: '/notifications' }
    });

    // الرموزُ الميّتة تُقلَّم هنا أيضاً: الفحصُ يُصلح ما يكشف
    if (result.invalidTokens.length > 0) {
      await User.updateMany(
        { fcmTokens: { $in: result.invalidTokens } },
        { $pull: { fcmTokens: { $in: result.invalidTokens } } }
      );
    }

    const failures = result.failures || [];

    /**
     * **وأوّلُ ما يُجاب عنه: أوَصَل إلى هذا الجهاز؟**
     *
     * فالسائلُ يسأل عن هاتفه الذي في يده، وكان الجوابُ مجموعَ الحساب
     * كلِّه: «أُرسل إلى خمسة عشر من أربعين». ورموزُ الحساب أجهزةٌ شتّى
     * ومنصّاتٌ شتّى تتراكم مع السنين — فقد ينجح أندرويدُه ويفشل آيفونُه،
     * فيقرأ رقماً فيه نجاحٌ وفشلٌ معاً ولا يدري أيُّهما جهازُه. وقد وقع
     * هذا: قرأ صاحبُ الدار «فشل خمسة وعشرون» على هاتفٍ وصله الإشعار.
     *
     * فيُرسل التطبيقُ رمزَه مع الطلب، ويُلتمَس جوابُه من بين الأجوبة.
     */
    const mineToken = String(req.body?.fcmToken || '').trim();
    let mine = { asked: mineToken !== '', known: false, sent: false, code: null };
    if (mineToken) {
      /**
       * **و«يعرفه الخادم» أن يكون رمزُه في الحساب — لا أن يعود له جواب.**
       *
       * فقد لا يعود لأحدٍ جواب: `sendPush` تردّ `results` فارغةً إذا لم
       * يكن للخادم اعتمادُ فايربيس، أو إذا تعثّر الإرسالُ ورمى. فكان
       * يُحسَب حينئذٍ «لم يبلغ الخادمَ بعدُ» — **وهو مسجَّلٌ عنده**.
       *
       * ويظهر ذلك في الورقة سطرين متناقضين: «رمزُه لم يبلغ الخادم»،
       * وتحتها «الخادم بلا اعتماد فايربيس — لا إشعارات لأحد». فيُدَلّ
       * صاحبُه على إعادة التسجيل، وليس في تسجيله علّة. وهو بعينه العيبُ
       * الذي قام هذا الطلبُ لإصلاحه: جوابانِ عن جهازٍ واحدٍ يتكاذبان.
       *
       * فالمعرفةُ من الحساب، والحكمُ من الجواب — وقد يُعرَف ولا يُحكَم
       * له بشيء: `sent: false` و`code: null`، ويقول الإرشادُ لِمَ.
       */
      const registered = tokens.includes(mineToken);
      const own = (result.results || []).find((r) => r.token === mineToken);
      if (own) {
        mine = { asked: true, known: true, sent: own.success, code: own.code };
      } else if (registered) {
        mine = { asked: true, known: true, sent: false, code: null };
      } else {
        // رمزٌ لم يبلغ الخادمَ بعدُ — لا رمزٌ فاشل. والفرقُ كبير:
        // هذا عطبٌ في التسجيل، وذاك في التسليم
        mine = { asked: true, known: false, sent: false, code: 'not-registered' };
      }
    }

    /**
     * والإرشادُ يبدأ بجهاز السائل ثمّ يعمّ — وترتيبُ الفروع هو ترتيبُ
     * السؤال: ما مسّه، ثمّ ما عمّ الحسابَ كلَّه.
     */
    let hint = 'وصل الإشعار — إن لم تره فراجع إعدادات النظام لهذا التطبيق.';
    if (failures.includes('no-credentials')) {
      hint = 'الخادم بلا اعتماد فايربيس — لا إشعارات لأحد.';
    } else if (failures.includes('no-tokens')) {
      hint = 'لا رمزَ لهذا الحساب على الخادم — افتح التطبيق بعد السماح '
        + 'بالإشعارات ليُسجَّل، وعلى iOS قد يتأخّر رمزُ APNs لحظات.';
    } else if (failures.includes('exception')) {
      /**
       * **وتعثُّرُ الإرسال ليس غيابَ رمز — وكان يُقرأ كذلك.**
       *
       * فإذا رمى `sendPush` ردّ `results` فارغةً، فلا يجد الرمزُ نفسَه
       * فيها فيُحسَب «لم يبلغ الخادمَ» — فيُقال لصاحبه: **أعد التسجيل**،
       * وليس في تسجيله علّة. فيُسمّى العطبُ باسمه ويُقدَّم على الفرع
       * الذي يقرؤه غيابَ رمز.
       */
      hint = 'تعثّر الإرسالُ في الخادم — لا في تسجيل جهازك. أعد الفحصَ '
        + 'بعد قليل، فإن دام فالعلّةُ في الخادم أو في اتّصاله بفايربيس.';
    } else if (mine.asked && !mine.known) {
      hint = 'رمزُ هذا الجهاز لم يبلغ الخادمَ بعدُ — أعد المحاولة بعد '
        + 'لحظات، وعلى iOS قد يتأخّر رمزُ APNs.';
    } else if (mine.asked && mine.sent) {
      // وجهازُه وصله: فما فشل من إخوته لا يعنيه، ويُذكَر ولا يُخوَّف به
      hint = failures.includes(APNS_AUTH_ERROR)
        ? 'وصل الإشعارُ إلى هذا الجهاز. وأمّا ما فشل فأجهزةُ آيفون على '
          + 'الحساب نفسِه: فايربيس يرفض التسليم إلى آبل — مفتاح APNs '
          + 'غائبٌ أو منتهٍ أو لا يطابق التطبيق.'
        : 'وصل الإشعار — إن لم تره فراجع إعدادات النظام لهذا التطبيق.';
    } else if (mine.asked && mine.code === APNS_AUTH_ERROR) {
      hint = 'فايربيس يرفض التسليم إلى آبل لهذا الجهاز: مفتاح APNs غائبٌ '
        + 'أو منتهٍ أو لا يطابق التطبيق — يُرفَع من لوحة فايربيس.';
    } else if (mine.asked && mine.known && !mine.sent && mine.code) {
      /**
       * **وجهازُه فشل بعلّةٍ لم تُسمَّ — فلا يُقال له «وصل».**
       *
       * وكان يسقط من الفروع كلِّها فيبلغ الجوابَ الأوّل: «وصل الإشعار».
       * ويقع ذلك كلّما فشل جهازُه بغير رفض آبل **ونجح جهازٌ آخر له** —
       * فلا `sent === 0` يُمسكه ولا رفضُ آبل. وهو بعينه العيبُ الذي
       * قام هذا الطلبُ لإصلاحه: جوابٌ عن الحساب يُكذِّب حالَ الجهاز.
       */
      hint = `تعذّر إرسالُ الإشعار إلى هذا الجهاز: ${mine.code}`;
    } else if (failures.includes(APNS_AUTH_ERROR)) {
      hint = 'فايربيس يرفض التسليم إلى آبل: مفتاح APNs غائبٌ أو منتهٍ أو '
        + 'لا يطابق التطبيق — يُرفَع من لوحة فايربيس.';
    } else if (result.sent === 0 && failures.length > 0) {
      hint = 'تعذّر التسليم — انظر رمز الخطأ أدناه.';
    }

    /**
     * وأسماءُ الأخطاء تُعَدّ ولا تُسرَد: خمسةٌ وعشرون سطراً متطابقاً
     * تملأ الشاشةَ وتخفي ما تحتها، ومعناها كلِّها معنى سطرٍ واحد.
     */
    const failureCounts = failures.reduce((acc, code) => {
      acc[code] = (acc[code] || 0) + 1;
      return acc;
    }, {});

    res.status(200).json({
      success: true,
      data: {
        devices: tokens.length,
        sent: result.sent,
        pruned: result.invalidTokens.length,
        mine,
        failures: Object.keys(failureCounts),
        failureCounts,
        hint
      }
    });
  } catch (error) {
    logger.error('Error in selfTest:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر فحص الإشعارات' });
  }
};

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
