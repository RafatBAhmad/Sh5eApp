import 'dart:async';
import 'dart:io' show Platform;
import 'dart:convert';

import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../services/secure_storage_service.dart';
import '../services/push_notification_service.dart';
import '../services/chat_service.dart';
import '../services/biometric_service.dart';
import '../models/user_model.dart';
import '../utils/exceptions.dart';

/// نتيجة الدخول بكلمة السر
enum PasswordLoginResult { success, failed, needsPasswordSetup }

/// Provider للمصادقة والتوثيق
///
/// يدير:
/// - الدخول بكلمة السر، والتسجيل/الاستعادة عبر OTP
/// - حالة المستخدم الحالي والعضويات المتعددة وonboarding
/// - تسجيل جهاز FCM بعد الدخول
class AuthProvider with ChangeNotifier {
  final ApiService _apiService = ApiService();
  final SecureStorageService _secureStorage = SecureStorageService();

  User? _user;
  bool _isLoading = false;
  bool _initialized = false;
  String? _error;

  /// رمز الخطأ الدلالي من الخادم (مثل PHONE_ALREADY_REGISTERED) — تبني
  /// عليه الشاشات تصرّفاً مفهوماً بدل عرض نصّ الخطأ وحسب
  String? _errorCode;

  // ملفات الحساب (المالك + الفرعية) والملف النشط حالياً
  List<dynamic> _profiles = [];
  String? _activeProfileId;
  bool _profileChoiceDone = false;

  User? get user => _user;
  bool get isLoading => _isLoading;
  bool get initialized => _initialized;
  String? get error => _error;
  String? get errorCode => _errorCode;

  /// اسم الدار التي انضمّ إليها في آخر تحقّق برمز دعوة (إن وُجد)
  String? _joinedInstitute;
  String? get joinedInstitute => _joinedInstitute;
  bool get isAuthenticated => _user != null;
  bool get needsOnboarding => _user?.needsOnboarding ?? false;
  bool get institutePending => _user?.institutePending ?? false;

  /// دارُه رُدَّت — وهي حالٌ غيرُ الانتظار وإن جمعهما `institutePending`:
  /// المنتظِرُ يُنتظَر به، والمردودُ لا يأتيه بعد الردّ شيء، فله بابُ
  /// إنشاء دارٍ أخرى.
  bool get instituteRejected => _user?.instituteApprovalStatus == 'rejected';
  List<dynamic> get profiles => _profiles;
  String? get activeProfileId => _activeProfileId;

  /// **أيُّ ملفٍّ أنت؟**
  ///
  /// حسابٌ فيه أكثرُ من ملفٍّ ولم يُسأل صاحبُه بعد الدخول يقع على
  /// المالك صامتاً. وأبٌ أنشأ لابنه حساباً من هاتفه ثمّ جعل نفسَه
  /// ملفّاً فرعيّاً فيه يدخل برقمه **فيقع على ابنه**: فيرى طالباً
  /// واحداً ويظنّ بقيّة أبنائه ضاعوا من التطبيق.
  ///
  /// ومن كان على ملفٍّ فرعيٍّ أصلاً فقد اختار، فلا يُسأل.
  bool get needsProfileChoice =>
      (_user?.profilesCount ?? 1) > 1
      && !_profileChoiceDone
      && _activeProfileId == null;

  /// يُنادى حين يختار صاحبُ الحساب ملفَّه — فلا يُسأل في كلّ إقلاع
  Future<void> markProfileChosen() async {
    _profileChoiceDone = true;
    await _secureStorage.saveProfileChoiceDone();
    notifyListeners();
  }

  void _setLoading(bool value) {
    _isLoading = value;
    notifyListeners();
  }

  /// طلب OTP لرقم الهاتف (بصيغة E.164 مثل +966501234567)
  /// [intent] = 'register' يجعل الخادم يرفض الرقم الذي له حساب بالفعل،
  /// بدل أن يمضي المستخدم في المسار كاملاً ثم يجد نفسه في حسابه القديم.
  Future<bool> requestOTP(String phoneNumber, {String? intent}) async {
    _isLoading = true;
    _error = null;
    _errorCode = null;
    notifyListeners();

    try {
      final response = await _apiService.post('/auth/request-otp', {
        'phoneNumber': phoneNumber,
        if (intent != null) 'intent': intent,
      });

      _setLoading(false);
      return response['success'] == true;
    } on AppException catch (e) {
      _error = e.message;
      _errorCode = e.code;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ غير متوقع';
      _setLoading(false);
      return false;
    }
  }

