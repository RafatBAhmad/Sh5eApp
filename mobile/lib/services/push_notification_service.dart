import 'dart:convert';
import 'dart:io' show Platform;

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'api_service.dart';
import 'chat_notifications.dart';
import 'chat_service.dart';

/// معالج رسائل الخلفية/الإغلاق — يجب أن يكون دالة عليا (top-level).
///
/// وبقيّةُ التنبيهات يعرضها النظامُ بنفسه من حقل `notification`. أمّا
/// **رسائلُ المحادثة** فتصل بياناتٍ محضة عمداً (انظر `push.js`) كي
/// يبنيها التطبيقُ هنا `MessagingStyle`: كلُّ رسالةٍ بصاحبها، مجموعةً
/// بمحادثتها، وفيها أزرارُها. ولا يعرضها النظامُ إن لم نعرضها نحن.
///
/// **وهذا لأندرويد وحده.**
///
/// فiOS يبقى له `alert` صريحٌ في حمولة APNs (لا يبني إشعاراته على
/// الجهاز كما يبني أندرويد)، فالنظامُ يعرضه بنفسه. فلو بنينا له إشعاراً
/// هنا أيضاً لَوصلت الرسالةُ الواحدة **مرّتين**: مرّةً من APNs ومرّةً
/// منّا. ولا `MessagingStyle` في iOS أصلاً، فالثانيةُ لا تزيده حسناً.
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    await Firebase.initializeApp();
  } catch (_) {}
  if (!Platform.isAndroid) return;
  try {
    final data = Map<String, dynamic>.from(message.data);
    if (!ChatNotifications.isChatPush(data)) return;
    final plugin = FlutterLocalNotificationsPlugin();
    // العزلةُ الخلفية جديدة: لا تُهيّأ فيها الحزمةُ ولا تُنشأ قناتُها
    // بما مضى في التطبيق — فتُهيّأ هنا من جديد
    await plugin.initialize(const InitializationSettings(
      android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      iOS: DarwinInitializationSettings(),
    ));
    await ChatNotifications.show(plugin, data);
  } catch (_) {}
}

/// الردُّ على أزرار الإشعار والتطبيقُ مغلق — دالةٌ عليا كذلك.
///
/// و«تمييز كمقروءة» و«كتم» يقعان بلا فتح التطبيق: هما أكثرُ ما يُفعَل
/// بإشعار المحادثة، ومن اضطُرّ إلى فتح التطبيق ليصرفَ إشعاراً لم يُصرَف
/// له شيء.
@pragma('vm:entry-point')
Future<void> notificationActionHandler(NotificationResponse response) async {
  final id = response.actionId;
  if (id != 'chat_read' && id != 'chat_mute') return;
  try {
    final data = jsonDecode(response.payload ?? '{}') as Map<String, dynamic>;
    final chatId = '${data['chatId'] ?? ''}';
    if (chatId.isEmpty) return;
    final plugin = FlutterLocalNotificationsPlugin();
    // ويُنتظَر الكتبُ إلى آخره: العزلةُ تُطوى بعد الدالّة، فما لم يُنتظَر
    // قد لا يبلغ القرصَ — فيُكتم الحوارُ في الظاهر ويعود إشعارُه غداً
    if (id == 'chat_mute') await ChatNotifications.setMuted(chatId, true);
    // **و«مقروءة» تعني مقروءةً عند الخادم لا في الدرج وحده.** والعزلةُ
    // هنا بلا Firebase ولا جلسة، فتُقيَّد النيّةُ على القرص وتُنفّذها
    // جلسةُ المحادثات عند قيامها — وإلّا صُرف الإشعارُ وبقيت المحادثة
    // غيرَ مقروءةٍ كما تركها، على خلاف ما قال الزرّ.
    if (id == 'chat_read') await ChatNotifications.markReadLater(chatId);
    await ChatNotifications.clear(plugin, chatId);
  } catch (_) {}
}

