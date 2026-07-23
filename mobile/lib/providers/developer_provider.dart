import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// لوحة تحكم مطوّر المنصة — إحصائيات، الدور والاشتراكات، حسابات، إشعارات عامة
class DeveloperProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  Map<String, dynamic>? _overview;
  List<Map<String, dynamic>> _institutes = [];
  bool _isLoading = false;
  String? _error;

  Map<String, dynamic>? get overview => _overview;
  List<Map<String, dynamic>> get institutes => _institutes;
  bool get isLoading => _isLoading;
  String? get error => _error;

  Future<void> fetchOverview() async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response =
          await _apiService.get('/admin/overview', requiresAuth: true);
      if (response['success'] == true) {
        _overview = Map<String, dynamic>.from(response['data']);
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب الإحصائيات';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> fetchInstitutes() async {
    try {
      final response =
          await _apiService.get('/admin/institutes', requiresAuth: true);
      if (response['success'] == true) {
        _institutes = List<Map<String, dynamic>>.from(response['data']);
        notifyListeners();
      }
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
    } catch (_) {}
  }

  /// إنشاء حساب مباشرة بدون رمز تحقق
  Future<String?> createAccount({
    required String name,
    required String phoneNumber,
    String role = 'student',
    String? instituteId,
  }) async {
    try {
      final response = await _apiService.post(
        '/admin/users',
        {
          'name': name,
          'phoneNumber': phoneNumber,
          'role': role,
          if (instituteId != null) 'instituteId': instituteId,
        },
        requiresAuth: true,
      );
      return response['success'] == true
          ? null
          : (response['message'] ?? 'حدث خطأ');
    } on AppException catch (e) {
      return e.message;
    } catch (e) {
      return 'حدث خطأ في إنشاء الحساب';
    }
  }

  /// إشعار عام — target: all | institute | role
  Future<String?> broadcast({
    required String title,
    required String message,
    required String target,
    String? instituteId,
    String? role,
  }) async {
    try {
      final response = await _apiService.post(
        '/admin/broadcast',
        {
          'title': title,
          'message': message,
          'target': target,
          if (instituteId != null) 'instituteId': instituteId,
          if (role != null) 'role': role,
        },
        requiresAuth: true,
      );
      return response['success'] == true
          ? null
          : (response['message'] ?? 'حدث خطأ');
    } on AppException catch (e) {
      return e.message;
    } catch (e) {
      return 'حدث خطأ في إرسال الإشعار';
    }
  }

  /// تحديث اشتراك دار
  Future<String?> setSubscription({
    required String instituteId,
    String? plan,
    String? status,
    DateTime? expiresAt,
    bool clearExpiry = false,
    String? notes,
    num? monthlyFee,
  }) async {
    try {
      final response = await _apiService.put(
        '/admin/institutes/$instituteId/subscription',
        {
          if (plan != null) 'plan': plan,
          if (status != null) 'status': status,
          if (expiresAt != null)
            'expiresAt': expiresAt.toIso8601String()
          else if (clearExpiry)
            'expiresAt': null,
          if (notes != null) 'notes': notes,
          if (monthlyFee != null) 'monthlyFee': monthlyFee,
        },
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchInstitutes();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (e) {
      return 'حدث خطأ في تحديث الاشتراك';
    }
  }

  // ===== طلبات إنشاء الدور (موافقة/رفض) =====
  List<dynamic> _pending = [];
  List<dynamic> get pending => _pending;

  Future<void> fetchPending() async {
    try {
      final response = await _apiService.get(
          '/admin/institutes/pending', requiresAuth: true);
      if (response['success'] == true) {
        _pending = response['data'] ?? [];
        notifyListeners();
      }
    } catch (_) {}
  }

  Future<String?> approveInstitute(String id) async {
    try {
      final response = await _apiService.post(
          '/admin/institutes/$id/approve', {}, requiresAuth: true);
      if (response['success'] == true) {
        await fetchPending();
        await fetchInstitutes();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في الموافقة';
    }
  }

  Future<String?> rejectInstitute(String id, {String? reason}) async {
    try {
      final response = await _apiService.post(
        '/admin/institutes/$id/reject',
        {if (reason != null && reason.isNotEmpty) 'reason': reason},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchPending();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في الرفض';
    }
  }
}
