import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../services/secure_storage_service.dart';
import '../models/user_model.dart';
import '../utils/exceptions.dart';

/// Provider للمصادقة والتوثيق
///
/// يدير:
/// - تسجيل الدخول والخروج
/// - طلب والتحقق من OTP
/// - حالة المستخدم الحالي
/// - Refresh Token تلقائياً
class AuthProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();
  final SecureStorageService _secureStorage = SecureStorageService();

  User? _user;
  bool _isLoading = false;
  String? _error;

  User? get user => _user;
  bool get isLoading => _isLoading;
  String? get error => _error;
  bool get isAuthenticated => _user != null;

  /// طلب OTP لرقم الهاتف
  ///
  /// [phoneNumber]: رقم الهاتف بصيغة E.164 (مثال: +966501234567)
  /// Returns: `true` إذا تم إرسال OTP بنجاح
  Future<bool> requestOTP(String phoneNumber) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.post('/auth/request-otp', {
        'phoneNumber': phoneNumber,
      });

      _isLoading = false;
      notifyListeners();

      return response['success'] == true;
    } on AppException catch (e) {
      _error = e.message;
      _isLoading = false;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ غير متوقع';
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  /// التحقق من OTP وتسجيل الدخول/التسجيل
  ///
  /// [phoneNumber]: رقم الهاتف
  /// [otp]: رمز التحقق المرسل عبر SMS
  /// [name]: الاسم (مطلوب للتسجيل الجديد فقط)
  /// [instituteInviteCode]: رمز دعوة الدار (اختياري)
  /// Returns: `true` إذا نجحت العملية
  Future<bool> verifyOTP({
    required String phoneNumber,
    required String otp,
    String? name,
    String? instituteInviteCode,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final data = {
        'phoneNumber': phoneNumber,
        'otp': otp,
      };

      if (name != null) data['name'] = name;
      if (instituteInviteCode != null) {
        data['instituteInviteCode'] = instituteInviteCode;
      }

      final response = await _apiService.post('/auth/verify-otp', data);

      if (response['success'] == true) {
        final accessToken = response['data']['accessToken'];
        final refreshToken = response['data']['refreshToken'];
        final userData = response['data']['user'];

        // حفظ الـ tokens بشكل آمن
        await _apiService.saveTokens(
          accessToken: accessToken,
          refreshToken: refreshToken,
          userId: userData['id'],
        );

        _user = User.fromJson(userData);

        _isLoading = false;
        notifyListeners();
        return true;
      }

      _isLoading = false;
      notifyListeners();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _isLoading = false;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في التحقق من الرمز';
      _isLoading = false;
      notifyListeners();
      return false;
    }
  }

  /// الحصول على بيانات المستخدم الحالي
  Future<void> getCurrentUser() async {
    _isLoading = true;
    notifyListeners();

    try {
      final response = await _apiService.get('/auth/me', requiresAuth: true);

      if (response['success'] == true) {
        _user = User.fromJson(response['data']);
      }

      _isLoading = false;
      notifyListeners();
    } on SessionExpiredException {
      // انتهت الجلسة - تسجيل خروج تلقائي
      await logout();
    } on AppException catch (e) {
      _error = e.message;
      _isLoading = false;
      notifyListeners();
    } catch (e) {
      _error = 'حدث خطأ في جلب بيانات المستخدم';
      _isLoading = false;
      notifyListeners();
    }
  }

  /// تسجيل الخروج
  Future<void> logout() async {
    try {
      // الحصول على refresh token لإلغائه
      final refreshToken = await _apiService.getRefreshToken();

      if (refreshToken != null) {
        // إلغاء الـ refresh token في الخادم
        await _apiService.post(
          '/auth/logout',
          {'refreshToken': refreshToken},
          requiresAuth: true,
        );
      }
    } catch (e) {
      // تجاهل الأخطاء في logout - سنقوم بحذف البيانات محلياً على أي حال
    } finally {
      // حذف جميع البيانات المحلية
      await _apiService.clearTokens();
      _user = null;
      _error = null;
      notifyListeners();
    }
  }

  /// التحقق من وجود جلسة نشطة
  Future<bool> checkAuth() async {
    try {
      final hasAuth = await _secureStorage.hasValidAuth();
      if (hasAuth) {
        await getCurrentUser();
        return _user != null;
      }
      return false;
    } catch (e) {
      return false;
    }
  }

  /// مسح رسالة الخطأ
  void clearError() {
    _error = null;
    notifyListeners();
  }
}
