import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter/foundation.dart';

/// خدمة التخزين الآمن للبيانات الحساسة مثل الـ tokens
///
/// يستخدم Keychain في iOS و EncryptedSharedPreferences في Android
/// لتخزين البيانات بشكل مشفر وآمن
class SecureStorageService {
  // Singleton pattern
  static final SecureStorageService _instance = SecureStorageService._internal();
  factory SecureStorageService() => _instance;
  SecureStorageService._internal();

  late final FlutterSecureStorage _storage;

  /// تهيئة الخدمة
  void init() {
    _storage = const FlutterSecureStorage(
      aOptions: AndroidOptions(
        encryptedSharedPreferences: true,
        // استخدام AES encryption
        keyCipherAlgorithm: KeyCipherAlgorithm.RSA_ECB_PKCS1Padding,
        storageCipherAlgorithm: StorageCipherAlgorithm.AES_GCM_NoPadding,
      ),
      iOptions: IOSOptions(
        // الوصول للبيانات فقط عندما يكون الجهاز مفتوحاً
        accessibility: KeychainAccessibility.first_unlock,
      ),
    );
  }

  // Keys للتخزين
  static const String _accessTokenKey = 'auth_access_token';
  static const String _refreshTokenKey = 'auth_refresh_token';
  static const String _userIdKey = 'user_id';
  static const String _activeProfileKey = 'active_profile_id';
  static const String _profileChoiceKey = 'profile_choice_done';
  static const String _cachedUserKey = 'cached_user';

  /// **رمزُ الجهاز المأذون** — به يُدخَل بالبصمة بلا كلمة سر.
  ///
  /// ولا تُحفَظ كلمةُ المرور مكانَه: هي واحدةٌ يُعيدها الناسُ في مواضعَ
  /// أخرى، ولا تُبطَل عن بُعد إلّا بتغييرها كلِّها. وهذا يُبطَل وحدَه.
  static const String _deviceTokenKey = 'biometric_device_token';

  /// ورقمُ هاتفه — ليس سرّاً، فيُعبَّأ تلقائياً ولا يُكتب في كلّ مرّة
  static const String _lastPhoneKey = 'last_phone';

  /// نسخة مخزَّنة من بيانات المستخدم — تُستخدم لعرض الواجهة فوراً عند
  /// الإقلاع بدل انتظار الشبكة، ثم تُحدَّث من الخادم في الخلفية.
  Future<void> saveCachedUser(String userJson) async {
    try {
      await _storage.write(key: _cachedUserKey, value: userJson);
    } catch (_) {}
  }

  Future<String?> getCachedUser() async {
    try {
      return await _storage.read(key: _cachedUserKey);
    } catch (_) {
      return null;
    }
  }

  Future<void> clearCachedUser() async {
    try {
      await _storage.delete(key: _cachedUserKey);
    } catch (_) {}
  }

  /// الملف النشط (id) — يُرسَل في ترويسة X-Active-Profile
  Future<void> saveActiveProfile(String? profileId) async {
    try {
      if (profileId == null) {
        await _storage.delete(key: _activeProfileKey);
      } else {
        await _storage.write(key: _activeProfileKey, value: profileId);
      }
    } catch (_) {}
  }

  Future<String?> getActiveProfile() async {
    try {
      return await _storage.read(key: _activeProfileKey);
    } catch (_) {
      return null;
    }
  }

  /// **أسُئل صاحبُ الحساب أيَّ ملفٍّ هو؟**
  ///
  /// علامةٌ تُكتب مرّةً بعد الدخول فلا يُسأل في كلّ إقلاع، وتُمحى مع
  /// بقيّة بيانات المصادقة عند الخروج فيُسأل من جديد.
  Future<void> saveProfileChoiceDone() async {
    try {
      await _storage.write(key: _profileChoiceKey, value: '1');
    } catch (_) {}
  }

  Future<bool> isProfileChoiceDone() async {
    try {
      return (await _storage.read(key: _profileChoiceKey)) == '1';
    } catch (_) {
      return false;
    }
  }

