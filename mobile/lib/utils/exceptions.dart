/// استثناءات مخصصة لتطبيق شيخي
///
/// تستخدم لمعالجة الأخطاء بشكل أفضل وتوفير رسائل واضحة للمستخدم

/// استثناء عام للتطبيق
class AppException implements Exception {
  final String message;
  final String? code;
  final dynamic originalError;

  AppException(
    this.message, {
    this.code,
    this.originalError,
  });

  @override
  String toString() => message;
}

/// استثناء عدم وجود اتصال بالإنترنت
class NetworkException extends AppException {
  NetworkException([String? message])
      : super(
          message ?? 'لا يوجد اتصال بالإنترنت، يرجى التحقق من الاتصال',
          code: 'NETWORK_ERROR',
        );
}

/// استثناء فشل الاتصال بالخادم
class ServerException extends AppException {
  ServerException([String? message])
      : super(
          message ?? 'فشل الاتصال بالخادم، يرجى المحاولة لاحقاً',
          code: 'SERVER_ERROR',
        );
}

/// استثناء انتهاء مهلة الاتصال
class TimeoutException extends AppException {
  TimeoutException([String? message])
      : super(
          message ?? 'انتهت مهلة الاتصال، يرجى المحاولة مرة أخرى',
          code: 'TIMEOUT_ERROR',
        );
}

/// استثناء خطأ في تنسيق البيانات
class DataFormatException extends AppException {
  DataFormatException([String? message])
      : super(
          message ?? 'خطأ في تنسيق البيانات',
          code: 'FORMAT_ERROR',
        );
}

/// استثناء خطأ في المصادقة
class AuthException extends AppException {
  AuthException([String? message])
      : super(
          message ?? 'فشلت عملية المصادقة',
          code: 'AUTH_ERROR',
        );
}

/// استثناء انتهاء صلاحية الجلسة
class SessionExpiredException extends AuthException {
  SessionExpiredException([String? message])
      : super(message ?? 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مرة أخرى');
}

/// استثناء عدم وجود صلاحية
class UnauthorizedException extends AuthException {
  UnauthorizedException([String? message])
      : super(message ?? 'غير مصرح لك بالوصول إلى هذا المحتوى');
}

/// استثناء بيانات غير صالحة
class ValidationException extends AppException {
  final Map<String, String>? errors;

  ValidationException(String message, {this.errors})
      : super(message, code: 'VALIDATION_ERROR');
}

/// استثناء المورد غير موجود
class NotFoundException extends AppException {
  NotFoundException([String? message])
      : super(
          message ?? 'المورد المطلوب غير موجود',
          code: 'NOT_FOUND',
        );
}

/// استثناء خطأ غير متوقع
class UnexpectedException extends AppException {
  UnexpectedException([String? message, dynamic originalError])
      : super(
          message ?? 'حدث خطأ غير متوقع',
          code: 'UNEXPECTED_ERROR',
          originalError: originalError,
        );
}

/// استثناء تجاوز حد الطلبات
class RateLimitException extends AppException {
  RateLimitException([String? message])
      : super(
          message ?? 'تم تجاوز عدد الطلبات المسموحة، يرجى المحاولة لاحقاً',
          code: 'RATE_LIMIT',
        );
}