  /// الدخول الاعتيادي: رقم الجوال + كلمة السر
  /// ــــــ الدخولُ بالبصمة ــــــ
  ///
  /// **والبصمةُ تفتح خزانةَ الجهاز، والرمزُ هو الذي يُدخِل.** فالخادمُ
  /// لا يُصدّق دعوى لمسٍ من العميل، وإنّما يعرف رمزاً أصدره هو.

  final BiometricService _biometrics = BiometricService();

  /// أَمُفعَّلٌ الدخولُ بالبصمة على هذا الجهاز؟ (أي: أَثَمَّ رمزٌ محفوظ)
  Future<bool> biometricEnabled() async =>
      (await SecureStorageService().getDeviceToken()) != null;

  Future<bool> biometricAvailable() => _biometrics.isAvailable();

  /// اسمُ ما في الجهاز: «بصمة الإصبع» أو «بصمة الوجه»
  Future<String> biometricLabel() => _biometrics.label();

  /// رقمُه المحفوظ — يُعبَّأ في شاشة الدخول
  Future<String?> lastPhone() => SecureStorageService().getLastPhone();

  /// **تفعيلُه**: تُطلَب البصمةُ أوّلاً — فمن لا يُثبت أنّه صاحبُ الجهاز
  /// لا يُفتَح له بابٌ يدخل منه بعد اليوم بلا كلمة سر.
  Future<bool> enableBiometric() async {
    _error = null;
    if (!await _biometrics.isAvailable()) {
      _error = 'لا بصمةَ مُسجَّلةٌ في هذا الجهاز';
      notifyListeners();
      return false;
    }
    final label = await _biometrics.label();
    if (!await _biometrics.confirm(reason: 'أكّد $label لتفعيل الدخول بها')) {
      return false;
    }
    try {
      final res = await _apiService.post('/auth/devices', {
        'name': _user?.name ?? 'جهاز',
        'platform': Platform.isIOS ? 'ios' : 'android',
      }, requiresAuth: true);
      if (res['success'] == true) {
        await SecureStorageService()
            .saveDeviceToken('${res['data']['deviceToken']}');
        notifyListeners();
        return true;
      }
      _error = res['message']?.toString();
    } on AppException catch (e) {
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر تفعيل الدخول بالبصمة';
    }
    notifyListeners();
    return false;
  }

  /// **وإطفاؤه يُبطل الرمزَ عند الخادم أيضاً** — ولا يُكتفى بمحوه من
  /// الجهاز: رمزٌ مُلقىً في القاعدة ستّةَ أشهر بابُ دخولٍ قائم.
  Future<void> disableBiometric() async {
    final token = await SecureStorageService().getDeviceToken();
    await SecureStorageService().deleteDeviceToken();
    if (token != null) {
      try {
        // ويُبطَل بالرمز نفسِه لا بمعرّفٍ لم يُحفَظ
        await _apiService.post('/auth/devices/revoke-mine', {
          'deviceToken': token,
        }, requiresAuth: true);
      } catch (_) {
        // وإن تعذّر فالرمزُ ممحوٌّ من الجهاز على كلّ حال، ويبقى في
        // «أجهزتي» ليُبطَل بيده
      }
    }
    notifyListeners();
  }

  /// **الدخولُ به**: تُطلَب البصمةُ فيُفتَح الرمزُ فيُرسَل.
  Future<bool> loginWithBiometric() async {
    _error = null;
    final token = await SecureStorageService().getDeviceToken();
    if (token == null) return false;

    final label = await _biometrics.label();
    if (!await _biometrics.confirm(reason: 'أكّد $label للدخول إلى حسابك')) {
      return false;
    }

    _setLoading(true);
    try {
      final res = await _apiService.post('/auth/devices/login', {
        'deviceToken': token,
      });
      if (res['success'] == true) {
        await _apiService.saveTokens(
          accessToken: res['data']['accessToken'],
          refreshToken: res['data']['refreshToken'],
          userId: res['data']['user']['id'],
        );
        _user = null;
        await getCurrentUser();
        _setLoading(false);
        return _user != null;
      }
      /**
       * **ورمزٌ ردّه الخادمُ يُمحى من الجهاز.**
       *
       * فقد أُبطل — ضاع الجهازُ فأُبطل من «أجهزتي»، أو عُيّنت كلمةُ سرٍّ
       * جديدةٌ للحساب فأُنهيت جلساتُه، أو انقضى أجلُه. ولو بقي لَعُرض
       * زرُّ البصمة في كلّ مرّة ثمّ رُدّ صاحبُه بلا سبب.
       */
      await SecureStorageService().deleteDeviceToken();
      _error = res['message']?.toString();
    } on AppException catch (e) {
      // وعطبُ الشبكة لا يُبطل الرمز: الخادمُ لم يقل فيه شيئاً
      _error = e.message;
    } catch (_) {
      _error = 'تعذّر الدخول بالبصمة';
    }
    _setLoading(false);
    return false;
  }

