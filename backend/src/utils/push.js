const logger = require('./logger');

/**
 * Firebase Cloud Messaging (push notifications).
 *
 * Enabled only when Firebase credentials are configured via one of:
 *  - FIREBASE_SERVICE_ACCOUNT_JSON : the service account JSON as a string
 *  - GOOGLE_APPLICATION_CREDENTIALS: path to the service account file
 *
 * Without credentials the module degrades gracefully to a no-op, so the
 * API works in development and in deployments without Firebase.
 */
let messaging = null;

const initFirebase = () => {
  if (messaging) return messaging;

  const hasJson = !!process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const hasFile = !!process.env.GOOGLE_APPLICATION_CREDENTIALS;

  if (!hasJson && !hasFile) {
    return null;
  }

  try {
    // Lazy require so the dependency is only loaded when configured
    const admin = require('firebase-admin');

    if (!admin.apps.length) {
      if (hasJson) {
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
        admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
      } else {
        admin.initializeApp({ credential: admin.credential.applicationDefault() });
      }
    }

    messaging = admin.messaging();
    logger.info('Firebase Cloud Messaging initialized');
    return messaging;
  } catch (error) {
    logger.error('Failed to initialize Firebase Admin SDK:', { error: error.message });
    return null;
  }
};

/**
 * Send a push notification to a list of device tokens.
 * Returns the list of invalid tokens so the caller can prune them.
 */
exports.sendPush = async ({ tokens, title, body, data = {} }) => {
  const fcm = initFirebase();
  if (!fcm || !tokens || tokens.length === 0) {
    return { sent: 0, invalidTokens: [] };
  }

  try {
    const message = {
      tokens,
      notification: { title, body },
      // FCM data payload values must be strings
      data: Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, String(v)])
      ),
      android: {
        priority: 'high',
        // يوجّه إشعارات الخلفية/الدرج لقناة عالية الأهمية (تطابق قناة التطبيق)
        notification: { channelId: 'sh5e_default', sound: 'default' }
      },
      apns: { payload: { aps: { sound: 'default' } } }
    };

    const response = await fcm.sendEachForMulticast(message);

    const invalidTokens = [];
    response.responses.forEach((res, idx) => {
      if (!res.success) {
        const code = res.error && res.error.code;
        if (code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token' ||
            code === 'messaging/invalid-argument') {
          invalidTokens.push(tokens[idx]);
        }
      }
    });

    return { sent: response.successCount, invalidTokens };
  } catch (error) {
    logger.error('Error sending push notification:', { error: error.message });
    return { sent: 0, invalidTokens: [] };
  }
};
