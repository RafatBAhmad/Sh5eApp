import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';

/// **بصمةُ الإصبع أو الوجه — حارسُ خزانة الجهاز لا حجّةٌ عند الخادم.**
///
/// فالخادمُ لا يعلم — ولا ينبغي أن يُصدّق — أنّ لمساً وقع. إنّما يعلم
/// أنّ رمزَ الجهاز الذي أصدره جاءه، والبصمةُ هي التي فتحت خزانةَ الجهاز
/// عنه. ولو صُدّق العميلُ في دعوى البصمة لصارت بابَ التفافٍ على
/// المصادقة لا حارساً لها.
///
/// **ولا تُحفَظ كلمةُ المرور خلفها**: هي واحدةٌ يُعيدها الناسُ في مواضعَ
/// أخرى، ومن كسر جهازاً بلغها، ولا تُبطَل عن بُعد إلّا بتغييرها كلِّها.
/// وإنّما يُحفَظ رمزُ الجهاز — يُبطَل وحدَه إن ضاع الجهاز.
class BiometricService {
  static final BiometricService _instance = BiometricService._internal();
  factory BiometricService() => _instance;
  BiometricService._internal();

  final LocalAuthentication _auth = LocalAuthentication();

  /// **أفي الجهاز بصمةٌ مُسجَّلةٌ يُعتَدّ بها؟**
  ///
  /// و`canCheckBiometrics` وحدها لا تكفي: تقول إنّ في الجهاز عتاداً،
  /// لا أنّ صاحبَه سجّل بصمةً فيه. و`isDeviceSupported` تُضيف قفلَ
  /// الجهاز نفسَه (نقشاً أو رمزاً) — وهو مقبولٌ بديلاً، فمن لا قفلَ له
  /// أصلاً لا يُحرَس هاتفُه بشيء.
  Future<bool> isAvailable() async {
    try {
      if (!await _auth.isDeviceSupported()) return false;
      if (await _auth.canCheckBiometrics) {
        final kinds = await _auth.getAvailableBiometrics();
        if (kinds.isNotEmpty) return true;
      }
      return false;
    } on PlatformException {
      return false;
    }
  }

  /// **اسمُ ما في الجهاز** — ليُقال للمستخدم «بصمتك» أو «وجهك» لا لفظاً
  /// عامّاً لا يعرف أيَّهما يُطلَب منه.
  Future<String> label() async {
    try {
      final kinds = await _auth.getAvailableBiometrics();
      if (kinds.contains(BiometricType.face)) return 'بصمة الوجه';
      if (kinds.contains(BiometricType.fingerprint)) return 'بصمة الإصبع';
      return 'قفل الجهاز';
    } on PlatformException {
      return 'قفل الجهاز';
    }
  }

  /// يُطلَب اللمس. ويُردّ `true` إن ثبت أنّه صاحبُ الجهاز.
  ///
  /// **ويُبتلَع كلُّ عطبٍ فيُردّ `false`**: جهازٌ لا بصمةَ فيه، أو
  /// مستخدمٌ ألغى، أو عتادٌ مشغول. والداعي يرجع إلى كلمة السر في
  /// الأحوال كلِّها، فلا معنى لأن يُرمى له خطأٌ يُعالجه في كلّ موضع.
  Future<bool> confirm({required String reason}) async {
    try {
      return await _auth.authenticate(
        localizedReason: reason,
        options: const AuthenticationOptions(
          // ويُقبَل قفلُ الجهاز بديلاً: بصمةٌ مبتلّةٌ لا تُقرأ، فلا
          // يُحبَس صاحبُها خارج حسابه
          biometricOnly: false,
          stickyAuth: true,
          useErrorDialogs: true,
        ),
      );
    } on PlatformException {
      return false;
    }
  }
}