  Future<PasswordLoginResult> loginWithPassword({
    required String phoneNumber,
    required String password,
  }) async {
    _isLoading = true;
    _error = null;
    _errorCode = null;
    notifyListeners();

    try {
      final response = await _apiService.post('/auth/login', {
        'phoneNumber': phoneNumber,
        'password': password,
      });

      if (response['success'] == true) {
        // ورقمُه يُحفَظ فيُعبَّأ في المرّة القادمة — ليس سرّاً فلا ثمنَ له
        await SecureStorageService().saveLastPhone(phoneNumber);
        await _apiService.saveTokens(
          accessToken: response['data']['accessToken'],
          refreshToken: response['data']['refreshToken'],
          userId: response['data']['user']['id'],
        );
        // **ردُّ الدخول ليس مستخدماً حاضراً.** ينقصه حالُ الدار (أمعلَّقةٌ
        // هي أم مرفوضة) كما تنقصه الصور، ولو أُسنِد لَقرأه الموجّهُ —
        // وهو يُنصت للمزوّد — داراً مقبولة، فعبَر صاحبُ الدار المعلّقة إلى
        // الرئيسية لحظةً ثم رُدّ إلى الانتظار. فيُنتظَر `/auth/me` ونحن
        // على شاشة الدخول: لا يرى الداخلُ إلّا مؤشّرَ التحميل.
        _user = null;
        _error = null;
        await getCurrentUser();
        if (_user == null) {
          // تعذّرت الشبكةُ بعد أن صحّ الدخول: ردُّ الدخول خيرٌ من بابٍ لا
          // يُفتح. ولا يُبعَث إن كانت الجلسةُ هي الساقطة — تلك تُسجّل
          // الخروجَ وتمحو الخطأ، فلا يُستأنَف مستخدمٌ بلا رموز.
          if (_error == null) {
            _setLoading(false);
            return PasswordLoginResult.failed;
          }
          _user = User.fromJson(response['data']['user']);
          _error = null;
        }
        PushNotificationService().registerDeviceToken();
        _setLoading(false);
        return PasswordLoginResult.success;
      }

      _setLoading(false);
      return PasswordLoginResult.failed;
    } on UnauthorizedException catch (e) {
      _setLoading(false);
      // حساب بلا كلمة سر بعد — يدخل بالكود ويعيّنها
      if (e.message.contains('رمز التحقق')) {
        return PasswordLoginResult.needsPasswordSetup;
      }
      _error = e.message;
      return PasswordLoginResult.failed;
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
      return PasswordLoginResult.failed;
    } catch (e) {
      _error = 'حدث خطأ في تسجيل الدخول';
      _setLoading(false);
      return PasswordLoginResult.failed;
    }
  }

