import 'package:flutter/material.dart';

import '../services/api_service.dart';
import '../utils/exceptions.dart';

/// إدارة الخطط الدراسية: العامة للدار والفردية لكل طالب.
class StudyPlanProvider with ChangeNotifier {
  final ApiService _api = ApiService();

  List<Map<String, dynamic>> _plans = [];
  bool _isLoading = false;
  String? _error;

  List<Map<String, dynamic>> get plans => _plans;
  bool get isLoading => _isLoading;
  String? get error => _error;

  static const periodNames = {
    'weekly': 'أسبوعية',
    'monthly': 'شهرية',
    'term': 'فصلية',
  };

  static const semesterKindNames = {
    'below': 'أقل من حدّ الأجزاء',
    'atOrAbove': 'الحدّ فأكثر',
    'any': 'كل الطلاب',
  };

  /// الخطط العامة للدار
  /// الحلقة التي نعرض خططها (null = خطط الدار العامة)
  String? _groupId;
  String? get groupId => _groupId;
  void setGroup(String? id) => _groupId = id;

  Future<void> fetchPlans() async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final res = await _api.get(
        '/study-plans',
        requiresAuth: true,
        queryParams: _groupId == null
            ? null
            : {'scope': 'group', 'group': _groupId!},
      );
      if (res['success'] == true) {
        _plans = (res['data'] as List)
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'حدث خطأ في جلب الخطط';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// خطة طالب الفعّالة (فردية إن وُجدت، وإلا العامة حسب نوع فصله)
  Future<Map<String, dynamic>?> fetchStudentPlan(String studentId) async {
    try {
      final res =
          await _api.get('/study-plans/student/$studentId', requiresAuth: true);
      if (res['success'] == true) {
        return Map<String, dynamic>.from(res['data'] as Map);
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'حدث خطأ في جلب خطة الطالب';
    }
    return null;
  }

  /// إنشاء خطة. [studentId] يُمرَّر للخطة الفردية فقط.
  Future<bool> createPlan({
    required String title,
    required String period,
    String scope = 'institute',
    String semesterKind = 'any',
    String? studentId,
    int? pages,
    int? parts,
    int? sessions,
    List<String> surahs = const [],
    String notes = '',
    DateTime? startDate,
    DateTime? endDate,
  }) async {
    _error = null;
    try {
      final res = await _api.post('/study-plans', {
        'title': title,
        'period': period,
        'scope': scope,
        if (scope == 'group' && _groupId != null) 'group': _groupId,
        'semesterKind': semesterKind,
        if (studentId != null) 'student': studentId,
        'targets': {
          'pages': pages,
          'parts': parts,
          'sessions': sessions,
          'surahs': surahs,
        },
        'notes': notes,
        'startDate': startDate?.toIso8601String(),
        'endDate': endDate?.toIso8601String(),
      }, requiresAuth: true);
      if (res['success'] == true) {
        if (scope == 'institute' || scope == 'group') await fetchPlans();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'حدث خطأ في إنشاء الخطة';
      return false;
    }
  }

  Future<bool> deletePlan(String id) async {
    _error = null;
    try {
      final res = await _api.delete('/study-plans/$id', requiresAuth: true);
      if (res['success'] == true) {
        _plans.removeWhere((p) => '${p['_id']}' == id);
        notifyListeners();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'حدث خطأ في حذف الخطة';
      return false;
    }
  }

  /// تعيين فصل الطالب (تجاوز عدد الأشهر/اللقاءات لهذا الطالب)
  Future<bool> assignSemester(String studentId,
      {int? months, int? sessions}) async {
    _error = null;
    try {
      final res = await _api.put('/users/$studentId/semester', {
        'months': months,
        'sessions': sessions,
      }, requiresAuth: true);
      return res['success'] == true;
    } on AppException catch (e) {
      _error = e.message;
      return false;
    } catch (_) {
      _error = 'حدث خطأ في تعيين الفصل';
      return false;
    }
  }
}
