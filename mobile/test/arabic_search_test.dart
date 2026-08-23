import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/utils/arabic_search.dart';

void main() {
  group('arabicNormalize', () {
    test('يوحّد صور الهمزة والتاء المربوطة والألف المقصورة', () {
      expect(arabicNormalize('أحمد'), 'احمد');
      expect(arabicNormalize('إبراهيم'), 'ابراهيم');
      expect(arabicNormalize('آمنة'), 'امنه');
      expect(arabicNormalize('يحيى'), 'يحيي');
      expect(arabicNormalize('مؤمن'), 'مومن');
      expect(arabicNormalize('عائشة'), 'عايشه');
    });

    test('يُسقط التشكيل والتطويل ويوحّد المسافات', () {
      expect(arabicNormalize('مُحَمَّد'), 'محمد');
      expect(arabicNormalize('محـــمد'), 'محمد');
      expect(arabicNormalize('  عبد   الله  '), 'عبد الله');
    });
  });

  group('arabicMatches', () {
    test('السؤال الفارغ يطابق كل شيء', () {
      expect(arabicMatches('أي اسم', ''), isTrue);
      expect(arabicMatches('أي اسم', '   '), isTrue);
    });

    test('يجد الاسم ولو كُتب بصورة أخرى', () {
      expect(arabicMatches('أحمد الزهراني', 'احمد'), isTrue);
      expect(arabicMatches('عائشة', 'عايشه'), isTrue);
      expect(arabicMatches('مُحَمَّد', 'محمد'), isTrue);
    });

    test('كل كلمة في السؤال يجب أن ترد ولو لم تتجاور', () {
      expect(arabicMatches('محمد سائد عارف الضاني', 'محمد الضاني'), isTrue);
      expect(arabicMatches('محمد سائد عارف الضاني', 'محمد الحربي'), isFalse);
    });

    test('لا يطابق اسماً آخر', () {
      expect(arabicMatches('خالد', 'سعد'), isFalse);
    });
  });
}
