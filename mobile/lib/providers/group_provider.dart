import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/group_model.dart';
import '../utils/exceptions.dart';

class GroupProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  final List<Group> _groups = [];
  Group? _selectedGroup;
  bool _isLoading = false;
  String? _error;

  List<Group> get groups => _groups;
  Group? get selectedGroup => _selectedGroup;
  bool get isLoading => _isLoading;
  String? get error => _error;

  Future<void> fetchGroups() async {
    _isLoading = true;
    _error = null;
    notifyListeners();

    try {
      final response = await _apiService.get('/groups', requiresAuth: true);

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _groups
          ..clear()
          ..addAll(data.map((json) => Group.fromJson(json)));
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب الحلقات';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// جلب تفاصيل حلقة مع طلابها
  Future<void> fetchGroupDetails(String groupId) async {
    _isLoading = true;
    _selectedGroup = null;
    notifyListeners();

    try {
      final response =
          await _apiService.get('/groups/$groupId', requiresAuth: true);

      if (response['success'] == true) {
        _selectedGroup = Group.fromJson(response['data']);
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب بيانات الحلقة';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<bool> createGroup({
    required String name,
    required String teacherId,
    String? description,
    int? maxStudents,
  }) async {
    _error = null;

    try {
      final response = await _apiService.post(
        '/groups',
        {
          'name': name,
          'teacherId': teacherId,
          if (description != null && description.isNotEmpty)
            'description': description,
          if (maxStudents != null) 'maxStudents': maxStudents,
        },
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchGroups();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في إنشاء الحلقة';
      notifyListeners();
      return false;
    }
  }

  Future<bool> assignStudents(String groupId, List<String> studentIds) async {
    _error = null;

    try {
      final response = await _apiService.post(
        '/groups/$groupId/students',
        {'studentIds': studentIds},
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchGroupDetails(groupId);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في إسناد الطلاب';
      notifyListeners();
      return false;
    }
  }

  Future<bool> removeStudent(String groupId, String studentId) async {
    try {
      final response = await _apiService.delete(
        '/groups/$groupId/students/$studentId',
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchGroupDetails(groupId);
        return true;
      }
      return false;
    } catch (e) {
      _error = 'حدث خطأ في إخراج الطالب';
      notifyListeners();
      return false;
    }
  }

  /// تعديل إعدادات الحلقة — الشيخ يضبط المواعيد وتواريخ الفصل والوصف
  /// (الخادم يفرض حدود ما يجوز له تعديله).
  Future<String?> updateGroupSettings(
    String groupId, {
    List<Map<String, dynamic>>? schedule,
    DateTime? termStart,
    DateTime? termEnd,
    bool clearTerm = false,
    String? description,
    String? name,
    String? image,
    bool clearImage = false,
  }) async {
    try {
      final body = <String, dynamic>{
        if (schedule != null) 'schedule': schedule,
        if (description != null) 'description': description,
        if (name != null) 'name': name,
        if (clearImage) 'image': null else if (image != null) 'image': image,
        if (clearTerm || termStart != null || termEnd != null)
          'term': {
            'startDate': clearTerm ? null : termStart?.toIso8601String(),
            'endDate': clearTerm ? null : termEnd?.toIso8601String(),
          },
      };
      final response = await _apiService.put(
        '/groups/$groupId',
        body,
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchGroupDetails(groupId);
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في تعديل إعدادات الحلقة';
    }
  }

  Future<bool> deleteGroup(String groupId) async {
    try {
      final response =
          await _apiService.delete('/groups/$groupId', requiresAuth: true);

      if (response['success'] == true) {
        _groups.removeWhere((g) => g.id == groupId);
        notifyListeners();
        return true;
      }
      return false;
    } catch (e) {
      _error = 'حدث خطأ في حذف الحلقة';
      notifyListeners();
      return false;
    }
  }

  // ----- الحضور -----

  /// جلب كشف حضور حلقة ليوم معيّن
  Future<Map<String, dynamic>?> fetchAttendanceSheet(
      String groupId, DateTime date) async {
    try {
      final response = await _apiService.get(
        '/attendance/sheet',
        requiresAuth: true,
        queryParams: {
          'groupId': groupId,
          'date': date.toIso8601String().substring(0, 10),
        },
      );

      if (response['success'] == true) {
        return response['data'];
      }
      return null;
    } catch (e) {
      _error = 'حدث خطأ في جلب كشف الحضور';
      notifyListeners();
      return null;
    }
  }

  /// تسجيل حضور جماعي
  Future<bool> markAttendance({
    required String groupId,
    required DateTime date,
    required List<Map<String, dynamic>> records,
  }) async {
    _error = null;

    try {
      final response = await _apiService.post(
        '/attendance',
        {
          'groupId': groupId,
          'date': date.toIso8601String().substring(0, 10),
          'records': records,
        },
        requiresAuth: true,
      );

      return response['success'] == true;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تسجيل الحضور';
      notifyListeners();
      return false;
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
