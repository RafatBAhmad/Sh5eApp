import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

import 'api_service.dart';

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

  /// دالة تُستدعى عند الضغط على إشعار (يضبطها الـ router)
  void Function(Map<String, dynamic> data)? onNotificationTap;

  /// تهيئة Firebase وFCM — تُستدعى مرة واحدة عند إقلاع التطبيق
  Future<void> init() async {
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

      // طلب إذن الإشعارات (iOS + Android 13+)
      await messaging.requestPermission(alert: true, badge: true, sound: true);

      // إعداد الإشعارات المحلية لعرض إشعارات foreground
      const androidSettings =
          AndroidInitializationSettings('@mipmap/ic_launcher');
      const iosSettings = DarwinInitializationSettings();
      await _localNotifications.initialize(
        const InitializationSettings(
            android: androidSettings, iOS: iosSettings),
        onDidReceiveNotificationResponse: (response) {
          // no payload routing for local notifications yet
        },
      );

      const channel = AndroidNotificationChannel(
        'sh5e_default',
        'إشعارات شيخي',
        description: 'إشعارات مواعيد التسميع والنتائج والشهادات',
        importance: Importance.high,
      );
      await _localNotifications
          .resolvePlatformSpecificImplementation<
              AndroidFlutterLocalNotificationsPlugin>()
          ?.createNotificationChannel(channel);

      // إشعارات foreground: نعرضها كإشعار محلي
      FirebaseMessaging.onMessage.listen((RemoteMessage message) {
        final notification = message.notification;
        if (notification != null) {
          _localNotifications.show(
            notification.hashCode,
            notification.title,
            notification.body,
            const NotificationDetails(
              android: AndroidNotificationDetails(
                'sh5e_default',
                'إشعارات شيخي',
                importance: Importance.high,
                priority: Priority.high,
              ),
              iOS: DarwinNotificationDetails(),
            ),
          );
        }
      });

      // الضغط على إشعار والتطبيق في الخلفية
      FirebaseMessaging.onMessageOpenedApp.listen((RemoteMessage message) {
        onNotificationTap?.call(message.data);
      });

      _initialized = true;
      if (kDebugMode) debugPrint('✅ Push notifications initialized');
    } catch (e) {
      if (kDebugMode) debugPrint('❌ Push notification setup failed: $e');
    }
  }

  /// تسجيل token الجهاز في الخادم بعد تسجيل الدخول
  Future<void> registerDeviceToken() async {
    if (!_initialized) return;
    try {
      final token = await FirebaseMessaging.instance.getToken();
      if (token != null) {
        await ApiService().post(
          '/auth/fcm-token',
          {'fcmToken': token},
          requiresAuth: true,
        );
        if (kDebugMode) debugPrint('✅ FCM token registered');
      }

      // تحديث الـ token تلقائياً عند تغيّره
      FirebaseMessaging.instance.onTokenRefresh.listen((newToken) {
        ApiService().post(
          '/auth/fcm-token',
          {'fcmToken': newToken},
          requiresAuth: true,
        );
      });
    } catch (e) {
      if (kDebugMode) debugPrint('❌ Failed to register FCM token: $e');
    }
  }

  /// الحصول على token الحالي (لإرساله مع logout)
  Future<String?> getToken() async {
    if (!_initialized) return null;
    try {
      return await FirebaseMessaging.instance.getToken();
    } catch (_) {
      return null;
    }
  }
}
