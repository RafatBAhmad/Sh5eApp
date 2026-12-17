import 'dart:convert';
import 'dart:io';
import 'dart:async';
import 'package:http/http.dart' as http;
import 'package:flutter_dotenv/flutter_dotenv.dart';
import 'package:flutter/foundation.dart';
import 'secure_storage_service.dart';
import '../utils/exceptions.dart';

/// **أيُنهى الدخولُ لهذا الردّ من مناول التحديث؟**
///
/// والقاطعُ وحدَه `401` و`403`: ومعناهما أنّ رمزَ التجديد نفسَه بطل —
/// انقضت مدّتُه، أو أُلغي، أو عُطِّل الحساب. فحينئذٍ لا يُغني شيءٌ عن
/// دخولٍ جديد.
///
/// **وما سواهما عارضٌ لا يُمحى له حساب.** و`502` و`503` تأتيان من
/// الخادم وهو يُعاد نشرُه، و`500` من عطبٍ عابر، و`429` من زحام — وليس
/// في شيءٍ منها أنّ رمزَ التجديد بطل. وكانت كلُّها تُعامَل معاملةَ
/// البطلان فتُمحى الرموز، **وهو سببُ خروج الطلاب من حساباتهم «كلّ
/// فترة»**: ليست فترةً، بل أوّلُ عثرةٍ تصادف انتهاءَ رمز الدخول.
bool isFatalRefreshStatus(int statusCode) =>
    statusCode == 401 || statusCode == 403;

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

  /// تحديث Access Token باستخدام Refresh Token.
  ///
  /// **ولا تُمحى الجلسةُ إلّا بردٍّ قاطع.**
  ///
  /// كان كلُّ إخفاقٍ ههنا يمحو الرموز: انقطاعُ شبكةٍ لحظةً، أو مهلةٌ
  /// انتهت، أو `502` من الخادم وهو يُعاد نشرُه، أو جسمٌ لم يُقرأ. وعمرُ
  /// رمز الدخول خمسَ عشرةَ دقيقة — فالتحديثُ يجري عشراتِ المرّات في
  /// اليوم، **وكلُّ مرّةٍ كانت فرصةً لإخراج الطالب من حسابه بلا ذنب**.
  ///
  /// ولذلك كان الطلابُ يُخرَجون «كلَّ فترة» بلا فترةٍ معلومة: ليست مدّةً
  /// مضبوطة، بل أوّلُ عثرةِ شبكةٍ تصادف انتهاءَ رمز الدخول. ونشرةٌ
  /// واحدةٌ على الخادم تُخرج كلَّ من انتهى رمزُه في تلك الدقائق.
  ///
  /// **والقاطعُ وحده `401` أو `403` من مناول التحديث**: ومعناه أنّ رمزَ
  /// التجديد نفسَه بطل — انقضت سبعتُه، أو أُلغي، أو عُطِّل الحساب. فحينئذٍ
  /// لا بدّ من دخولٍ جديد. وما سواه عارضٌ: تبقى الجلسةُ ويُعاد الطلب.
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

      http.Response response;
      try {
        response = await http
            .post(
              Uri.parse('$baseUrl/auth/refresh-token'),
              headers: {'Content-Type': 'application/json'},
              body: json.encode({'refreshToken': refreshToken}),
            )
            .timeout(const Duration(seconds: 30));
      } catch (_) {
        // لا شبكةَ، أو انقضت المهلة — ولا شأنَ لرمز التجديد بهذا
        throw NetworkException();
      }

      // الردُّ القاطع وحدَه يُنهي الجلسة
      if (isFatalRefreshStatus(response.statusCode)) {
        throw SessionExpiredException();
      }
      // وما سواه من الخادم عارضٌ: ٥٠٢ و٥٠٣ عند النشر، و٤٢٩ عند الزحام
      if (response.statusCode != 200) {
        throw ServerException();
      }

      Map<String, dynamic> data;
      try {
        data = json.decode(response.body) as Map<String, dynamic>;
      } catch (_) {
        throw DataFormatException();
      }

      final payload = data['data'];
      final newAccessToken = payload is Map ? payload['accessToken'] : null;
      final newRefreshToken = payload is Map ? payload['refreshToken'] : null;
      if (data['success'] != true
          || newAccessToken is! String
          || newRefreshToken is! String) {
        // ردٌّ بمئتين وجسمٍ لا يُفهم — عطبٌ في الخادم لا بطلانُ رمز
        throw ServerException();
      }

      await saveTokens(
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      );

      // إكمال جميع الطلبات المنتظرة
      for (final completer in _refreshQueue) {
        completer.complete(newAccessToken);
      }
      _refreshQueue.clear();

      if (kDebugMode) {
        print('✅ Access token refreshed successfully');
      }

      return newAccessToken;
    } catch (e) {
      final fatal = e is SessionExpiredException;
      final relayed = e is AppException ? e : ServerException();
      for (final completer in _refreshQueue) {
        completer.completeError(fatal ? SessionExpiredException() : relayed);
      }
      _refreshQueue.clear();

      // **ولا تُمحى الرموزُ إلّا ههنا**
      if (fatal) await clearTokens();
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
          // **والعارضُ يُقال كما هو.**
          //
          // كان كلُّ إخفاقٍ يُترجَم «انتهت الجلسة» فيُساق المستخدمُ إلى
          // شاشة الدخول — ولو كان السببُ انقطاعَ شبكةٍ لحظةً. فصار
          // القاطعُ وحدَه يُقال قاطعاً، وما سواه يُعرَض خطأَ اتّصالٍ
          // والجلسةُ باقيةٌ يُعاد الطلبُ عليها.
          if (refreshError is AppException) rethrow;
          throw ServerException();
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
  /// `timeout` لما يطول عن ثلاثين ثانية بطبعه.
  ///
  /// ورفعُ تسجيلٍ إلى الخادم ثم تفريغُه في نموذجٍ كذلك: ثلاثون ثانيةً
  /// تكفي طلباً يُجيب من قاعدة بيانات، ولا تكفي تحليلَ تلاوةٍ. ومن
  /// انقضت مهلتُه ظنَّ العطلَ عطلاً وأعاد الطلبَ — فأُنفق ثمنُ تحليلٍ
  /// مرّتين على تحليلٍ واحد.
  Future<Map<String, dynamic>> post(
    String endpoint,
    Map<String, dynamic> data, {
    bool requiresAuth = false,
    Duration? timeout,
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
              .timeout(timeout ?? const Duration(seconds: 30));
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
