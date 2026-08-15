import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// تقارير وإحصائيات الدار والطلاب
class ReportProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  Map<String, dynamic>? _instituteStats;
  Map<String, dynamic>? _overview;
  Map<String, dynamic>? _studentReport;
  Map<String, dynamic>? _stats;
  bool _isLoading = false;
  bool _statsLoading = false;
  String? _error;

  Map<String, dynamic>? get instituteStats => _instituteStats;
  Map<String, dynamic>? get overview => _overview;
  Map<String, dynamic>? get studentReport => _studentReport;
  Map<String, dynamic>? get stats => _stats;
  bool get isLoading => _isLoading;
  bool get statsLoading => _statsLoading;
  String? get error => _error;

  /// إحصائيات شاملة لفترة: أفضل الطلاب (حفظ/حضور/سلوك) + ملخص
  Future<void> fetchStats({DateTime? from, DateTime? to}) async {
    _statsLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.get(
        '/reports/stats',
        requiresAuth: true,
        queryParams: {
          if (from != null) 'from': from.toIso8601String(),
          if (to != null) 'to': to.toIso8601String(),
        },
      );
      if (response['success'] == true) {
        _stats = response['data'];
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب الإحصائيات';
    } finally {
      _statsLoading = false;
      notifyListeners();
    }
  }

  /// تسجيل ملاحظة سلوك لطالب
  Future<bool> addBehavior({
    required String studentId,
    required String category,
    String? note,
  }) async {
    _error = null;
    try {
      final response = await _apiService.post(
        '/behaviors',
        {
          'studentId': studentId,
          'category': category,
          if (note != null && note.isNotEmpty) 'note': note,
        },
        requiresAuth: true,
      );
      return response['success'] == true;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تسجيل السلوك';
      notifyListeners();
      return false;
    }
  }

  /// إحصائيات الدار السريعة (لوحة المشرف)
  Future<void> fetchInstituteStats() async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response =
          await _apiService.get('/institutes/me/stats', requiresAuth: true);

      if (response['success'] == true) {
        _instituteStats = response['data'];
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

  /// تقرير الدار الشهري (رسوم بيانية)
  Future<void> fetchOverview() async {
    try {
      final response =
          await _apiService.get('/reports/overview', requiresAuth: true);

      if (response['success'] == true) {
        _overview = response['data'];
        notifyListeners();
      }
    } catch (_) {}
  }

  /// حالة مسار السرد لطالب — قراءة فقط بلا مساس بحالة التقرير المشتركة،
  /// تستخدمها شاشة الحجز لاقتراح السرد المستحق. تُرجع null عند أي خطأ.
  Future<Map<String, dynamic>?> fetchStudentSard(String studentId) async {
    try {
      final response = await _apiService.get(
        '/reports/students/$studentId',
        requiresAuth: true,
      );
      if (response['success'] == true) {
        final sard = response['data']?['sard'];
        if (sard is Map) return Map<String, dynamic>.from(sard);
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  /// تقرير تقدم طالب
  Future<void> fetchStudentReport(String studentId) async {
    _isLoading = true;
    _studentReport = null;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.get(
        '/reports/students/$studentId',
        requiresAuth: true,
      );

      if (response['success'] == true) {
        _studentReport = response['data'];
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب التقرير';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// جلب أبناء ولي أمر — لفتح تقرير التقدم لكل ابن.
  /// تُعيد قائمة [{id, name, phoneNumber, avatar}].
  Future<List<Map<String, dynamic>>> fetchChildren(String parentId) async {
    try {
      final response = await _apiService.get(
        '/reports/children/$parentId',
        requiresAuth: true,
      );
      if (response['success'] == true) {
        return (response['data'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } catch (_) {}
    return [];
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