  /// حفظ Access Token
  Future<void> saveAccessToken(String token) async {
    try {
      await _storage.write(key: _accessTokenKey, value: token);
      if (kDebugMode) {
        print('✅ Access token saved securely');
      }
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error saving access token: $e');
      }
      rethrow;
    }
  }

  /// الحصول على Access Token
  Future<String?> getAccessToken() async {
    try {
      return await _storage.read(key: _accessTokenKey);
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error reading access token: $e');
      }
      return null;
    }
  }

  /// حذف Access Token
  Future<void> deleteAccessToken() async {
    try {
      await _storage.delete(key: _accessTokenKey);
      if (kDebugMode) {
        print('✅ Access token deleted');
      }
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error deleting access token: $e');
      }
    }
  }

  /// حفظ Refresh Token
  Future<void> saveRefreshToken(String token) async {
    try {
      await _storage.write(key: _refreshTokenKey, value: token);
      if (kDebugMode) {
        print('✅ Refresh token saved securely');
      }
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error saving refresh token: $e');
      }
      rethrow;
    }
  }

  /// الحصول على Refresh Token
  Future<String?> getRefreshToken() async {
    try {
      return await _storage.read(key: _refreshTokenKey);
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error reading refresh token: $e');
      }
      return null;
    }
  }

  /// حذف Refresh Token
  Future<void> deleteRefreshToken() async {
    try {
      await _storage.delete(key: _refreshTokenKey);
      if (kDebugMode) {
        print('✅ Refresh token deleted');
      }
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error deleting refresh token: $e');
      }
    }
  }

  /// حفظ معرف المستخدم
  Future<void> saveUserId(String userId) async {
    try {
      await _storage.write(key: _userIdKey, value: userId);
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error saving user ID: $e');
      }
    }
  }

  /// الحصول على معرف المستخدم
  Future<String?> getUserId() async {
    try {
      return await _storage.read(key: _userIdKey);
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error reading user ID: $e');
      }
      return null;
    }
  }

  /// حفظ بيانات تسجيل الدخول (Access Token + Refresh Token)
  Future<void> saveTokens({
    required String accessToken,
    required String refreshToken,
    String? userId,
  }) async {
    try {
      await Future.wait([
        saveAccessToken(accessToken),
        saveRefreshToken(refreshToken),
        if (userId != null) saveUserId(userId),
      ]);
      if (kDebugMode) {
        print('✅ All tokens saved successfully');
      }
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error saving tokens: $e');
      }
      rethrow;
    }
  }

  /// حذف جميع بيانات المصادقة
  Future<void> clearAuth() async {
    try {
      await Future.wait([
        deleteAccessToken(),
        deleteRefreshToken(),
        _storage.delete(key: _userIdKey),
        _storage.delete(key: _activeProfileKey),
        _storage.delete(key: _profileChoiceKey),
        // مهم: امسح نسخة المستخدم المخزَّنة وإلا عاد الإقلاع السريع
        // ببيانات مستخدم سجّل خروجه
        _storage.delete(key: _cachedUserKey),
      ]);
      if (kDebugMode) {
        print('✅ All auth data cleared');
      }
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error clearing auth data: $e');
      }
    }
  }

  Future<void> saveDeviceToken(String token) async {
    try {
      await _storage.write(key: _deviceTokenKey, value: token);
    } catch (_) {}
  }

  Future<String?> getDeviceToken() async {
    try {
      return await _storage.read(key: _deviceTokenKey);
    } catch (_) {
      return null;
    }
  }

  Future<void> deleteDeviceToken() async {
    try {
      await _storage.delete(key: _deviceTokenKey);
    } catch (_) {}
  }

  Future<void> saveLastPhone(String phone) async {
    try {
      await _storage.write(key: _lastPhoneKey, value: phone);
    } catch (_) {}
  }

  Future<String?> getLastPhone() async {
    try {
      return await _storage.read(key: _lastPhoneKey);
    } catch (_) {
      return null;
    }
  }

  /// حذف جميع البيانات المخزنة
  Future<void> deleteAll() async {
    try {
      await _storage.deleteAll();
      if (kDebugMode) {
        print('✅ All secure storage cleared');
      }
    } catch (e) {
      if (kDebugMode) {
        print('❌ Error clearing secure storage: $e');
      }
    }
  }

  /// التحقق من وجود بيانات مصادقة صالحة
  Future<bool> hasValidAuth() async {
    try {
      final accessToken = await getAccessToken();
      final refreshToken = await getRefreshToken();
      return accessToken != null && refreshToken != null;
    } catch (e) {
      return false;
    }
  }

  // ===== قيم عامة (مثل المحادثات المخفيّة لكل مستخدم) =====

  /// كتابة قيمة نصّية بمفتاح حرّ — للحالات الصغيرة التي لا تستحق حقلاً خاصاً
  Future<void> writeValue(String key, String value) async {
    try {
      await _storage.write(key: key, value: value);
    } catch (_) {}
  }

  Future<String?> readValue(String key) async {
    try {
      return await _storage.read(key: key);
    } catch (_) {
      return null;
    }
  }
}
