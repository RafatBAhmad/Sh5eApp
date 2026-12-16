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

  /// نزعُ التشكيل وتوحيدُ ألف الوصل قبل المقارنة.
  ///
  /// **ولا يُقارَن نصٌّ مشكولٌ بنصٍّ مكتوبٍ في الاختبار.** الشدّةُ
  /// والكسرةُ تُكتبان بترتيبين، و«التِّينِ» بشدّةٍ قبل كسرةٍ غيرُها
  /// بكسرةٍ قبل شدّة — متطابقتان في العين، مختلفتان في البايت. فاختبارٌ
  /// يكتب الحركات يسقط على فرقٍ لا يراه قارئُه، ويُظنّ النصُّ خطأً وهو
  /// صواب.
  ///
  /// وألفُ الوصل (ٱ) كذلك: هي في العثماني حيث الألفُ المجرّدة في
  /// الإملائي، وهي حرفٌ لا حركة فلا يُسقطها نزعُ التشكيل.
  String bare(String? s) => (s ?? '')
      .replaceAll(
        RegExp('[ؗ-ًؚ-ْٖ-ٰٟۖ-ۭ]'),
        '',
      )
      .replaceAll('ٱ', 'ا');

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
    expect(bare(service.uthmani(1, 1)), startsWith('بسم'));
  });

  test('البسملةُ تُفصَل عن أوّل سائر السور', () {
    // الكهف تبدأ بـ«الحمد لله الذي أنزل» لا بالبسملة
    expect(bare(service.uthmani(18, 1)), isNot(startsWith('بسم')));
    expect(bare(service.uthmani(18, 1)), startsWith('الحمد'));
    expect(bare(service.simple(18, 1)), startsWith('الحمد'));
  });

  test('وتبقى في التوبة لأنّها ليست فيها أصلاً', () {
    expect(bare(service.simple(9, 1)), startsWith('براءة'));
  });

  /// التينُ والقدر تُكتب بسملتُهما «بِّسْمِ» بشدّةٍ على الباء — إدغامُ ما
  /// قبلها. فمن فصلها بمطابقة نصّ الفاتحة حرفياً أخطأهما وحدهما.
  test('وتُفصَل في التين والقدر وإن كُتبت بشدّة', () {
    expect(bare(service.simple(95, 1)), startsWith('والتين'));
    expect(bare(service.simple(97, 1)), startsWith('إنا'));
  });

  /// **وهذا هو الاختبارُ الذي من أجله النصّان.**
  ///
  /// «ٱلصِّرَٰطَ» بالألف الخنجرية تصير بعد نزع التشكيل «الصرط»، فمن
  /// قابل تلاوةَ الطالب بالعثماني حسب عليه خطأً وهو يقول «الصراط».
  /// والإملائيُّ يُبقي الألفَ صريحةً فتسلم المقابلة.
  test('الخنجريةُ تسقط من العثماني وتثبت في الإملائي', () {
    expect(bare(service.display(1, 6, 6)), contains('الصرط'));
    expect(bare(service.forMatching(1, 6, 6)), contains('الصراط'));
    expect(service.display(1, 6, 6), isNot(service.forMatching(1, 6, 6)));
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

  /// موضعُ كلمةٍ من نصّ المقابلة في المصحف.
  ///
  /// **والرسمان لا يتّفقان على عدد الكلمات** — المنادى يُوصَل في
  /// العثماني («يَٰٓأَيُّهَا») ويُفصَل في الإملائي («يَا أَيُّهَا»).
  /// فإذا اختلف العددُ لم يُعرَف أيُّ كلمةٍ تقابل الأخرى، ولا تُضاء
  /// واحدةٌ بالظنّ: إضاءةُ غيرِ المخطوءة تُري الطالبَ زلّةً لم تقع.
  group('موضع الكلمة في المصحف', () {
    test('أوّلُ كلمةٍ في أوّل آية', () {
      final place = service.placeOfWord(1, 1, 7, 0);
      expect(place?.ayah, 1);
      expect(place?.wordInAyah, 0);
    });

    test('الكلمةُ تُنسَب إلى آيتها بالعدّ لا بالتقدير', () {
      // الفاتحة: ٤ ثم ٤ ثم ٢ ثم ٣ … فالكلمةُ الثامنة أوّلُ الثالثة
      expect(service.placeOfWord(1, 1, 7, 3)?.ayah, 1);
      expect(service.placeOfWord(1, 1, 7, 4)?.ayah, 2);
      expect(service.placeOfWord(1, 1, 7, 8)?.ayah, 3);
      expect(service.placeOfWord(1, 1, 7, 8)?.wordInAyah, 0);
      expect(service.placeOfWord(1, 1, 7, 9)?.wordInAyah, 1);
      expect(service.placeOfWord(1, 1, 7, 10)?.ayah, 4);
    });

    test('العدُّ من أوّل المقطع لا من أوّل السورة', () {
      // مقطعٌ يبدأ من الآية الرابعة: كلمتُه الأولى منها
      expect(service.placeOfWord(1, 4, 7, 0)?.ayah, 4);
      expect(service.placeOfWord(1, 4, 7, 3)?.ayah, 5);
    });

    test('ما جاوز المقطعَ أو سبقه لا موضعَ له', () {
      expect(service.placeOfWord(1, 1, 7, 29), isNull);
      expect(service.placeOfWord(1, 1, 7, -1), isNull);
    });

    /// البقرة ٢١: «يَٰٓأَيُّهَا» موصولةٌ في العثماني (١١ كلمة)
    /// و«يَا أَيُّهَا» مفصولةٌ في الإملائي (١٢ كلمة).
    test('آيةٌ اختلف فيها الرسمان: تُعرَف الآيةُ ولا يُعرَف الموضع', () {
      final place = service.placeOfWord(2, 21, 21, 0);
      expect(place?.ayah, 21);
      expect(place?.wordInAyah, isNull);
    });

    test('آيةٌ اتّفق فيها الرسمان: يُعرَف الموضع', () {
      final place = service.placeOfWord(18, 1, 1, 2);
      expect(place?.ayah, 1);
      expect(place?.wordInAyah, 2);
    });
  });
}