/// خدمة الإشعارات الفورية (FCM + إشعارات محلية)
///
/// تعمل بشكل آمن حتى بدون إعداد Firebase:
/// إذا لم يوجد google-services.json / GoogleService-Info.plist
/// تفشل التهيئة بهدوء ويستمر التطبيق بدون إشعارات فورية.
class PushNotificationService {
  static final PushNotificationService _instance =
      PushNotificationService._internal();
  factory PushNotificationService() => _instance;
  PushNotificationService._internal();

  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();

  bool _initialized = false;
  bool get isEnabled => _initialized;

  /// تُحفظ عملية التهيئة كي تُنتظر مرة واحدة فقط (التهيئة مؤجَّلة بعد أول
  /// إطار، فقد يسبقها تسجيل الدخول — عندها ننتظرها بدل تخطّي تسجيل الرمز).
  Future<void>? _initFuture;

  /// دالة تُستدعى عند الضغط على إشعار (يضبطها الـ router)
  void Function(Map<String, dynamic> data)? onNotificationTap;

  /// معرّف المحادثة المفتوحة أمام المستخدم الآن (تضبطه شاشة المحادثة).
  ///
  /// رسالةٌ تصل وأنت تقرؤها في الشاشة نفسها لا تحتاج إشعاراً — كان
  /// يُعرض فوق المحادثة ويصوّت، ثم يبقى في الدرج بعد قراءتها.
  String? activeChatId;

  /// معرّف المحادثة في وجهة الإشعار — من `/chat/<id>` أو من chatId
  static String? chatIdOf(Map<String, dynamic> data) {
    final link = data['deepLink']?.toString() ?? '';
    if (link.startsWith('/chat/')) {
      final id = link.substring('/chat/'.length);
      if (id.isNotEmpty && !id.contains('/')) return id;
    }
    final direct = data['chatId']?.toString();
    return (direct == null || direct.isEmpty) ? null : direct;
  }

  /// تهيئة Firebase وFCM — آمنة للاستدعاء أكثر من مرة (تُنفَّذ مرة واحدة)
  Future<void> init() => _initFuture ??= _doInit();

  Future<void>? _localFuture;

  /// **تهيئةُ حزمة الإشعارات المحلّية وحدها — بلا Firebase.**
  ///
  /// وهي هنا لا في كلّ خدمة، لأنّ `FlutterLocalNotificationsPlugin()`
  /// كائنٌ واحدٌ في التطبيق كلّه: من ناداها ثانيةً بمعالِجات فارغة محا
  /// معالِجاتِ الأولى — فتضيع أزرارُ «مقروءة» و«كتم» وتضيع وجهةُ الضغط.
  /// فتُجمَع هنا مرّةً بمعالِجاتها، وتُنادى ممّن احتاجها.
  ///
  /// ويحتاجها من لا Firebase له: مواقيتُ الأذكار تعمل لمن لم يسجّل
  /// دخولاً أصلاً (انظر `DhikrReminders`).
  Future<void> initLocalOnly() => _localFuture ??= _doInitLocal();

  Future<void> _doInitLocal() async {
    const androidSettings =
        AndroidInitializationSettings('@mipmap/ic_launcher');
    const iosSettings = DarwinInitializationSettings();
    await _localNotifications.initialize(
      const InitializationSettings(android: androidSettings, iOS: iosSettings),
      onDidReceiveNotificationResponse: (response) {
        // زرٌّ من أزرار الإشعار: يُصرَف في مكانه ولا يفتح شيئاً
        final action = response.actionId;
        if (action == 'chat_read' || action == 'chat_mute') {
          // والتطبيقُ قائمٌ هنا وجلسةُ المحادثات معه، فلا تُؤجَّل
          // القراءةُ إلى الإقلاع القادم: يُقيّدها المعالجُ ثم تُنفَّذ
          // من فورها. وترتيبُهما لازم — ولذلك تُنتظَر
          notificationActionHandler(response)
              .then((_) => ChatService.instance.flushPendingReads());
          return;
        }
        // الضغط على إشعار محلي (foreground) — نمرر البيانات للراوتر
        final payload = response.payload;
        if (payload != null && payload.isNotEmpty) {
          try {
            final data = jsonDecode(payload) as Map<String, dynamic>;
            onNotificationTap?.call(data);
          } catch (_) {}
        }
      },
      // وضغطةُ الزرّ والتطبيقُ مغلق تصل إلى عزلةٍ أخرى، فتلزمها دالّةٌ
      // عليا موسومةٌ بـ`vm:entry-point` — وبلا هذا يُفتح التطبيق كلُّه
      // لأجل «تمييز كمقروءة»
      onDidReceiveBackgroundNotificationResponse: notificationActionHandler,
    );
  }

