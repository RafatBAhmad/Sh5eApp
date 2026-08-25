import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// المسابقات والأنشطة الخارجية: حفظ المتون (الأربعين، الجزرية…) والأنشطة
class CompetitionProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  List<Map<String, dynamic>> _competitions = [];
  List<Map<String, dynamic>> _presets = [];
  bool _isLoading = false;
  String? _error;

  List<Map<String, dynamic>> get competitions => _competitions;
  List<Map<String, dynamic>> get presets => _presets;
  bool get isLoading => _isLoading;
  String? get error => _error;

  Future<void> fetchCompetitions() async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final res = await _apiService.get('/competitions', requiresAuth: true);
      if (res['success'] == true) {
        _competitions = List<Map<String, dynamic>>.from(
            (res['data'] as List).map((e) => Map<String, dynamic>.from(e)));
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'حدث خطأ في جلب المسابقات';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> fetchPresets() async {
    if (_presets.isNotEmpty) return;
    try {
      final res =
          await _apiService.get('/competitions/presets', requiresAuth: true);
      if (res['success'] == true) {
        _presets = List<Map<String, dynamic>>.from(
            (res['data'] as List).map((e) => Map<String, dynamic>.from(e)));
        notifyListeners();
      }
    } catch (_) {}
  }

  Future<Map<String, dynamic>?> fetchCompetition(String id) async {
    try {
      final res =
          await _apiService.get('/competitions/$id', requiresAuth: true);
      if (res['success'] == true) {
        return Map<String, dynamic>.from(res['data']);
      }
    } catch (_) {}
    return null;
  }

  /// إنشاء مسابقة متن أو نشاط — تُعيد null عند النجاح ونص الخطأ عند الفشل
  Future<String?> createCompetition(Map<String, dynamic> body) async {
    try {
      final res =
          await _apiService.post('/competitions', body, requiresAuth: true);
      if (res['success'] == true) {
        await fetchCompetitions();
        return null;
      }
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في إنشاء المسابقة';
    }
  }

  /// تعديل مسابقة — تُعيد null عند النجاح ونص الخطأ عند الفشل
  Future<String?> updateCompetition(
      String id, Map<String, dynamic> body) async {
    try {
      final res = await _apiService
          .put('/competitions/$id', body, requiresAuth: true);
      if (res['success'] == true) {
        await fetchCompetitions();
        return null;
      }
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في التعديل';
    }
  }

  /// انسحاب العضو من مسابقة (أو إخراج الإدارة لمشترك)
  Future<String?> withdraw(String id, {String? studentId}) async {
    try {
      final res = await _apiService.delete(
        '/competitions/$id/join'
        '${studentId != null ? '?studentId=$studentId' : ''}',
        requiresAuth: true,
      );
      if (res['success'] == true) {
        await fetchCompetitions();
        return null;
      }
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في الانسحاب';
    }
  }

  /// حذف نهائي: تُمحى المسابقة ومشتركوها، بخلاف «الإنهاء» الذي يُؤرشف
  Future<String?> purgeCompetition(String id) async {
    try {
      final res = await _apiService
          .delete('/competitions/$id?permanent=true', requiresAuth: true);
      if (res['success'] == true) {
        await fetchCompetitions();
        return null;
      }
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في الحذف';
    }
  }

  /// تسجيل العضو نفسه (أو ضمّ آخرين للإدارة)
  Future<String?> join(String id,
      {List<String>? studentIds, bool attending = true}) async {
    try {
      final res = await _apiService.post(
        '/competitions/$id/join',
        {
          if (studentIds != null) 'studentIds': studentIds,
          'attending': attending,
        },
        requiresAuth: true,
      );
      if (res['success'] == true) {
        await fetchCompetitions();
        return null;
      }
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في التسجيل';
    }
  }

  /// تسجيل جلسة تسميع متن لمشترك
  Future<String?> recordProgress(String id,
      {required String studentId,
      required int from,
      required int to,
      double? grade}) async {
    try {
      final res = await _apiService.post(
        '/competitions/$id/progress',
        {
          'studentId': studentId,
          'from': from,
          'to': to,
          if (grade != null) 'grade': grade,
        },
        requiresAuth: true,
      );
      if (res['success'] == true) return null;
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في تسجيل التقدّم';
    }
  }

  Future<String?> endCompetition(String id) async {
    try {
      final res =
          await _apiService.delete('/competitions/$id', requiresAuth: true);
      if (res['success'] == true) {
        await fetchCompetitions();
        return null;
      }
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في إنهاء المسابقة';
    }
  }
}
