import 'package:flutter/services.dart';

/// إدخال الأرقام بلوحة مفاتيح عربية.
///
/// حقول الأوزان كانت تُرشَّح بـ`\d` وحدها، و`\d` في دارت هي `[0-9]` لا
/// غير. فمن لوحته عربية يكتب «١٫٥» فلا يظهر في الحقل حرفٌ واحد — لا
/// رسالةَ خطأ ولا سبب، كأن الحقل معطَّل. وهو أكثر ما يقع في دور
/// التحفيظ: أهلُها يكتبون بالعربية.
///
/// فنُطبِّع قبل أن نُرشِّح: الأرقام العربية والفارسية إلى لاتينية،
/// والفاصلة العربية «٫» والفاصلة العادية إلى نقطة.
String normalizeDigits(String input) {
  final out = StringBuffer();
  for (final rune in input.runes) {
    if (rune >= 0x0660 && rune <= 0x0669) {
      // ٠-٩ العربية
      out.writeCharCode(rune - 0x0660 + 0x30);
    } else if (rune >= 0x06F0 && rune <= 0x06F9) {
      // ۰-۹ الفارسية — تصل من بعض لوحات المفاتيح
      out.writeCharCode(rune - 0x06F0 + 0x30);
    } else if (rune == 0x066B || rune == 0x060C || rune == 0x002C) {
      // ٫ العربية العشرية، و«،»، والفاصلة اللاتينية — كلُّها نقطة هنا
      out.write('.');
    } else {
      out.writeCharCode(rune);
    }
  }
  return out.toString();
}

/// عددٌ عشريّ مكتوبٌ بالعربية أو باللاتينية — أو null إن لم يكن عدداً
double? parseNumber(String? text) {
  if (text == null) return null;
  return double.tryParse(normalizeDigits(text).trim());
}

/// حقلٌ عشريّ: يُطبّع العربية ثم يقبل رقماً بنقطةٍ واحدة وخاناتٍ بعدها.
///
/// ويقبل الصفر والكسر معاً: دارٌ تجعل التنبيه رُبعَ درجة (٠٫٢٥)،
/// وأخرى تُلغي الفتح بصفر.
class DecimalTextInputFormatter extends TextInputFormatter {
  /// أقصى عدد خاناتٍ بعد النقطة
  final int decimals;

  const DecimalTextInputFormatter({this.decimals = 2});

  @override
  TextEditingValue formatEditUpdate(
      TextEditingValue oldValue, TextEditingValue newValue) {
    final normalized = normalizeDigits(newValue.text);
    final kept = RegExp(r'^\d*\.?\d{0,' '$decimals' r'}')
            .firstMatch(normalized)
            ?.group(0) ??
        '';

    if (kept == newValue.text) return newValue;
    // المؤشر حيث كان ما أمكن — لا يُقذف إلى الآخر مع كل حرفٍ يُصحَّح
    final offset = newValue.selection.baseOffset < 0
        ? kept.length
        : newValue.selection.baseOffset.clamp(0, kept.length);
    return TextEditingValue(
      text: kept,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}

/// حقلٌ صحيح: كالعشريّ بلا كسر — للأشهر وعدد اللقاءات ونحوها
class IntegerTextInputFormatter extends TextInputFormatter {
  const IntegerTextInputFormatter();

  @override
  TextEditingValue formatEditUpdate(
      TextEditingValue oldValue, TextEditingValue newValue) {
    final kept = normalizeDigits(newValue.text).replaceAll(RegExp(r'\D'), '');
    if (kept == newValue.text) return newValue;
    final offset = newValue.selection.baseOffset < 0
        ? kept.length
        : newValue.selection.baseOffset.clamp(0, kept.length);
    return TextEditingValue(
      text: kept,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}
