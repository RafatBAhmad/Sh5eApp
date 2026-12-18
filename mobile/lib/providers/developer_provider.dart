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
    String? password,
  }) async {
    try {
      final response = await _apiService.post(
        '/admin/users',
        {
          'name': name,
          'phoneNumber': phoneNumber,
          'role': role,
          if (instituteId != null) 'instituteId': instituteId,
          if (password != null && password.isNotEmpty) 'password': password,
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

  // ===== إدارة الحسابات (تجميد / حذف مؤجَّل / حذف نهائي) =====

  List<Map<String, dynamic>> _accounts = [];
  bool _accountsLoading = false;
  String _accountsSearch = '';

  List<Map<String, dynamic>> get accounts => _accounts;
  bool get accountsLoading => _accountsLoading;
  String get accountsSearch => _accountsSearch;

  Future<void> fetchAccounts({String? search}) async {
    _accountsSearch = search ?? _accountsSearch;
    _accountsLoading = true;
    notifyListeners();
    try {
      final response = await _apiService.get(
        '/admin/accounts',
        requiresAuth: true,
        queryParams: {
          'limit': '50',
          if (_accountsSearch.isNotEmpty) 'search': _accountsSearch,
        },
      );
      if (response['success'] == true) {
        _accounts = List<Map<String, dynamic>>.from(response['data'] ?? const []);
      }
    } catch (_) {
      // نُبقي القائمة السابقة ونُظهر حالة عدم التحميل
    } finally {
      _accountsLoading = false;
      notifyListeners();
    }
  }

  /// إجراء على حساب: freeze / unfreeze / request-deletion / cancel-deletion
  Future<String?> _accountAction(String userId, String action) async {
    try {
      final response = await _apiService.post(
        '/admin/accounts/$userId/$action',
        const {},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchAccounts();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في تنفيذ الإجراء';
    }
  }

  /// منحُ رصيدِ «شيخي AI» أو اشتراكه لعضو.
  ///
  /// **وهذا هو البابُ الوحيد الذي يدخل منه الرصيد.** وكان المسارُ في
  /// الخادم بلا زرٍّ يفتحه، فيبقى كلُّ حسابٍ على صفره ولا تُجرَّب الميزةُ
  /// أصلاً — وهي العلّة التي تتكرّر في هذا المستودع: ميزةٌ تُبنى ولا
  /// يُفتَح لها باب.
  ///
  /// والسالبُ يسحب: `minutes: -30` تُنقص نصفَ ساعة، ولا ينزل الرصيد
  /// تحت الصفر.
  Future<String?> grantAi(String userId, {int? minutes, int? months}) async {
    try {
      final response = await _apiService.post(
        '/ai/grant',
        {
          'userId': userId,
          if (minutes != null && minutes != 0) 'minutes': minutes,
          if (months != null && months != 0) 'months': months,
        },
        requiresAuth: true,
      );
      if (response['success'] == true) {
        // تُعاد القراءةُ ليُرى أثرُ المنح في القائمة فوراً
        await fetchAccounts();
        return null;
      }
      return response['message'] ?? 'تعذّر المنح';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'تعذّر منح الرصيد';
    }
  }

  Future<String?> freezeAccount(String id) => _accountAction(id, 'freeze');
  Future<String?> unfreezeAccount(String id) => _accountAction(id, 'unfreeze');
  Future<String?> scheduleAccountDeletion(String id) =>
      _accountAction(id, 'request-deletion');
  Future<String?> cancelAccountDeletion(String id) =>
      _accountAction(id, 'cancel-deletion');

  /// **كلمةُ سرٍّ جديدةٍ لحسابٍ نسي صاحبُه كلمتَه** — بلا القديمة.
  ///
  /// وتُنهى جلساتُه كلُّها في الخادم: فهذا بابُ «فقدتُها»، واحتمالُ أن
  /// يكون غيرُ صاحبها قد دخلها قائم.
  Future<String?> setAccountPassword(String id, String newPassword) async {
    try {
      final res = await _apiService.put(
        '/admin/accounts/$id/password',
        {'newPassword': newPassword},
        requiresAuth: true,
      );
      if (res['success'] == true) {
        await fetchAccounts();
        return null;
      }
      return res['message']?.toString() ?? 'تعذّر تعيين كلمة السر';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'تعذّر تعيين كلمة السر';
    }
  }

  /// حذف نهائي فوري — لا رجعة فيه
  /// حذف دار نهائياً الآن بلا مهلة — يُشترط كتابة اسمها كما هو
  Future<String?> deleteInstituteNow(String id, String confirmName) async {
    try {
      final response = await _apiService.delete(
        '/admin/institutes/$id',
        requiresAuth: true,
        body: {'confirmName': confirmName},
      );
      if (response['success'] == true) {
        await fetchInstitutes();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في حذف الدار';
    }
  }

  Future<String?> deleteAccountNow(String id) async {
    try {
      final response =
          await _apiService.delete('/admin/accounts/$id', requiresAuth: true);
      if (response['success'] == true) {
        await fetchAccounts();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في حذف الحساب';
    }
  }

  // ===== الباقات والتجميد والحذف المؤجَّل =====

  /// إجراء بسيط على دار: freeze / unfreeze / request-deletion / cancel-deletion
  Future<String?> _instituteAction(String instituteId, String action,
      [Map<String, dynamic>? body]) async {
    try {
      final response = await _apiService.post(
        '/admin/institutes/$instituteId/$action',
        body ?? const {},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await fetchInstitutes();
        return null;
      }
      return response['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في تنفيذ الإجراء';
    }
  }

  Future<String?> freezeInstitute(String id, {String? notes}) =>
      _instituteAction(id, 'freeze', {if (notes != null) 'notes': notes});

  Future<String?> unfreezeInstitute(String id) =>
      _instituteAction(id, 'unfreeze');

  Future<String?> requestDeletion(String id) =>
      _instituteAction(id, 'request-deletion');

  Future<String?> cancelDeletion(String id) =>
      _instituteAction(id, 'cancel-deletion');

  /// تفعيل باقة: monthly / yearly / lifetime / free
  Future<String?> activatePlan({
    required String instituteId,
    required String plan,
    num? amountPaid,
    DateTime? startDate,
    String? notes,
  }) =>
      _instituteAction(instituteId, 'activate', {
        'plan': plan,
        if (amountPaid != null) 'amountPaid': amountPaid,
        if (startDate != null) 'startDate': startDate.toIso8601String(),
        if (notes != null) 'notes': notes,
      });

  // ===== إعدادات المنصة (الأسعار والمدد ورقم التواصل) =====
  Map<String, dynamic>? _settings;
  Map<String, dynamic>? get settings => _settings;

  Future<void> fetchSettings() async {
    try {
      final res = await _apiService.get('/admin/settings', requiresAuth: true);
      if (res['success'] == true) {
        _settings = Map<String, dynamic>.from(res['data'] as Map);
        notifyListeners();
      }
    } catch (_) {}
  }

  Future<String?> updateSettings(Map<String, dynamic> body) async {
    try {
      final res =
          await _apiService.put('/admin/settings', body, requiresAuth: true);
      if (res['success'] == true) {
        _settings = Map<String, dynamic>.from(res['data'] as Map);
        notifyListeners();
        return null;
      }
      return res['message'] ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'حدث خطأ في تحديث الإعدادات';
    }
  }

  // ===== استهلاك شيخي AI (الفاتورة لا الرصيد) =====
  Map<String, dynamic>? _aiUsage;
  Map<String, dynamic>? get aiUsage => _aiUsage;

  Future<String?> fetchAiUsage() async {
    try {
      final res = await _apiService.get('/ai/usage', requiresAuth: true);
      if (res['success'] == true) {
        _aiUsage = Map<String, dynamic>.from(res['data'] as Map);
        notifyListeners();
        return null;
      }
      return res['message']?.toString() ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'تعذّر جلب الاستهلاك';
    }
  }

  /// فحصُ الوصل بخدمة التجويد — جوابُه يُعرَض كما هو ولا يُفسَّر هنا
  Map<String, dynamic>? _tajweedService;
  Map<String, dynamic>? get tajweedService => _tajweedService;

  Future<String?> checkTajweedService() async {
    try {
      final res = await _apiService.get('/ai/tajweed-service',
          requiresAuth: true);
      if (res['success'] == true) {
        _tajweedService = Map<String, dynamic>.from(res['data'] as Map);
        notifyListeners();
        return null;
      }
      return res['message']?.toString() ?? 'حدث خطأ';
    } on AppException catch (e) {
      return e.message;
    } catch (_) {
      return 'تعذّر فحصُ الخدمة';
    }
  }

  // ===== طلبات إنشاء الدور (موافقة/رفض) =====
  List<dynamic> _pending = [];
  List<dynamic> get pending => _pending;

  /// سجلُّ المردودة — والردُّ كان يُنفَّذ فيختفي أثرُه من اللوحة: لا
  /// يُعرَف من رُدَّ ولا متى ولا بأيّ سبب، ولا يُراجَع إن تبيّن أنّه في
  /// غير موضعه. وصاحبُه يُخبَر به، فمن حقّ الإدارة أن ترى ما أخبرَته به.
  List<dynamic> _rejectedRequests = [];
  List<dynamic> get rejectedRequests => _rejectedRequests;

  Future<void> fetchPending() async {
    try {
      final response = await _apiService.get(
          '/admin/institutes/pending', requiresAuth: true);
      if (response['success'] == true) {
        _pending = response['data'] ?? [];
        _rejectedRequests = response['rejected'] ?? [];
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
