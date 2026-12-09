import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/services/api_service.dart';

/// **لِمَ كان الطلابُ يُخرَجون من حساباتهم «كلّ فترة»؟**
///
/// شكوى صاحب الدار: «كل فترة بيطلع الطلاب والمستخدمين من التطبيق،
/// بيطلعهم برا حسابهم».
///
/// ولم تكن فترةً مضبوطة. عمرُ رمز الدخول خمسَ عشرةَ دقيقة، فالتطبيق
/// يُجدّده عشراتِ المرّات في اليوم. وكان **كلُّ** إخفاقٍ في التجديد
/// يمحو الرموز: انقطاعُ شبكةٍ لحظةً، أو مهلةٌ انتهت، أو `502` من الخادم
/// وهو يُعاد نشرُه. فأوّلُ عثرةٍ تصادف انتهاءَ رمز الدخول تُخرج صاحبَه
/// — ونشرةٌ واحدةٌ تُخرج كلَّ من انتهى رمزُه في تلك الدقائق.
///
/// وهذا حارسُ القاعدة.
void main() {
  group('لا تُمحى الجلسةُ إلّا بردٍّ قاطع', () {
    test('القاطعُ: رمزُ التجديد نفسُه بطل', () {
      expect(isFatalRefreshStatus(401), isTrue);
      expect(isFatalRefreshStatus(403), isTrue);
    });

    test('والخادمُ وهو يُعاد نشرُه ليس قاطعاً', () {
      expect(isFatalRefreshStatus(502), isFalse);
      expect(isFatalRefreshStatus(503), isFalse);
      expect(isFatalRefreshStatus(504), isFalse);
    });

    test('ولا عطبٌ عابرٌ ولا زحام', () {
      expect(isFatalRefreshStatus(500), isFalse);
      expect(isFatalRefreshStatus(429), isFalse);
    });

    /// وهذا هو موضعُ العطب بعينه: كان الشرطُ `statusCode != 200`.
    test('ولا كلُّ ما خالف المئتين', () {
      for (final code in [301, 400, 404, 408, 422, 500, 502, 503, 504]) {
        expect(isFatalRefreshStatus(code), isFalse,
            reason: 'الرمز $code عارضٌ لا يُمحى له حساب');
      }
    });
  });
}