  Future<void> _doInit() async {
    try {
      await Firebase.initializeApp();
    } catch (e) {
      if (kDebugMode) {
        debugPrint('ℹ️ Firebase غير مهيأ (أضف google-services.json لتفعيل الإشعارات): $e');
      }
      return;
    }

    try {
      final messaging = FirebaseMessaging.instance;

      // طلب إذن الإشعارات (iOS + Android 13+).
      // ونقرأ الجواب: المنع على iOS يمنع رمز APNs، فيُقال «لا تصل
      // الإشعارات» والسبب إذنٌ رُفض لا عطبٌ في الخادم
      final settings =
          await messaging.requestPermission(alert: true, badge: true, sound: true);
      if (kDebugMode &&
          settings.authorizationStatus == AuthorizationStatus.denied) {
        debugPrint('⚠️ إذن الإشعارات مرفوض — لا إشعارات لهذا الجهاز');
      }

      // إعداد الإشعارات المحلية لعرض إشعارات foreground
      await initLocalOnly();

      // معرّف القناة مُرقَّم عمداً: أندرويد يُثبّت إعدادات القناة عند أول
      // إنشاء ولا يقبل تعديلها بعدها، فمن ثبتت عنده القناة القديمة بلا
      // صوت يبقى بلا صوت مهما غيّرنا. القناة الجديدة تصل إليه بصوتها.
      const channel = AndroidNotificationChannel(
        'sh5e_alerts_v2',
        'تنبيهات شيخي',
        description: 'مواعيد الحلقات والتسميع والنتائج والرسائل',
        importance: Importance.max,
        playSound: true,
        enableVibration: true,
      );
      // وقناةُ المحادثات مفصولةٌ عنها: صاحبُها يكتم رسائلَه ويُبقي تذكيرَ
      // حلقته، أو العكس — والقناةُ الواحدة تُلزمه بهما معاً
      const chatChannel = AndroidNotificationChannel(
        ChatNotifications.channelId,
        ChatNotifications.channelName,
        description: 'رسائل المحادثات — لكل محادثةٍ إشعارُها',
        importance: Importance.max,
        playSound: true,
        enableVibration: true,
      );
      final android = _localNotifications
          .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin>();
      await android?.createNotificationChannel(channel);
      await android?.createNotificationChannel(chatChannel);

      // تسجيل معالج رسائل الخلفية/الإغلاق (يجب أن يكون top-level)
      FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);

      // إشعارات foreground: نعرضها كإشعار محلي مع تمرير البيانات كـ payload
      FirebaseMessaging.onMessage.listen((RemoteMessage message) {
        final data = Map<String, dynamic>.from(message.data);
        // رسالة المحادثة المفتوحة الآن: يراها صاحبها في مكانها، فلا
        // يُعرض لها إشعار — وما سبق عرضه لها يُمحى من الدرج
        final chat = chatIdOf(data);
        if (chat != null && chat == activeChatId) {
          clearChat(chat);
          return;
        }
        // ورسالةُ المحادثة تُبنى بنمطها لا سطراً مسطَّحاً.
        //
        // وهنا يستوي النظامان: iOS لا يعرض شيئاً والتطبيقُ في المقدّمة
        // (لم يُضبَط `setForegroundNotificationPresentationOptions`)،
        // فالبناءُ هنا هو الذي يُري الرسالة ولا يُكرّرها. وإنّما يفترقان
        // في الخلفية — انظر `firebaseMessagingBackgroundHandler`.
        if (ChatNotifications.isChatPush(data)) {
          ChatNotifications.show(_localNotifications, data);
          return;
        }
        final notification = message.notification;
        // نحاول عرض العنوان/النص من notification أو من data كخطة بديلة
        final title = notification?.title ?? message.data['title'] as String?;
        final body = notification?.body ?? message.data['body'] as String?;
        if (title != null || body != null) {
          _localNotifications.show(
            message.hashCode,
            title,
            body,
            const NotificationDetails(
              android: AndroidNotificationDetails(
                'sh5e_alerts_v2',
                'تنبيهات شيخي',
                channelDescription:
                    'مواعيد الحلقات والتسميع والنتائج والرسائل',
                importance: Importance.max,
                priority: Priority.high,
                playSound: true,
                enableVibration: true,
                icon: '@mipmap/ic_launcher',
              ),
              iOS: DarwinNotificationDetails(
                presentAlert: true,
                presentBadge: true,
                presentSound: true,
              ),
            ),
            payload: jsonEncode(message.data),
          );
        }
      });

      // الضغط على إشعار والتطبيق في الخلفية
      FirebaseMessaging.onMessageOpenedApp.listen((RemoteMessage message) {
        onNotificationTap?.call(message.data);
      });

      // التطبيق كان مغلقاً تماماً وفُتح عبر الضغط على إشعار
      final initialMessage = await messaging.getInitialMessage();
      if (initialMessage != null) {
        // نؤخّر التنقّل قليلاً حتى يجهز الراوتر
        Future.delayed(const Duration(milliseconds: 700), () {
          onNotificationTap?.call(initialMessage.data);
        });
      }

      // وإشعارٌ **محلّي** عُرض والتطبيق مفتوح ثم قُتلت العملية قبل الضغط
      // عليه: ضغطته لا تصل إلى onDidReceiveNotificationResponse — تُقرأ
      // من تفاصيل الإقلاع وحدها. وبلا هذا كان يفتح التطبيق بلا وجهة.
      final launch = await _localNotifications.getNotificationAppLaunchDetails();
      final payload = launch?.notificationResponse?.payload;
      if (launch?.didNotificationLaunchApp == true &&
          payload != null &&
          payload.isNotEmpty) {
        Future.delayed(const Duration(milliseconds: 700), () {
          try {
            onNotificationTap?.call(
                jsonDecode(payload) as Map<String, dynamic>);
          } catch (_) {}
        });
      }

      _initialized = true;
      if (kDebugMode) debugPrint('✅ Push notifications initialized');
    } catch (e) {
      if (kDebugMode) debugPrint('❌ Push notification setup failed: $e');
    }
  }


  /// إزالة إشعارات الدرج كلِّها — عند الخروج وتبديل الملفّ.
  ///
  /// كانت تبقى معلّقة بعد قراءتها داخل التطبيق، فيراها المستخدم مرة بعد
  /// مرة ويظنّها إشعاراً جديداً.
  Future<void> clearTray() async {
    try {
      // التهيئة مؤجَّلة بعد أول إطار، وقد تُفتح المحادثة قبل تمامها —
      // وإلغاءٌ قبل تهيئة الحزمة لا يبلغ الدرج
      await init();
      await ChatNotifications.clearAll(_localNotifications);
    } catch (_) {}
  }

  /// **إزالةُ إشعار محادثةٍ بعينها** — وهي المقصودة عند فتحها.
  ///
  /// وكان فتحُ محادثةٍ يمحو الدرجَ كلَّه (`cancelAll`): يُصرَف معها تذكيرُ
  /// الحلقة ونتيجةُ التسميع ورسائلُ المحادثات الأخرى — لم يقرأها صاحبُها
  /// ولن يعود إليها. ولم يظهر ذلك حين كان لكل رسالةٍ إشعارُها العشوائي،
  /// إذ لم يكن ثَمَّ ما يُصرَف انتقاءً.
  Future<void> clearChat(String chatId) async {
    try {
      await init();
      await ChatNotifications.clear(_localNotifications, chatId);
    } catch (_) {}
  }

  /// هل رُكِّب مستمع تجديد الرمز؟ — لا يُركَّب مرّتين فيُرسل الرمز مرّتين
  bool _refreshHooked = false;

  Future<void> _sendToken(String token) async {
    await ApiService().post(
      '/auth/fcm-token',
      {'fcmToken': token},
      requiresAuth: true,
    );
  }

  /// انتظار رمز APNs — على iOS وحده.
  ///
  /// آبل تمنح رمزها بعد الإقلاع بلحظات، وقبل وصوله يردّ `getToken()`
  /// خطأً أو فراغاً. فكان الرمز لا يُطلب إلا مرّةً واحدة عند الدخول،
  /// فيسقط الطلب صامتاً ولا يصل الخادمَ رمزُ الآيفون أصلاً — ثم يُقال
  /// «الإشعارات تصل أندرويد ولا تصل آيفون».
  Future<bool> _awaitApnsToken() async {
    if (kIsWeb || !Platform.isIOS) return true;
    for (var i = 0; i < 12; i++) {
      try {
        final apns = await FirebaseMessaging.instance.getAPNSToken();
        if (apns != null) return true;
      } catch (_) {
        // ما زال يُسجَّل — نُعيد المحاولة
      }
      await Future.delayed(const Duration(milliseconds: 500));
    }
    if (kDebugMode) {
      debugPrint('⚠️ لم يصل رمز APNs — تحقّق من الإذن ومن مفتاح APNs في Firebase');
    }
    return false;
  }

  /// **هل منحت آبلُ هذا الجهازَ رمزَ APNs؟** — على iOS وحده.
  ///
  /// وهذه أوثقُ علامةٍ في السلسلة كلِّها، وأقلُّها ظهوراً. فرمزُ APNs لا
  /// يصدر إلّا إذا حملت الحزمةُ استحقاقَ `aps-environment` **وأجازه ملفُّ
  /// التزويد** — أي أنّ خاصيّة Push Notifications مفعَّلةٌ في معرّف
  /// التطبيق عند آبل، وأنّ الملفَّ وُلِّد بعد تفعيلها.
  ///
  /// فإن لم يُجزها الملفُّ فشل `registerForRemoteNotifications` صامتاً:
  /// لا خطأ، ولا رمز، ولا إشعارَ أبداً — والإذنُ ممنوح والإعداداتُ
  /// سليمةٌ كلُّها، فيُظنّ العطبُ في الخادم وهو في التوقيع.
  ///
  /// و`null` تعني «لم يصدر»، و`''` تعني أنّ هذا ليس iOS فلا شأنَ له.
  Future<String?> apnsToken() async {
    if (kIsWeb || !Platform.isIOS) return '';
    try {
      await init();
      return await FirebaseMessaging.instance.getAPNSToken();
    } catch (_) {
      return null;
    }
  }

  /// تسجيل token الجهاز في الخادم بعد تسجيل الدخول
  Future<void> registerDeviceToken() async {
    // ننتظر التهيئة المؤجَّلة إن كانت جارية (أو نبدأها) قبل قراءة الرمز
    await init();
    if (!_initialized) return;

    // المستمع **أوّلاً**: كان يُركَّب بعد `getToken()` وفي `try` واحدة،
    // فإن تعثّر الطلب لم يُركَّب أصلاً — فلا يصل الخادمَ رمزٌ لا الآن
    // ولا حين يصدر بعد ثوانٍ. وتركيبه أوّلاً يجعل التعثّر مؤقّتاً لا
    // نهائياً.
    if (!_refreshHooked) {
      _refreshHooked = true;
      FirebaseMessaging.instance.onTokenRefresh.listen((newToken) {
        _sendToken(newToken).catchError((_) {});
      });
    }

    try {
      // iOS: لا رمز لـFCM قبل رمز APNs
      await _awaitApnsToken();

      final token = await FirebaseMessaging.instance.getToken();
      if (token != null) {
        await _sendToken(token);
        if (kDebugMode) debugPrint('✅ FCM token registered');
      } else if (kDebugMode) {
        debugPrint('⚠️ لا رمز FCM بعد — سيُرسل عند صدوره');
      }
    } catch (e) {
      if (kDebugMode) debugPrint('❌ Failed to register FCM token: $e');
    }
  }

  /// الحصول على token الحالي (لإرساله مع logout)
  Future<String?> getToken() async {
    await init();
    if (!_initialized) return null;
    try {
      return await FirebaseMessaging.instance.getToken();
    } catch (_) {
      return null;
    }
  }
}
