import 'dart:convert';
import 'dart:io';
import 'dart:async';
import 'package:http/http.dart' as http;
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter/foundation.dart';
import 'secure_storage_service.dart';
import '../utils/exceptions.dart';

/// خدمة API للتواصل مع الخادم
///
/// تدعم:
/// - المصادقة باستخدام JWT
/// - Refresh Token Automatic refresh
/// - Secure Storage للـ tokens
/// - معالجة أخطاء محسّنة
class ApiService {
  // Singleton pattern
  static final ApiService _instance = ApiService._internal();
  factory ApiService() => _instance;
  ApiService._internal();

  final SecureStorageService _secureStorage = SecureStorageService();
  bool _isRefreshing = false;
  final List<Completer<String>> _refreshQueue = [];

  /// Base URL للـ API
static String get baseUrl {
    // First check if API_URL is set in environment (dotenv).
    //
    // و`dotenv.env` ترمي `NotInitializedError` إن لم يُحمَّل الملفّ —
    // لا تعود فارغة. فلو تعذّر تحميلُه يوماً (أصلٌ لم يُحزَم في بناء)
    // لَرمى كلُّ طلبٍ في التطبيق من هنا، والاحتياطيُّ أدناه موضوعٌ
    // لهذه الحال بعينها فلا يُبلَغ أصلاً.
    if (dotenv.isInitialized) {
      final envApiUrl = dotenv.env['API_URL'];
      if (envApiUrl != null && envApiUrl.isNotEmpty) {
        return envApiUrl;
      }
    }

    // Default fallback
    return 'https://sh5eapp-production.up.railway.app/api';
  }

  /// الحصول على Access Token
  Future<String?> getAccessToken() async {
    return await _secureStorage.getAccessToken();
  }

  /// الحصول على Refresh Token
  Future<String?> getRefreshToken() async {
    return await _secureStorage.getRefreshToken();
  }

