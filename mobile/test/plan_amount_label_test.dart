import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/utils/arabic_plural.dart';

/// **كميةُ اللقاء كما تُقال** — «نصف صفحة» لا «٠٫٥ صفحة».
///
/// وأقلُّ ما يُطلَب من طالبٍ نصفُ صفحة، والشيخُ يقولها نصفاً لا كسراً:
/// «٠٫٥ صفحة» عددٌ يُقرأ ولا يُقال في الدرس.
void main() {
  group('كمية اللقاء', () {
    test('النصفُ يُقال نصفاً', () {
      expect(planAmountLabel(0.5), 'نصف صفحة');
    });

    test('والصحيحُ على مذهب العدد', () {
      expect(planAmountLabel(1), 'صفحة واحدة');
      expect(planAmountLabel(2), 'صفحتان');
      expect(planAmountLabel(3), '3 صفحات');
      expect(planAmountLabel(11), '11 صفحة');
    });

    // «صفحة واحدة ونصف» ركيك: الواحدُ يسقط ذكرُه إذا تلاه النصف
    test('والواحدُ يسقط ذكرُه إذا تلاه النصف', () {
      expect(planAmountLabel(1.5), 'صفحة ونصف');
      expect(planAmountLabel(2.5), 'صفحتان ونصف');
      expect(planAmountLabel(3.5), '3 صفحات ونصف');
    });

    test('ولا مقرَّرَ فلا كمية', () {
      expect(planAmountLabel(0), 'لا مقرَّر');
      expect(planAmountLabel(-1), 'لا مقرَّر');
    });
  });
}
