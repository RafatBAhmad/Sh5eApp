const Notification = require('../models/Notification');
const User = require('../models/User');
const logger = require('./logger');
const { sendPush } = require('./push');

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
 */
exports.notify = async ({ recipient, sender, type, title, message, data = {}, session = null }) => {
  const recipients = Array.isArray(recipient) ? recipient : [recipient];
  if (recipients.length === 0) return [];

  const docs = recipients.map((r) => ({
    recipient: r,
    sender,
    type,
    title,
    message,
    data
  }));

  const notifications = await Notification.insertMany(docs, session ? { session } : {});

  // Push notifications are sent after the DB write, outside any transaction,
  // and must never throw into the caller.
  setImmediate(async () => {
    try {
      // إشعارات الملفات الفرعية تصل لجهاز مالك الحساب — نجمع رموز أجهزة الملّاك
      const users = await User.find({ _id: { $in: recipients } })
        .select('fcmTokens accountOwner');
      const ownerIds = [
        ...new Set(users.map((u) => (u.accountOwner || u._id).toString()))
      ];
      const owners = await User.find({ _id: { $in: ownerIds } }).select('fcmTokens');
      const tokens = owners.flatMap((o) => o.fcmTokens || []);
      if (tokens.length === 0) return;

      const { invalidTokens } = await sendPush({ tokens, title, body: message, data });

      if (invalidTokens.length > 0) {
        await User.updateMany(
          { fcmTokens: { $in: invalidTokens } },
          { $pull: { fcmTokens: { $in: invalidTokens } } }
        );
      }
    } catch (error) {
      logger.error('Error sending push for notification:', { error: error.message });
    }
  });

  return notifications;
};