  /// حفظ الـ tokens
  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
    String? userId,
  }) async {
    await _secureStorage.saveTokens(
      accessToken: accessToken,
      refreshToken: refreshToken,
      userId: userId,
    );
  }

  /// حذف الـ tokens
  Future<void> clearTokens() async {
    await _secureStorage.clearAuth();
  }

  /// الحصول على headers للطلبات
  Future<Map<String, String>> _getHeaders({bool requiresAuth = false}) async {
    final headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };

    if (requiresAuth) {
      final token = await getAccessToken();
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }
      // الملف النشط: تُنفَّذ العمليات باسمه (المالك إن لم يُحدَّد)
      final profileId = await _secureStorage.getActiveProfile();
      if (profileId != null && profileId.isNotEmpty) {
        headers['X-Active-Profile'] = profileId;
      }
    }

    return headers;
  }

  /// تحديث Access Token باستخدام Refresh Token
  Future<String?> _refreshAccessToken() async {
    // إذا كان هناك refresh جاري، انتظر حتى ينتهي
    if (_isRefreshing) {
      final completer = Completer<String>();
      _refreshQueue.add(completer);
      return completer.future;
    }

    _isRefreshing = true;

    try {
      final refreshToken = await getRefreshToken();

      if (refreshToken == null) {
        throw SessionExpiredException();
      }

      if (kDebugMode) {
        print('🔄 Refreshing access token...');
      }

      final response = await http
          .post(
            Uri.parse('$baseUrl/auth/refresh-token'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({'refreshToken': refreshToken}),
          )
          .timeout(const Duration(seconds: 30));

      if (response.statusCode == 200) {
        final data = json.decode(response.body);

        if (data['success'] == true) {
          final newAccessToken = data['data']['accessToken'];
          final newRefreshToken = data['data']['refreshToken'];

          await saveTokens(
            accessToken: newAccessToken,
            refreshToken: newRefreshToken,
          );

          // إكمال جميع الطلبات المنتظرة
          for (var completer in _refreshQueue) {
            completer.complete(newAccessToken);
          }
          _refreshQueue.clear();

          if (kDebugMode) {
            print('✅ Access token refreshed successfully');
          }

          return newAccessToken;
        }
      }

      throw SessionExpiredException();
    } catch (e) {
      // فشل الـ refresh - يجب تسجيل الدخول مرة أخرى
      for (var completer in _refreshQueue) {
        completer.completeError(SessionExpiredException());
      }
      _refreshQueue.clear();

      await clearTokens();
      rethrow;
    } finally {
      _isRefreshing = false;
    }
  }

  /// معالجة HTTP Response
  Map<String, dynamic> _handleResponse(http.Response response) {
    try {
      final data = json.decode(response.body);

      if (response.statusCode >= 200 && response.statusCode < 300) {
        return data;
      }

      // معالجة أخطاء HTTP
      final message = data['message'] ?? 'حدث خطأ غير متوقع';

      switch (response.statusCode) {
        case 400:
          throw ValidationException(message);
        case 401:
          throw AuthException(message);
        case 403:
          throw UnauthorizedException(message);
        case 404:
          throw NotFoundException(message);
        case 429:
          throw RateLimitException(message);
        case 500:
        case 502:
        case 503:
          throw ServerException(message);
        default:
          // رمز الخادم الدلالي (مثل PHONE_ALREADY_REGISTERED) إن وُجد —
          // تبني عليه الشاشة تصرّفاً مفهوماً بدل رسالة خطأ وحسب
          throw AppException(
            message,
            code: (data['code'] ?? response.statusCode).toString(),
          );
      }
    } on FormatException {
      throw DataFormatException();
    }
  }

  /// تنفيذ طلب مع إعادة المحاولة التلقائية عند 401
  Future<Map<String, dynamic>> _executeRequestWithRetry(
    Future<http.Response> Function() request, {
    bool requiresAuth = false,
  }) async {
    try {
      final response = await request();
      return _handleResponse(response);
    } on AppException catch (e) {
      // إذا كان الخطأ 401 وهناك refresh token، حاول تحديث الـ token
      if (e is AuthException && requiresAuth) {
        try {
          await _refreshAccessToken();
          // أعد المحاولة بالـ token الجديد
          final response = await request();
          return _handleResponse(response);
        } catch (refreshError) {
          // فشل الـ refresh
          throw SessionExpiredException();
        }
      }
      rethrow;
    }
  }

  /// معالجة الأخطاء العامة
  Future<T> _handleApiCall<T>(Future<T> Function() apiCall) async {
    try {
      return await apiCall();
    } on SocketException {
      throw NetworkException();
    } on http.ClientException {
      throw ServerException();
    } on TimeoutException {
      throw AppException('انتهت مهلة الاتصال، يرجى المحاولة مرة أخرى');
    } on FormatException {
      throw DataFormatException();
    } on AppException {
      rethrow;
    } catch (e) {
      if (kDebugMode) {
        print('❌ Unexpected error in API call: $e');
      }
      throw UnexpectedException('حدث خطأ في الاتصال بالخادم', e);
    }
  }

  /// POST Request
  Future<Map<String, dynamic>> post(
    String endpoint,
    Map<String, dynamic> data, {
    bool requiresAuth = false,
  }) async {
    return _handleApiCall(() async {
      return _executeRequestWithRetry(
        () async {
          final headers = await _getHeaders(requiresAuth: requiresAuth);
          return await http
              .post(
                Uri.parse('$baseUrl$endpoint'),
                headers: headers,
                body: json.encode(data),
              )
              .timeout(const Duration(seconds: 30));
        },
        requiresAuth: requiresAuth,
      );
    });
  }

  /// GET Request
  Future<Map<String, dynamic>> get(
    String endpoint, {
    bool requiresAuth = false,
    Map<String, String>? queryParams,
  }) async {
    return _handleApiCall(() async {
      return _executeRequestWithRetry(
        () async {
          final headers = await _getHeaders(requiresAuth: requiresAuth);
          var uri = Uri.parse('$baseUrl$endpoint');

          if (queryParams != null && queryParams.isNotEmpty) {
            uri = uri.replace(queryParameters: queryParams);
          }

          return await http
              .get(uri, headers: headers)
              .timeout(const Duration(seconds: 30));
        },
        requiresAuth: requiresAuth,
      );
    });
  }

  /// PUT Request
  Future<Map<String, dynamic>> put(
    String endpoint,
    Map<String, dynamic> data, {
    bool requiresAuth = false,
  }) async {
    return _handleApiCall(() async {
      return _executeRequestWithRetry(
        () async {
          final headers = await _getHeaders(requiresAuth: requiresAuth);
          return await http
              .put(
                Uri.parse('$baseUrl$endpoint'),
                headers: headers,
                body: json.encode(data),
              )
              .timeout(const Duration(seconds: 30));
        },
        requiresAuth: requiresAuth,
      );
    });
  }

  /// PATCH Request — تعديل جزئي لمورد قائم
  Future<Map<String, dynamic>> patch(
    String endpoint,
    Map<String, dynamic> data, {
    bool requiresAuth = false,
  }) async {
    return _handleApiCall(() async {
      return _executeRequestWithRetry(
        () async {
          final headers = await _getHeaders(requiresAuth: requiresAuth);
          return await http
              .patch(
                Uri.parse('$baseUrl$endpoint'),
                headers: headers,
                body: json.encode(data),
              )
              .timeout(const Duration(seconds: 30));
        },
        requiresAuth: requiresAuth,
      );
    });
  }

  /// DELETE Request
  /// [body] لطلبات الحذف التي تشترط تأكيداً — كحذف دارٍ نهائياً: يُكتب
  /// اسمها في الجسم فلا يمضي الحذف بضغطةٍ على السطر الخطأ
  Future<Map<String, dynamic>> delete(
    String endpoint, {
    bool requiresAuth = false,
    Map<String, dynamic>? body,
  }) async {
    return _handleApiCall(() async {
      return _executeRequestWithRetry(
        () async {
          final headers = await _getHeaders(requiresAuth: requiresAuth);
          return await http
              .delete(
                Uri.parse('$baseUrl$endpoint'),
                headers: headers,
                body: body == null ? null : jsonEncode(body),
              )
              .timeout(const Duration(seconds: 30));
        },
        requiresAuth: requiresAuth,
      );
    });
  }
}
