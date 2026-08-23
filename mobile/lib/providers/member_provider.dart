import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../models/user_model.dart';
import '../utils/exceptions.dart';

/// إدارة أعضاء الدار (طلاب، مشايخ، مشرفون)
class MemberProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();

  final List<User> _members = [];
  bool _isLoading = false;
  String? _error;
  String? _roleFilter;

  List<User> get members => _members;
  bool get isLoading => _isLoading;
  String? get error => _error;
  String? get roleFilter => _roleFilter;

  List<User> get students => _members.where((m) => m.role == 'student').toList();
  List<User> get teachers => _members.where((m) => m.role == 'teacher').toList();

  /// من يصلح للانتساب إلى حلقة: الطلاب، والمشايخ (فالشيخ قد ينتسب
  /// طالباً لحلقة غيره) — لا أولياء الأمور
  List<User> get circleCandidates => _members
      .where((m) => m.role == 'student' || m.role == 'teacher')
      .toList();

  /// المرشّحون لتولّي حلقة كشيخ: المعلّمون + المشرفون + مدير الدار
  List<User> get sheikhCandidates => _members
      .where((m) =>
          m.role == 'teacher' || m.role == 'admin' || m.role == 'super_admin')
      .toList();

  /// من يجوز حجز جلسة تسميع معهم — يحسبها الخادم بنطاق العضو.
  ///
  /// لا نستعمل /users هنا: الشيخ لا يرى فيها إلا الطلاب، والتسميع صار
  /// بين أي عضوين (طالب لطالب، طالب لشيخ، شيخ لشيخ).
  final List<User> _partners = [];
  List<User> get partners => _partners;

  Future<void> fetchPartners() async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final res = await _apiService.get('/recitations/partners',
          requiresAuth: true);
      if (res['success'] == true) {
        final List<dynamic> data = res['data'] ?? const [];
        _partners
          ..clear()
          ..addAll(data.map((j) => User.fromJson(j)));
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر جلب الأعضاء';
    }
    _isLoading = false;
    notifyListeners();
  }

  /// جلب أعضاء الدار (مع فلترة بالدور أو البحث)
  Future<void> fetchMembers({String? role, String? search}) async {
    _isLoading = true;
    _error = null;
    _roleFilter = role;
    notifyListeners();

    try {
      final response = await _apiService.get(
        '/users',
        requiresAuth: true,
        queryParams: {
          'limit': '100',
          if (role != null) 'role': role,
          if (search != null && search.isNotEmpty) 'search': search,
        },
      );

      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        _members
          ..clear()
          ..addAll(data.map((json) => User.fromJson(json)));
      }
    } on AppException catch (e) {
      _error = e.message;
    } catch (e) {
      _error = 'حدث خطأ في جلب الأعضاء';
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  /// إضافة عضو جديد برقم الهاتف
  Future<bool> addMember({
    required String name,
    required String phoneNumber,
    required String role,
    String? groupId,
  }) async {
    _error = null;

    try {
      final response = await _apiService.post(
        '/users',
        {
          'name': name,
          'phoneNumber': phoneNumber,
          'role': role,
          if (groupId != null) 'groupId': groupId,
        },
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchMembers(role: _roleFilter);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في إضافة العضو';
      notifyListeners();
      return false;
    }
  }

  /// تغيير دور عضو
  Future<bool> changeRole(String userId, String role) async {
    _error = null;

    try {
      final response = await _apiService.put(
        '/users/$userId/role',
        {'role': role},
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchMembers(role: _roleFilter);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تغيير الدور';
      notifyListeners();
      return false;
    }
  }

  /// تحديد المستحقات المالية وتجميد/فك تجميد عضوية طالب
  Future<bool> setDues(String studentId,
      {double? amount, bool? frozen, String? note}) async {
    _error = null;
    try {
      final response = await _apiService.put(
        '/users/$studentId/dues',
        {
          if (amount != null) 'amount': amount,
          if (frozen != null) 'frozen': frozen,
          if (note != null) 'note': note,
        },
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchMembers(role: _roleFilter);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تحديث المستحقات';
      notifyListeners();
      return false;
    }
  }

  /// جلب من يصلحون أولياء أمور — ولاية الأمر ليست حكراً على دور «ولي أمر»،
  /// فقد يكون المشرف أو الشيخ أو مدير الدار ولي أمر ابنه في الدار
  Future<List<User>> fetchParents() async {
    try {
      final response = await _apiService.get(
        '/users',
        requiresAuth: true,
        queryParams: {
          'limit': '100',
          'role': 'parent,teacher,admin,super_admin',
        },
      );
      if (response['success'] == true) {
        final List<dynamic> data = response['data'];
        return data.map((json) => User.fromJson(json)).toList();
      }
    } catch (_) {
      // تجاهل — تُعالَج الأخطاء في الواجهة عبر قائمة فارغة
    }
    return [];
  }

  /// تعيين/إزالة ولي أمر لطالب (parentId=null لإزالة الربط)
  Future<bool> setParent(String studentId, String? parentId) async {
    _error = null;

    try {
      final response = await _apiService.put(
        '/users/$studentId',
        {'parentId': parentId},
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await fetchMembers(role: _roleFilter);
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تعيين ولي الأمر';
      notifyListeners();
      return false;
    }
  }

  /// تعديل اسم عضو في الدار (لمدير الدار والمشرف).
  /// تُعيد null عند النجاح ونص الخطأ عند الفشل.
  Future<String?> renameMember(String userId, String name) async {
    final trimmed = name.trim();
    if (trimmed.length < 2) return 'الاسم قصير جداً';
    try {
      final response = await _apiService.put(
        '/users/$userId',
        {'name': trimmed},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchMembers(role: _roleFilter);
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في تعديل الاسم';
    }
  }

  /// ضبط حلقات العضو دفعة واحدة (قد ينتسب لأكثر من حلقة)
  Future<String?> setGroups(String userId, List<String> groupIds) async {
    try {
      final response = await _apiService.put(
        '/users/$userId',
        {'groupIds': groupIds},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchMembers(role: _roleFilter);
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في تعديل حلقات العضو';
    }
  }

  /// إزالة عضو من الدار
  /// تسجيل رصيد الطالب قبل انضمامه للتطبيق: ما حفظه وما سرده.
  /// تُعيد null عند النجاح ونص الخطأ عند الفشل.
  ///
  /// [refresh] يُطفأ حين يُستدعى من خارج شاشة الأعضاء (تقرير الطالب مثلاً)
  /// فلا نُحمّل قائمةً لا تُعرض — وقد لا يملك الشيخ جلبها أصلاً.
  Future<String?> setPriorMemorization(
    String studentId,
    List<int> parts, {
    String? note,
    List<int>? sardParts,
    String? sardNote,
    bool refresh = true,
  }) async {
    try {
      final response = await _apiService.put(
        '/users/$studentId/prior-memorization',
        {
          'parts': parts,
          if (note != null) 'note': note,
          if (sardParts != null) 'sardParts': sardParts,
          if (sardNote != null) 'sardNote': sardNote,
        },
        requiresAuth: true,
      );
      if (response['success'] == true) {
        if (refresh) await fetchMembers(role: _roleFilter);
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في حفظ الرصيد السابق';
    }
  }

  Future<bool> removeMember(String userId) async {
    _error = null;

    try {
      final response = await _apiService.delete(
        '/users/$userId',
        requiresAuth: true,
      );

      if (response['success'] == true) {
        _members.removeWhere((m) => m.id == userId);
        notifyListeners();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في إزالة العضو';
      notifyListeners();
      return false;
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
