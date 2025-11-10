import 'dart:convert';
import 'dart:io';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_dotenv/flutter_dotenv.dart';

class ApiService {
  // Dynamic base URL that works for both emulator and real devices
  static String get baseUrl {
    // First check if API_URL is set in environment (dotenv)
    final envApiUrl = dotenv.env['API_URL'];
    if (envApiUrl != null && envApiUrl.isNotEmpty) {
      return envApiUrl;
    }

    // Fallback to platform-specific defaults for development
    if (Platform.isAndroid) {
      return 'http://10.0.2.2:5000/api'; // Android emulator
    } else if (Platform.isIOS) {
      return 'http://localhost:5000/api'; // iOS simulator
    } else {
      return 'http://localhost:5000/api'; // Default fallback
    }
  }

  // Get auth token
  Future<String?> getToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('token');
  }

  // Save auth token
  Future<void> saveToken(String token) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('token', token);
  }

  // Remove auth token
  Future<void> removeToken() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('token');
  }

  // Get headers
  Future<Map<String, String>> getHeaders({bool requiresAuth = false}) async {
    final headers = {
      'Content-Type': 'application/json',
    };

    if (requiresAuth) {
      final token = await getToken();
      if (token != null) {
        headers['Authorization'] = 'Bearer $token';
      }
    }

    return headers;
  }

  // POST Request
  Future<Map<String, dynamic>> post(
    String endpoint,
    Map<String, dynamic> data, {
    bool requiresAuth = false,
  }) async {
    try {
      final headers = await getHeaders(requiresAuth: requiresAuth);
      final response = await http
          .post(
            Uri.parse('$baseUrl$endpoint'),
            headers: headers,
            body: json.encode(data),
          )
          .timeout(const Duration(seconds: 30));

      return _handleResponse(response);
    } on SocketException {
      throw Exception('لا يوجد اتصال بالإنترنت، يرجى التحقق من الاتصال');
    } on http.ClientException {
      throw Exception('فشل الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } on FormatException {
      throw Exception('خطأ في تنسيق البيانات');
    } catch (e) {
      if (e.toString().contains('TimeoutException')) {
        throw Exception('انتهت مهلة الاتصال، يرجى المحاولة مرة أخرى');
      }
      throw Exception('حدث خطأ في الاتصال بالخادم');
    }
  }

  // GET Request
  Future<Map<String, dynamic>> get(
    String endpoint, {
    bool requiresAuth = false,
    Map<String, String>? queryParams,
  }) async {
    try {
      final headers = await getHeaders(requiresAuth: requiresAuth);
      var uri = Uri.parse('$baseUrl$endpoint');

      if (queryParams != null) {
        uri = uri.replace(queryParameters: queryParams);
      }

      final response = await http
          .get(uri, headers: headers)
          .timeout(const Duration(seconds: 30));

      return _handleResponse(response);
    } on SocketException {
      throw Exception('لا يوجد اتصال بالإنترنت، يرجى التحقق من الاتصال');
    } on http.ClientException {
      throw Exception('فشل الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } on FormatException {
      throw Exception('خطأ في تنسيق البيانات');
    } catch (e) {
      if (e.toString().contains('TimeoutException')) {
        throw Exception('انتهت مهلة الاتصال، يرجى المحاولة مرة أخرى');
      }
      throw Exception('حدث خطأ في الاتصال بالخادم');
    }
  }

  // PUT Request
  Future<Map<String, dynamic>> put(
    String endpoint,
    Map<String, dynamic> data, {
    bool requiresAuth = false,
  }) async {
    try {
      final headers = await getHeaders(requiresAuth: requiresAuth);
      final response = await http
          .put(
            Uri.parse('$baseUrl$endpoint'),
            headers: headers,
            body: json.encode(data),
          )
          .timeout(const Duration(seconds: 30));

      return _handleResponse(response);
    } on SocketException {
      throw Exception('لا يوجد اتصال بالإنترنت، يرجى التحقق من الاتصال');
    } on http.ClientException {
      throw Exception('فشل الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } on FormatException {
      throw Exception('خطأ في تنسيق البيانات');
    } catch (e) {
      if (e.toString().contains('TimeoutException')) {
        throw Exception('انتهت مهلة الاتصال، يرجى المحاولة مرة أخرى');
      }
      throw Exception('حدث خطأ في الاتصال بالخادم');
    }
  }

  // DELETE Request
  Future<Map<String, dynamic>> delete(
    String endpoint, {
    bool requiresAuth = false,
  }) async {
    try {
      final headers = await getHeaders(requiresAuth: requiresAuth);
      final response = await http
          .delete(
            Uri.parse('$baseUrl$endpoint'),
            headers: headers,
          )
          .timeout(const Duration(seconds: 30));

      return _handleResponse(response);
    } on SocketException {
      throw Exception('لا يوجد اتصال بالإنترنت، يرجى التحقق من الاتصال');
    } on http.ClientException {
      throw Exception('فشل الاتصال بالخادم، يرجى المحاولة لاحقاً');
    } on FormatException {
      throw Exception('خطأ في تنسيق البيانات');
    } catch (e) {
      if (e.toString().contains('TimeoutException')) {
        throw Exception('انتهت مهلة الاتصال، يرجى المحاولة مرة أخرى');
      }
      throw Exception('حدث خطأ في الاتصال بالخادم');
    }
  }

  // Handle API response
  Map<String, dynamic> _handleResponse(http.Response response) {
    final data = json.decode(response.body);

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return data;
    } else {
      throw Exception(data['message'] ?? 'حدث خطأ غير متوقع');
    }
  }
}
