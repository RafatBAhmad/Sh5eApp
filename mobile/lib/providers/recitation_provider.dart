import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/recitation_model.dart';
import '../utils/exceptions.dart';

class RecitationProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  final List<Recitation> _recitations = [];
  bool _isLoading = false;
  bool _isLoadingMore = false;
  String? _error;
  int _page = 1;
  int _totalPages = 1;
  String? _statusFilter;

  List<Recitation> get recitations => _recitations;
  bool get isLoading => _isLoading;
  bool get isLoadingMore => _isLoadingMore;
  String? get error => _error;
  bool get hasMore => _page < _totalPages;
  String? get statusFilter => _statusFilter;

  /// جلب التسميعات (الصفحة الأولى) مع فلترة اختيارية
  Future<void> fetchRecitations({String? status, bool refresh = false}) async {
    _isLoading = true;
    _error = null;
    if (refresh || status != _statusFilter) {
      _recitations.clear();
      _page = 1;
    }
    _statusFilter = status;
    notifyListeners();

    try {
      final queryParams = <String, String>{
        'page': '1',
        'limit': '20',
        if (status != null) 'status': status,
      };

      final response = await _apiService.get(
        '/recitations',
        requiresAuth: true,
        queryParams: queryParams,
      );

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _recitations
          ..clear()
          ..addAll(data.map((json) => Recitation.fromJson(json)));
        _page = 1;
        _totalPages = response['pagination']?['pages'] ?? 1;
      }

      _isLoading = false;
      notifyListeners();
    } on AppException catch (e) {
      _error = e.message;
      _isLoading = false;
      notifyListeners();
    } catch (e) {
      _error = 'حدث خطأ في جلب التسميعات';
      _isLoading = false;
      notifyListeners();
    }
  }

  /// تحميل الصفحة التالية
  Future<void> loadMore() async {
    if (_isLoadingMore || !hasMore) return;
    _isLoadingMore = true;
    notifyListeners();

    try {
      final response = await _apiService.get(
        '/recitations',
        requiresAuth: true,
        queryParams: {
          'page': '${_page + 1}',
          'limit': '20',
          if (_statusFilter != null) 'status': _statusFilter!,
        },
      );

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _recitations.addAll(data.map((json) => Recitation.fromJson(json)));
        _page += 1;
        _totalPages = response['pagination']?['pages'] ?? _totalPages;
      }
    } catch (_) {
      // تجاهل أخطاء تحميل المزيد
    } finally {
      _isLoadingMore = false;
      notifyListeners();
    }
  }

  /// حجز موعد تسميع
  /// [partNumbers]: أرقام الأجزاء (1-30) — الخادم يملأ الأسماء تلقائياً
  Future<bool> createRecitation({
    required String studentId,
    required String teacherId,
    List<int> partNumbers = const [],
    List<Map<String, dynamic>> passages = const [],
    required DateTime scheduledDate,
    required String scheduledTime,
    String? notes,
    /// نوع الجلسة: memorization أو block_review أو cumulative_review
    String kind = 'memorization',
    /// نطاق السرد (لجلسات السرد فقط)
    int? reviewFrom,
    int? reviewTo,
    /// مدى الصفحات ورابط لقاء الخطة — تُملأ حين تُنشأ الجلسة من الجدول،
    /// وبالرابط تُختم علامتُها في الجدول فلا يضعها الشيخ مرّتين
    int? pageFrom,
    int? pageTo,
    String? planProgressId,
    int? planItemIndex,
  }) async {
    _error = null;

    try {
      final response = await _apiService.post(
        '/recitations',
        {
          'studentId': studentId,
          'teacherId': teacherId,
          if (partNumbers.isNotEmpty)
            'parts': partNumbers.map((n) => {'partNumber': n}).toList(),
          if (passages.isNotEmpty) 'passages': passages,
          if (kind != 'memorization') 'kind': kind,
          if (reviewFrom != null && reviewTo != null)
            'reviewRange': {'from': reviewFrom, 'to': reviewTo},
          'scheduledDate':
              scheduledDate.toIso8601String().substring(0, 10),
          'scheduledTime': scheduledTime,
          if (notes != null && notes.isNotEmpty) 'notes': notes,
          if (pageFrom != null) 'pageFrom': pageFrom,
          if (pageTo != null) 'pageTo': pageTo,
          if (planProgressId != null) 'planProgressId': planProgressId,
          if (planItemIndex != null) 'planItemIndex': planItemIndex,
        },
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchRecitations(status: _statusFilter, refresh: true);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في حجز الموعد';
      notifyListeners();
      return false;
    }
  }

  /// تسجيل نتيجة التسميع (التقدير بالإنجليزية: excellent, very_good, ...)
  Future<bool> updateRecitationResult({
    required String recitationId,
    required bool passed,
    required String grade,
    num? score,
    String? notes,
    List<Map<String, String>>? mistakes,
    Map<String, dynamic>? errors,
  }) async {
    _error = null;

    try {
      final response = await _apiService.put(
        '/recitations/$recitationId/result',
        {
          'passed': passed,
          'grade': grade,
          if (score != null) 'score': score,
          if (notes != null && notes.isNotEmpty) 'notes': notes,
          if (mistakes != null && mistakes.isNotEmpty) 'mistakes': mistakes,
          // عدد ما وقع في الجلسة — يُحفظ ليُراجَع أثر العلامة
          if (errors != null) 'errors': errors,
        },
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchRecitations(status: _statusFilter, refresh: true);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تسجيل النتيجة';
      notifyListeners();
      return false;
    }
  }

  /// تعديل نتيجة مسجَّلة (تصحيح خطأ) — الشهادة تُزامَن مع النتيجة الجديدة
  Future<bool> amendRecitationResult({
    required String recitationId,
    required bool passed,
    String? grade,
    num? score,
    String? notes,
    Map<String, dynamic>? errors,
  }) async {
    _error = null;
    try {
      final response = await _apiService.patch(
        '/recitations/$recitationId/result',
        {
          'passed': passed,
          if (grade != null) 'grade': grade,
          if (score != null) 'score': score,
          if (notes != null) 'notes': notes,
          if (errors != null) 'errors': errors,
        },
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchRecitations(status: _statusFilter, refresh: true);
        return true;
      }
      _error = response['message'] ?? 'حدث خطأ';
      notifyListeners();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'حدث خطأ في تعديل النتيجة';
      notifyListeners();
      return false;
    }
  }

  /// إلغاء النتيجة كلياً وإرجاع الموعد إلى «مجدول» (تراجع كامل)
  Future<bool> clearRecitationResult(String recitationId) async {
    _error = null;
    try {
      final response = await _apiService
          .delete('/recitations/$recitationId/result', requiresAuth: true);
      if (response['success'] == true) {
        await fetchRecitations(status: _statusFilter, refresh: true);
        return true;
      }
      _error = response['message'] ?? 'حدث خطأ';
      notifyListeners();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'حدث خطأ في إلغاء النتيجة';
      notifyListeners();
      return false;
    }
  }

  /// إلغاء أو إعادة جدولة تسميع
  /// تعديل التسميع — موعده ومادّته وأطرافه.
  ///
  /// كان لا يُرسل إلا الموعد والحالة، فمن أخطأ في المادّة أو في الشيخ
  /// لزمه أن يُلغي الجلسة ويحجز غيرها.
  ///
  /// و[clearSubstitute] تمحو البديل: حذفُ المفتاح يعني «لا تمسّه»،
  /// فلا سبيل إلى المحو إلا بإرسال قيمةٍ فارغة صراحةً.
  Future<bool> updateRecitation({
    required String recitationId,
    DateTime? scheduledDate,
    String? scheduledTime,
    String? status,
    String? notes,
    List<int>? partNumbers,
    List<Map<String, dynamic>>? passages,
    String? kind,
    int? reviewFrom,
    int? reviewTo,
    String? teacherId,
    String? substituteId,
    bool clearSubstitute = false,
  }) async {
    _error = null;

    try {
      final response = await _apiService.put(
        '/recitations/$recitationId',
        {
          if (scheduledDate != null)
            'scheduledDate': scheduledDate.toIso8601String().substring(0, 10),
          if (scheduledTime != null) 'scheduledTime': scheduledTime,
          if (status != null) 'status': status,
          if (notes != null) 'notes': notes,
          if (partNumbers != null)
            'parts': partNumbers.map((n) => {'partNumber': n}).toList(),
          if (passages != null) 'passages': passages,
          if (kind != null) 'kind': kind,
          if (reviewFrom != null && reviewTo != null)
            'reviewRange': {'from': reviewFrom, 'to': reviewTo},
          if (teacherId != null) 'teacherId': teacherId,
          if (clearSubstitute)
            'substituteId': ''
          else if (substituteId != null)
            'substituteId': substituteId,
        },
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchRecitations(status: _statusFilter, refresh: true);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تعديل الموعد';
      notifyListeners();
      return false;
    }
  }

  /// إخفاء موعد من القائمة (أو إعادته) — السجل يبقى وتُحتسب الإحصائيات.
  /// تُعيد null عند النجاح ونص الخطأ عند الفشل.
  Future<String?> archiveRecitation(String recitationId,
      {bool archived = true}) async {
    _error = null;
    try {
      final response = await _apiService.patch(
        '/recitations/$recitationId/archive',
        {'archived': archived},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        _recitations.removeWhere((r) => r.id == recitationId);
        notifyListeners();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في إخفاء الموعد';
    }
  }

  /// إخفاء كل مواعيد حالة واحدة دفعة واحدة (تنظيف القائمة)
  Future<String?> archiveByStatus(String status) async {
    _error = null;
    try {
      final response = await _apiService.post(
        '/recitations/archive',
        {'status': status},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchRecitations(status: _statusFilter, refresh: true);
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في إخفاء المواعيد';
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