  /// التحقق من OTP: تسجيل حساب جديد (password) أو استعادة كلمة سر (newPassword)
  Future<bool> verifyOTP({
    required String phoneNumber,
    required String otp,
    String? name,
    String? password,
    String? newPassword,
    String? instituteInviteCode,
    String? intent,
  }) async {
    _isLoading = true;
    _error = null;
    _errorCode = null;
    notifyListeners();

    try {
      _joinedInstitute = null; // لا نعرض انضمام محاولة سابقة

      final data = <String, dynamic>{
        'phoneNumber': phoneNumber,
        'otp': otp,
        if (intent != null) 'intent': intent,
      };

      if (name != null && name.isNotEmpty) data['name'] = name;
      if (password != null && password.isNotEmpty) data['password'] = password;
      if (newPassword != null && newPassword.isNotEmpty) {
        data['newPassword'] = newPassword;
      }
      if (instituteInviteCode != null && instituteInviteCode.isNotEmpty) {
        data['instituteInviteCode'] = instituteInviteCode;
      }

      final response = await _apiService.post('/auth/verify-otp', data);

      if (response['success'] == true) {
        // اسم الدار التي انضمّ إليها برمز الدعوة الآن (إن انضمّ) — تعرضه
        // الشاشة، وكان الانضمام يتمّ بلا أن يُخبَر به أحد
        _joinedInstitute = response['data']['joinedInstitute']?.toString();
        final accessToken = response['data']['accessToken'];
        final refreshToken = response['data']['refreshToken'];
        final userData = response['data']['user'];

        await _apiService.saveTokens(
          accessToken: accessToken,
          refreshToken: refreshToken,
          userId: userData['id'],
        );

        // وكذلك ردُّ التحقق: ينقصه حالُ الدار والصور (انظر `loginWithPassword`)
        _user = null;
        _error = null;
        await getCurrentUser();
        if (_user == null) {
          if (_error == null) {
            _setLoading(false);
            return false;
          }
          _user = User.fromJson(userData);
          _error = null;
        }

        // تسجيل الجهاز للإشعارات الفورية (لا يفشل الدخول عند تعذّره)
        PushNotificationService().registerDeviceToken();

        _setLoading(false);
        return true;
      }

      _setLoading(false);
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _errorCode = e.code;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ في التحقق من الرمز';
      _setLoading(false);
      return false;
    }
  }

  /// إنشاء دار جديدة (يصبح المستخدم مديرها)
  Future<bool> createInstitute({
    required String name,
    String? description,
  }) async {
    _isLoading = true;
    _error = null;
    _errorCode = null;
    notifyListeners();

    try {
      final response = await _apiService.post(
        '/institutes',
        {
          'name': name,
          if (description != null && description.isNotEmpty)
            'description': description,
        },
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }

      _setLoading(false);
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ في إنشاء الدار';
      _setLoading(false);
      return false;
    }
  }

