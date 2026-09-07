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
exports.sendPush = async ({ tokens, title, body, data = {}, silent = false }) => {
  const fcm = initFirebase();
  if (!fcm || !tokens || tokens.length === 0) {
    return { sent: 0, invalidTokens: [] };
  }

  try {
    // لا click_action: كان يُضاف ظنّاً أنه يوجّه الضغط إلى الراوتر، وهو
    // إرثٌ من واجهة FCM القديمة لا تقرؤه firebase_messaging الحديثة.
    // (وضرره في نظيره أدناه — انظر التعليق عند android.notification)
    const dataPayload = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, String(v)])
    );

    /**
     * **وحمولةُ FCM حدُّها أربعةُ كيلوبايت — وتجاوزُها يُبتلَع صامتاً.**
     *
     * فالرسالةُ تُرفَض كلُّها، والخطأُ يُسجَّل في `catch` أدناه ولا يبلغ
     * أحداً. وقد وقع هذا فعلاً: صورةُ مرسِلٍ بصيغة Data URI (حتى ثمانمئة
     * كيلوبايت) وُضعت في الحمولة، فكانت إشعاراتُ المحادثة تختفي عن كل
     * صاحب صورةٍ ولا يظهر لذلك أثر.
     *
     * فيُقاس الحجمُ قبل الإرسال: ما زاد يُسجَّل باسم حقله وتُحذَف الحقولُ
     * الكبيرة — ووصولُ إشعارٍ منقوصٍ خيرٌ من ألّا يصل شيء، وسطرٌ في
     * السجلّ خيرٌ من صمت.
     */
    const LIMIT = 3800; // دون الأربعة آلاف: للترويسات وبقيّة الرسالة
    let size = Object.entries(dataPayload)
      .reduce((n, [k, v]) => n + k.length + v.length, 0);
    if (size > LIMIT) {
      const big = Object.entries(dataPayload)
        .sort((a, b) => b[1].length - a[1].length);
      for (const [k, v] of big) {
        if (size <= LIMIT) break;
        logger.warn('FCM payload too large — dropping field', {
          field: k, length: v.length, size
        });
        delete dataPayload[k];
        size -= k.length + v.length;
      }
    }

    /**
     * `silent` = بياناتٌ محضة بلا `notification`.
     *
     * فحقلُ `notification` يجعل أندرويد يعرض الإشعارَ بنفسه سطراً
     * مسطَّحاً ولا تعمل شيفرةُ التطبيق أصلاً — وهو المطلوب في التذكير
     * والنتيجة والغياب: يصل أوثقَ ولا يحتاج بناءً على الجهاز.
     *
     * أمّا رسائلُ المحادثة فتحتاج أن يبنيها التطبيقُ بنفسه
     * (`MessagingStyle`: كلُّ رسالةٍ بصاحبها وصورتها، مجموعةً بمحادثتها،
     * وفيها أزرار) — ولا يكون ذلك إلا ببياناتٍ محضة تُوقظه.
     */
    const message = {
      tokens,
      // notification يجعل النظام يعرض الإشعار في الدرج تلقائياً حتى والتطبيق مغلق
      ...(silent ? {} : { notification: { title, body } }),
      // FCM data payload values must be strings
      data: dataPayload,
      android: {
        priority: 'high',
        // يوجّه إشعارات الخلفية/الدرج لقناة عالية الأهمية (تطابق قناة
        // التطبيق: sh5e_alerts_v2 — رُقّمت لأن أندرويد يُثبّت إعدادات
        // القناة عند إنشائها فلا يعود الصوت يُضاف لقناةٍ قائمة)
        //
        // ولا clickAction هنا: هو يضبط **فعل النيّة** التي يُطلقها أندرويد
        // عند الضغط. ولا نشاط في التطبيق يُعلن الفعل
        // FLUTTER_NOTIFICATION_CLICK، فكان أندرويد لا يجد له وجهةً —
        // يُسقط الإشعار بصمت ولا يفتح شيئاً. وبحذفه يعود الضغط إلى نيّة
        // الإقلاع الافتراضية، فتصل الرسالة إلى onMessageOpenedApp
        // وgetInitialMessage كما ينبغي.
        ...(silent ? {} : {
          notification: {
            channelId: 'sh5e_alerts_v2',
            sound: 'default',
            defaultSound: true,
            priority: 'high'
          }
        })
      },
      apns: {
        headers: {
          // 10 = أعلى أولوية لعرض الإشعار فوراً على iOS
          'apns-priority': '10'
        },
        payload: {
          /**
           * **وiOS يبقى له `alert` صريحٌ حتى في «الصامت».**
           *
           * فهو لا يبني إشعاراته على الجهاز كما يبنيها أندرويد: لا
           * `MessagingStyle` عنده ولا مجموعاتٍ تُبنى في الشيفرة. فلو
           * حُذف `alert` مع `notification` لم يرَ صاحبُ الآيفون رسائلَ
           * المحادثة أصلاً — والصمتُ إنّما قُصد به أندرويد وحده.
           *
           * ولا `content-available` معه: لا عملَ للتطبيق في خلفية iOS
           * هنا — بل المعالجُ الخلفيُّ يُعرض عن iOS عمداً كي لا تصل
           * الرسالةُ مرّتين. فإيقاظُه لا يزيد إلا استهلاكاً وحصاراً من
           * APNs.
           */
          aps: {
            sound: 'default',
            alert: { title, body },
            'mutable-content': 1
          }
        }
      }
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
