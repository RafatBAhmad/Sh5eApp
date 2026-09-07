const Notification = require('../models/Notification');
const User = require('../models/User');
const logger = require('./logger');
const { sendPush } = require('./push');

/**
 * الوجهة التي يفتحها الضغط على الإشعار.
 *
 * كان كل مُرسِل إشعار يضع مفتاحه الخاص (certificateId، competitionId،
 * orderId...) والتطبيق لا يفهم إلا recitationId وdeepLink، فكان الضغط على
 * أكثر الإشعارات لا يفعل شيئاً. نشتقّ الرابط هنا مرّة واحدة فيسري على كل
 * مواضع الاستدعاء بلا تعديلها، ومن وضع deepLink صراحةً يبقى له.
 */
const deepLinkFor = (data = {}) => {
  if (data.deepLink) return data.deepLink;
  if (data.recitationId) return `/recitations/${data.recitationId}`;
  if (data.certificateId) return '/certificates';
  if (data.competitionId) return '/competitions';
  if (data.pressId) return '/press';
  if (data.behaviorId && data.studentId) return `/reports/student/${data.studentId}`;
  if (data.studentId) return `/reports/student/${data.studentId}`;
  if (data.groupId) return `/groups/${data.groupId}`;
  return null;
};

exports.deepLinkFor = deepLinkFor;

/**
 * Create an in-app notification and (best-effort) send a push notification.
 * Push failures never fail the calling operation.
 *
 * @param {Object} options
 * @param {ObjectId|ObjectId[]} options.recipient - one or more recipient user ids
 * @param {ObjectId} [options.sender]
 * @param {string} options.type - Notification type enum value
 * @param {string} options.title
 * @param {string} options.message
 * @param {Object} [options.data]
 * @param {ClientSession} [options.session] - optional mongoose session (transaction)
 * @param {number} [options.expiresInHours] - يختفي الإشعار بعدها من تلقائه
 */
exports.notify = async ({
  recipient, sender, type, title, message,
  data = {}, session = null, expiresInHours = null
}) => {
  const recipients = Array.isArray(recipient) ? recipient : [recipient];
  if (recipients.length === 0) return [];

  // وجهة الضغط — تُشتقّ مرّة واحدة فتصل مع الإشعار في التطبيق ومع الـpush
  const link = deepLinkFor(data);
  if (link) data = { ...data, deepLink: link };

  const expiresAt = expiresInHours
    ? new Date(Date.now() + expiresInHours * 60 * 60 * 1000)
    : null;

  const docs = recipients.map((r) => ({
    recipient: r,
    sender,
    type,
    title,
    message,
    data,
    expiresAt
  }));

  const notifications = await Notification.insertMany(docs, session ? { session } : {});

  // Push notifications are sent after the DB write, outside any transaction,
  // and must never throw into the caller.
  setImmediate(async () => {
    try {
      // نجلب اسم كل مستلم ومالك حسابه — إشعارات الملفات الفرعية تصل لجهاز المالك،
      // ونَسِم عنوان الإشعار باسم الملف كي يميّزه صاحب الهاتف (لأي ملف هو).
      const users = await User.find({ _id: { $in: recipients } })
        .select('name accountOwner');
      const ownerIds = [
        ...new Set(users.map((u) => (u.accountOwner || u._id).toString()))
      ];
      const owners = await User.find({ _id: { $in: ownerIds } }).select('fcmTokens');
      const tokenByOwner = Object.fromEntries(
        owners.map((o) => [o._id.toString(), o.fcmTokens || []])
      );

      const allInvalid = [];
      for (const u of users) {
        const ownerId = (u.accountOwner || u._id).toString();
        const tokens = tokenByOwner[ownerId] || [];
        if (tokens.length === 0) continue;
        // وسم باسم الملف فقط إن كان ملفاً فرعياً (وسم المالك بنفسه لا لزوم له)
        const tagged = u.accountOwner ? `${u.name} • ${title}` : title;
        const { invalidTokens } = await sendPush({
          tokens,
          title: tagged,
          body: message,
          data: { ...data, profileId: u._id.toString(), profileName: u.name }
        });
        allInvalid.push(...invalidTokens);
      }

      if (allInvalid.length > 0) {
        await User.updateMany(
          { fcmTokens: { $in: allInvalid } },
          { $pull: { fcmTokens: { $in: allInvalid } } }
        );
      }
    } catch (error) {
      logger.error('Error sending push for notification:', { error: error.message });
    }
  });

  return notifications;
};

/**
 * إرسال Push فقط لعدة مستلمين دون إنشاء سجلّات إشعارات (للمحادثات — خفيف).
 * يحلّ مالك كل حساب ويرسل لأجهزته، ويُنظّف الرموز غير الصالحة.
 */
exports.pushToRecipients = async (
  recipientIds,
  { title, body, data = {}, silent = false } = {}
) => {
  const ids = [...new Set((recipientIds || []).map((r) => r.toString()))];
  if (ids.length === 0) return;
  try {
    const users = await User.find({ _id: { $in: ids } }).select('name accountOwner');
    const ownerIds = [
      ...new Set(users.map((u) => (u.accountOwner || u._id).toString()))
    ];
    const owners = await User.find({ _id: { $in: ownerIds } }).select('fcmTokens');
    const tokenByOwner = Object.fromEntries(
      owners.map((o) => [o._id.toString(), o.fcmTokens || []])
    );

    const allInvalid = [];
    for (const u of users) {
      const ownerId = (u.accountOwner || u._id).toString();
      const tokens = tokenByOwner[ownerId] || [];
      if (tokens.length === 0) continue;
      const tagged = u.accountOwner ? `${u.name} • ${title}` : title;
      const { invalidTokens } = await sendPush({
        tokens,
        title: tagged,
        body,
        silent,
        data: { ...data, profileId: u._id.toString(), title: tagged, body }
      });
      allInvalid.push(...invalidTokens);
    }
    if (allInvalid.length > 0) {
      await User.updateMany(
        { fcmTokens: { $in: allInvalid } },
        { $pull: { fcmTokens: { $in: allInvalid } } }
      );
    }
  } catch (error) {
    logger.error('Error in pushToRecipients:', { error: error.message });
  }
};
