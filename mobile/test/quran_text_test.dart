import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/services/quran_text_service.dart';

/// المصحفُ المرفق: فصلُ البسملة، واختيارُ الرسم الصحيح لكلّ غرض.
///
/// **وموضعُ الخطر فصلُ البسملة.** هي مُقحَمةٌ في أوّل كلِّ سورةٍ سوى
/// الفاتحة والتوبة، فإن لم تُفصَل تلا الطالبُ «الكهف ١» فقُوبلت تلاوتُه
/// ببسملةٍ لم يُطلَب منه أن يقولها — فأربعُ كلماتٍ متروكة في كلّ مرّة.
/// وإن فُصلت حيث لا بسملة ضاع أوّلُ الآية.
void main() {
  final service = QuranTextService.instance;

  setUpAll(() {
    final raw = File('assets/quran.json').readAsStringSync();
    service.adopt(Map<String, dynamic>.from(jsonDecode(raw) as Map));
  });

  test('فيه مئةٌ وأربع عشرة سورة', () {
    expect(service.surahs, hasLength(114));
    expect(service.surah(18)?.name, 'الكهف');
    expect(service.surah(18)?.ayahs, 110);
    expect(service.surah(115), isNull);
  });

  test('البسملةُ آيةُ الفاتحة الأولى فتبقى', () {
    expect(service.uthmani(1, 1), startsWith('بِسْمِ'));
  });

  test('البسملةُ تُفصَل عن أوّل سائر السور', () {
    // الكهف تبدأ بـ«ٱلْحَمْدُ لِلَّهِ ٱلَّذِىٓ أَنزَلَ» لا بالبسملة
    expect(service.uthmani(18, 1), isNot(startsWith('بِسْمِ')));
    expect(service.simple(18, 1), startsWith('الْحَمْدُ'));
  });

  test('وتبقى في التوبة لأنّها ليست فيها أصلاً', () {
    expect(service.simple(9, 1), startsWith('بَرَاءَةٌ'));
  });

  /// التينُ والقدر تُكتب بسملتُهما «بِّسْمِ» بشدّةٍ على الباء — إدغامُ ما
  /// قبلها. فمن فصلها بمطابقة نصّ الفاتحة حرفياً أخطأهما وحدهما.
  test('وتُفصَل في التين والقدر وإن كُتبت بشدّة', () {
    expect(service.simple(95, 1), startsWith('وَالتِّينِ'));
    expect(service.simple(97, 1), startsWith('إِنَّا'));
  });

  test('العثمانيُّ يُعرَض والإملائيُّ يُقابَل، وهما مختلفان', () {
    // ١:٦ — «ٱلصِّرَٰطَ» بالخنجرية، و«الصِّرَاطَ» بالألف الصريحة
    final display = service.display(1, 6, 6);
    final match = service.forMatching(1, 6, 6);
    expect(display, isNot(match));
    expect(match, contains('الصِّرَاطَ'));
  });

  test('المدى يجمع الآيات، ويُقلَب إن جاء مقلوباً', () {
    final forward = service.display(112, 1, 4);
    expect(service.display(112, 4, 1), forward);
    expect(forward.split(' ').length, greaterThan(10));
  });

  test('ما خرج عن السورة يُقصَر عليها، وما خرج عن المصحف يُردّ فارغاً', () {
    expect(service.display(112, 1, 99), service.display(112, 1, 4));
    expect(service.display(200, 1, 2), isEmpty);
    expect(service.uthmani(18, 111), isNull);
  });

  test('كتلةُ الترخيص مرفقةٌ — وهي شرطُ استعمال النصّ', () {
    expect(service.license, contains('Tanzil'));
    expect(service.license, contains('Creative Commons Attribution'));
  });
}