  /// مغادرة الدار النشطة (المدير لا يستطيع)
  Future<bool> leaveInstitute() async {
    _error = null;
    try {
      final response = await _apiService.post(
        '/institutes/leave',
        {},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في مغادرة الدار';
      notifyListeners();
      return false;
    }
  }

  /// تبديل الدار النشطة لعضوية أخرى
  Future<bool> switchInstitute(String instituteId) async {
    _error = null;
    try {
      // الدار تتبدّل فتتبدّل غرف المحادثات — ننهي الجلسة القديمة
      await ChatService.instance.reset();
      final response = await _apiService.post(
        '/institutes/switch',
        {'instituteId': instituteId},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تبديل الدار';
      notifyListeners();
      return false;
    }
  }

  /// الانضمام لدار برمز الدعوة
  Future<bool> joinInstitute(String inviteCode) async {
    _isLoading = true;
    _error = null;
    _errorCode = null;
    notifyListeners();

    try {
      final response = await _apiService.post(
        '/institutes/join',
        {'inviteCode': inviteCode},
        requiresAuth: true,
      );

      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }

      _setLoading(false);
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _setLoading(false);
      return false;
    } catch (e) {
      _error = 'حدث خطأ في الانضمام للدار';
      _setLoading(false);
      return false;
    }
  }

  /// الحصول على بيانات المستخدم الحالي.
  /// [silent] للتحديث الخلفي بعد الإقلاع السريع: لا يغيّر حالة التحميل ولا
  /// يعرض خطأً عند تعذّر الشبكة (تبقى البيانات المخزَّنة معروضة).
  Future<void> getCurrentUser({bool silent = false}) async {
    if (!silent) {
      _isLoading = true;
      notifyListeners();
    }

    try {
      final response = await _apiService.get('/auth/me', requiresAuth: true);

      if (response['success'] == true) {
        _user = User.fromJson(response['data']);
        // خزّن نسخة للإقلاع السريع في المرة القادمة
        unawaited(
            _secureStorage.saveCachedUser(jsonEncode(response['data'])));
        if (silent) notifyListeners();
      }

      if (!silent) _setLoading(false);
    } on SessionExpiredException {
      // الجلسة منتهية — نسجّل الخروج حتى في الوضع الصامت
      await logout();
    } on AppException catch (e) {
      if (silent) return; // نُبقي البيانات المخزَّنة بلا إزعاج
      _error = e.message;
      _setLoading(false);
    } catch (e) {
      if (silent) return;
      _error = 'حدث خطأ في جلب بيانات المستخدم';
      _setLoading(false);
    }
  }

  // ============ ملفات الحساب المتعددة ============

  /// جلب ملفات الحساب (المالك + الملفات الفرعية بأسماء مختلفة)
  Future<void> loadProfiles() async {
    try {
      final res = await _apiService.get('/auth/profiles', requiresAuth: true);
      if (res['success'] == true) {
        _profiles = res['data'] ?? [];
        _activeProfileId ??= await _secureStorage.getActiveProfile();
        notifyListeners();
      }
    } catch (_) {}
  }

  /// إنشاء ملف فرعي جديد باسم مختلف تحت نفس الحساب
  Future<bool> createProfile(String name) async {
    _error = null;
    try {
      final res = await _apiService.post(
          '/auth/profiles', {'name': name}, requiresAuth: true);
      if (res['success'] == true) {
        await loadProfiles();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'حدث خطأ في إنشاء الملف';
      notifyListeners();
      return false;
    }
  }

  /// حذف ملف فرعي
  Future<bool> deleteProfile(String id) async {
    _error = null;
    try {
      final res =
          await _apiService.delete('/auth/profiles/$id', requiresAuth: true);
      if (res['success'] == true) {
        if (_activeProfileId == id) await switchProfile(null);
        await loadProfiles();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'حدث خطأ في حذف الملف';
      notifyListeners();
      return false;
    }
  }

  /// التبديل إلى ملف آخر (null = المالك) — يحفظ الاختيار ويعيد تحميل المستخدم
  Future<void> switchProfile(String? profileId) async {
    _activeProfileId = profileId;
    await _secureStorage.saveActiveProfile(profileId);
    // إنهاء جلسة المحادثات أولاً: بدونها تبقى هوية Firebase للملف السابق
    // فيرى الملف الجديد غرفه ويكتب فيها باسمه
    await ChatService.instance.reset();
    await getCurrentUser();
    // إعادة تحميل الإشعارات وبيانات الدار تتم في الشاشات المعنية
  }

  /// تغيير كلمة سر الحساب. [currentPassword] مطلوبة لمن له كلمة سر.
  Future<bool> changePassword({
    String? currentPassword,
    required String newPassword,
  }) async {
    _error = null;
    _errorCode = null;
    try {
      final res = await _apiService.post(
        '/auth/change-password',
        {
          if (currentPassword != null && currentPassword.isNotEmpty)
            'currentPassword': currentPassword,
          'newPassword': newPassword,
        },
        requiresAuth: true,
      );
      if (res['success'] == true) {
        // الحساب صار له كلمة سر الآن إن لم تكن له
        await getCurrentUser();
        return true;
      }
      _error = res['message']?.toString();
      return false;
    } on AppException catch (e) {
      _error = e.message;
      _errorCode = e.code;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تغيير كلمة السر';
      notifyListeners();
      return false;
    }
  }

  /// تحديث الملف الشخصي (الاسم و/أو الصورة الشخصية كـ Data URI)
  Future<bool> updateProfile(
      {String? name, String? avatar, String? whatsapp}) async {
    _error = null;
    try {
      final response = await _apiService.put(
        '/users/me',
        {
          if (name != null) 'name': name,
          if (avatar != null) 'avatar': avatar,
          if (whatsapp != null) 'whatsapp': whatsapp,
        },
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تحديث الملف الشخصي';
      notifyListeners();
      return false;
    }
  }

  /// تحديث شعار الدار النشطة (للمشرف/المدير) — logo كـ Data URI
  Future<bool> updateInstituteLogo(String logo) async {
    _error = null;
    try {
      final response = await _apiService.put(
        '/institutes/me',
        {'logo': logo},
        requiresAuth: true,
      );
      if (response['success'] == true) {
        await getCurrentUser();
        return true;
      }
      return false;
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (e) {
      _error = 'حدث خطأ في تحديث شعار الدار';
      notifyListeners();
      return false;
    }
  }

  /// حذف الحساب نهائياً مع كل بياناته (متطلّب App Store 5.1.1(v)).
  /// عند النجاح تُمسح الجلسة محلياً كما في تسجيل الخروج تماماً.
  Future<bool> deleteAccount({
    required String confirm,
    String? password,
  }) async {
    _error = null;
    try {
      final res = await _apiService.post(
        '/auth/delete-account',
        {
          'confirm': confirm,
          if (password != null && password.isNotEmpty) 'password': password,
        },
        requiresAuth: true,
      );
      if (res['success'] != true) {
        _error = res['message']?.toString() ?? 'تعذّر حذف الحساب';
        notifyListeners();
        return false;
      }
    } on AppException catch (e) {
      _error = e.message;
      notifyListeners();
      return false;
    } catch (_) {
      _error = 'تعذّر الاتصال بالخادم';
      notifyListeners();
      return false;
    }

    // الحساب حُذف على الخادم — ننظّف كل أثر محلي (نفس مسار الخروج)
    await _apiService.clearTokens();
    _user = null;
    _error = null;
    _profiles = [];
    _activeProfileId = null;
    _profileChoiceDone = false;
    notifyListeners();
    return true;
  }

  /// تسجيل الخروج
  Future<void> logout() async {
    try {
      final refreshToken = await _apiService.getRefreshToken();
      final fcmToken = await PushNotificationService().getToken();

      if (refreshToken != null) {
        await _apiService.post(
          '/auth/logout',
          {
            'refreshToken': refreshToken,
            if (fcmToken != null) 'fcmToken': fcmToken,
          },
          requiresAuth: true,
        );
      }
    } catch (e) {
      // تجاهل أخطاء الخادم — سنحذف البيانات محلياً على أي حال
    } finally {
      await _apiService.clearTokens();
      // جلسة Firebase للمحادثات لا تنتهي مع رموز الخادم — ولو بقيت لرأى
      // من يدخل بعده على الجهاز نفسه غرفه ورسائله
      await ChatService.instance.reset();
      _user = null;
      _error = null;
      _profiles = [];
      _activeProfileId = null;
      _profileChoiceDone = false;
      notifyListeners();
    }
  }

  /// التحقق من وجود جلسة نشطة عند إقلاع التطبيق
  Future<bool> checkAuth() async {
    try {
      final hasAuth = await _secureStorage.hasValidAuth();
      if (hasAuth) {
        // استعد الملف النشط قبل جلب المستخدم كي تُرسَل الترويسة صحيحة
        _activeProfileId = await _secureStorage.getActiveProfile();
        _profileChoiceDone = await _secureStorage.isProfileChoiceDone();

        // مسار سريع: اعرض آخر بيانات مستخدم مخزَّنة فوراً بدل انتظار
        // الشبكة، ثم حدّثها من الخادم في الخلفية (يختصر ثواني الإقلاع).
        final cached = await _secureStorage.getCachedUser();
        if (cached != null && cached.isNotEmpty) {
          try {
            final saved =
                User.fromJson(jsonDecode(cached) as Map<String, dynamic>);

            // **والمحجوزُ لا يُقلع من المخزون.** التحديثُ الصامت يبتلع
            // عطبَ الشبكة ويُبقي المخزونَ معروضاً — وهو حسنٌ لمن حالُه
            // مستقرّة، وشرٌّ لمن كان محبوساً في شاشةِ انتظار: هي بعينها
            // الحالُ التي يُنتظَر تغيّرُها من الخادم، فلو صمَت العطبُ بقي
            // ينظر إلى حجزٍ رُفع عنه من أيام. فيُسأل الخادمُ ويُنتظَر جوابه.
            if (saved.institutePending) {
              await getCurrentUser();
              // فإن تعذّرت الشبكةُ عاد المخزونُ خيرَ الموجود — ولا يعود
              // إن كانت الجلسةُ هي التي انتهت: تلك تُسجّل الخروجَ وتمحو
              // الخطأ، فلا يُبعَث المستخدمُ بعد محو رموزه.
              if (_user == null && _error != null) _user = saved;
              _initialized = true;
              notifyListeners();
              return _user != null;
            }

            _user = saved;
            _initialized = true;
            notifyListeners();
            // تحديث صامت بالخلفية (يسجّل الخروج تلقائياً إن انتهت الجلسة)
            unawaited(getCurrentUser(silent: true));
            return true;
          } catch (_) {
            // بيانات مخزَّنة تالفة — نتجاهلها ونكمل بالمسار الاعتيادي
          }
        }

        await getCurrentUser();
      }
      _initialized = true;
      notifyListeners();
      return _user != null;
    } catch (e) {
      _initialized = true;
      notifyListeners();
      return false;
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
