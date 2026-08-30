import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/utils/number_input.dart';

/// إدخال الأوزان العشرية بلوحةٍ عربية.
///
/// الوزن قد يكون رُبعَ درجة (٠٫٢٥) أو درجةً ونصفاً (١٫٥)، وأهل الدار
/// يكتبون بالعربية — و`\d` في دارت هي `[0-9]` لا غير، فكان الحقل يبتلع
/// كل حرفٍ يكتبونه بلا سببٍ ظاهر.
void main() {
  group('normalizeDigits', () {
    test('الأرقام العربية تصير لاتينية', () {
      expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
    });

    test('الأرقام الفارسية كذلك', () {
      expect(normalizeDigits('۱۵'), '15');
    });

    test('الفواصل العربية واللاتينية تصير نقطة', () {
      expect(normalizeDigits('١٫٥'), '1.5');
      expect(normalizeDigits('1,5'), '1.5');
      expect(normalizeDigits('٠،٢٥'), '0.25');
    });

    test('اللاتينية تمرّ كما هي', () {
      expect(normalizeDigits('0.25'), '0.25');
    });
  });

  group('parseNumber', () {
    test('يقرأ الكسر بالعربية وباللاتينية سواء', () {
      expect(parseNumber('١٫٥'), 1.5);
      expect(parseNumber('1.5'), 1.5);
      expect(parseNumber('٠٫٢٥'), 0.25);
      expect(parseNumber(' 0.25 '), 0.25);
    });

    test('الصفر عددٌ لا فراغ — ووزنٌ معدوم ضبطٌ مقصود', () {
      expect(parseNumber('0'), 0);
      expect(parseNumber('٠'), 0);
    });

    test('ما ليس عدداً يُردّ بـ null لا بصفر', () {
      expect(parseNumber('لا شيء'), isNull);
      expect(parseNumber(''), isNull);
      expect(parseNumber(null), isNull);
    });
  });

  group('DecimalTextInputFormatter', () {
    String filter(String input, {int decimals = 2}) =>
        DecimalTextInputFormatter(decimals: decimals)
            .formatEditUpdate(
              const TextEditingValue(text: ''),
              TextEditingValue(
                text: input,
                selection: TextSelection.collapsed(offset: input.length),
              ),
            )
            .text;

    test('يقبل الكسر بنقطةٍ واحدة', () {
      expect(filter('1.5'), '1.5');
      expect(filter('0.25'), '0.25');
      expect(filter('.5'), '.5');
    });

    test('يقبل ما كُتب بالعربية بعد تطبيعه', () {
      expect(filter('١٫٥'), '1.5');
      expect(filter('٠٫٢٥'), '0.25');
    });

    test('يردّ ما بعد الخانتين ونقطةً ثانية', () {
      expect(filter('1.239'), '1.23');
      expect(filter('1.2.3'), '1.2');
    });

    test('يُسقط الحروف ولا يُسقط الرقم معها', () {
      expect(filter('12ب'), '12');
      expect(filter('ب'), '');
    });

    test('الصفر يبقى — به تُطفئ الدار عدّ نوعٍ من الأخطاء', () {
      expect(filter('0'), '0');
    });
  });

  group('IntegerTextInputFormatter', () {
    String filter(String input) => const IntegerTextInputFormatter()
        .formatEditUpdate(
          const TextEditingValue(text: ''),
          TextEditingValue(
            text: input,
            selection: TextSelection.collapsed(offset: input.length),
          ),
        )
        .text;

    test('يقبل الصحيح بالعربية وباللاتينية', () {
      expect(filter('24'), '24');
      expect(filter('٢٤'), '24');
    });

    test('يُسقط الكسر والحروف', () {
      expect(filter('2.5'), '25');
      expect(filter('12شهراً'), '12');
    });
  });
}
