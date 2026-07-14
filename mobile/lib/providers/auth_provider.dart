import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../services/secure_storage_service.dart';
import '../services/push_notification_service.dart';
import '../models/user_model.dart';
import '../utils/exceptions.dart';

/// Provider للمصادقة والتوثيق
///
/// يدير:
/// - تسجيل الدخول بالهاتف + OTP والخروج
/// - حالة المستخدم الحالي وonboarding (إنشاء/انضمام دار)
/// - تسجيل جهاز FCM بعد الدخول
class AuthProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();
  final SecureStorageService _secureStorage = SecureStorageService();

  User? _user;
  bool _isLoading = false;
  bool _initialized = false;
  String? _error;

  User? get user => _user;
  bool get isLoading => _isLoading;
  bool get initialized => _initialized;
  String? get error => _error;
  bool get isAuthenticated => _user != null;
  bool get needsOnboarding => _user?.needsOnboarding ?? false;

  void _setLoading(bool value) {
    _isLoading = value;
    notifyListeners();
  }

  /// طلب OTP لرقم الهاتف (بصيغة E.164 مثل +966501234567)
  Future<bool> requestOTP(String phoneNumber) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.post('/auth/request-otp', {
        'phoneNumber': phoneNumber,
      });

      _setLoading(false);
      return response['success'] == true;
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ غير متوقع';
      _setLoading(false);
      return false;
    }
  }

  /// التحقق من OTP وتسجيل الدخول/التسجيل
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
      final data = <String, dynamic>{
        'phoneNumber': phoneNumber,
        'otp': otp,
      };

      if (name != null && name.isNotEmpty) data['name'] = name;
      if (instituteInviteCode != null && instituteInviteCode.isNotEmpty) {
        data['instituteInviteCode'] = instituteInviteCode;
      }

      final response = await _apiService.post('/auth/verify-otp', data);

      if (response['success'] == true) {
        final accessToken = response['data']['accessToken'];
        final refreshToken = response['data']['refreshToken'];
        final userData = response['data']['user'];

        await _apiService.saveTokens(
          accessToken: accessToken,
          refreshToken: refreshToken,
          userId: userData['id'],
        );

        _user = User.fromJson(userData);

        // تسجيل الجهاز للإشعارات الفورية (لا يفشل الدخول عند تعذّره)
        PushNotificationService().registerDeviceToken();

        _setLoading(false);
        return true;
      }

      _setLoading(false);
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ في التحقق من الرمز';
      _setLoading(false);
      return false;
    }
  }

  /// إنشاء دار جديدة (يصبح المستخدم مديرها)
  Future<bool> createInstitute({
    required String name,
    String? description,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.post(
        '/institutes',
        {
          'name': name,
          if (description != null && description.isNotEmpty)
            'description': description,
        },
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }

      _setLoading(false);
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ في إنشاء الدار';
      _setLoading(false);
      return false;
    }
  }

  /// الانضمام لدار برمز الدعوة
  Future<bool> joinInstitute(String inviteCode) async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.post(
        '/institutes/join',
        {'inviteCode': inviteCode},
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }

      _setLoading(false);
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ في الانضمام للدار';
      _setLoading(false);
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

      _setLoading(false);
    } on SessionExpiredException {
      await logout();
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
    } catch (e) {
      _error = 'حدث خطأ في جلب بيانات المستخدم';
      _setLoading(false);
    }
  }

  /// تسجيل الخروج
  Future<void> logout() async {
    try {
      final refreshToken = await _apiService.getRefreshToken();
      final fcmToken = await PushNotificationService().getToken();

      if (refreshToken != null) {
        await _apiService.post(
          '/auth/logout',
          {
            'refreshToken': refreshToken,
            if (fcmToken != null) 'fcmToken': fcmToken,
          },
          requiresAuth: true,
        );
      }
    } catch (e) {
      // تجاهل أخطاء الخادم — سنحذف البيانات محلياً على أي حال
    } finally {
      await _apiService.clearTokens();
      _user = null;
      _error = null;
      notifyListeners();
    }
  }

  /// التحقق من وجود جلسة نشطة عند إقلاع التطبيق
  Future<bool> checkAuth() async {
    try {
      final hasAuth = await _secureStorage.hasValidAuth();
      if (hasAuth) {
        await getCurrentUser();
      }
      _initialized = true;
      notifyListeners();
      return _user != null;
    } catch (e) {
      _initialized = true;
      notifyListeners();
      return false;
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
