import 'package:logger/logger.dart';
import 'package:flutter/foundation.dart';

/// خدمة Logging مركزية للتطبيق
///
/// توفر طرق سهلة لتسجيل الأحداث والأخطاء
/// يتم تفعيل الـ logging فقط في وضع Debug

class AppLogger {
  static final Logger _logger = Logger(
    filter: ProductionFilter(), // تسجيل الأخطاء فقط في Production
    printer: PrettyPrinter(
      methodCount: 2, // عدد الـ methods في stack trace
      errorMethodCount: 8, // عدد الـ methods عند الأخطاء
      lineLength: 120, // طول السطر
      colors: true, // استخدام ألوان (في console)
      printEmojis: true, // استخدام emojis
      printTime: true, // طباعة الوقت
    ),
    output: ConsoleOutput(), // Output للـ console
  );

  /// تسجيل رسالة Debug
  static void debug(dynamic message, [dynamic error, StackTrace? stackTrace]) {
    if (kDebugMode) {
      _logger.d(message, error: error, stackTrace: stackTrace);
    }
  }

  /// تسجيل رسالة Info
  static void info(dynamic message, [dynamic error, StackTrace? stackTrace]) {
    _logger.i(message, error: error, stackTrace: stackTrace);
  }

  /// تسجيل رسالة Warning
  static void warning(dynamic message, [dynamic error, StackTrace? stackTrace]) {
    _logger.w(message, error: error, stackTrace: stackTrace);
  }

  /// تسجيل رسالة Error
  static void error(dynamic message, [dynamic error, StackTrace? stackTrace]) {
    _logger.e(message, error: error, stackTrace: stackTrace);

    // TODO: في Production، أرسل للـ crash reporting service
    // مثال: Sentry.captureException(error, stackTrace: stackTrace);
  }

  /// تسجيل رسالة Fatal (خطأ حرج)
  static void fatal(dynamic message, [dynamic error, StackTrace? stackTrace]) {
    _logger.f(message, error: error, stackTrace: stackTrace);

    // TODO: في Production، أرسل للـ crash reporting service
    // مثال: Sentry.captureException(error, stackTrace: stackTrace, level: SentryLevel.fatal);
  }
}

/// اختصارات سهلة للاستخدام
final logger = AppLogger();
