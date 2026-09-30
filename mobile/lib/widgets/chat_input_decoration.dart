import 'package:flutter/material.dart';

/// **زينةُ حقل الكتابة في المحادثة — بلا إطارٍ في أحواله كلِّها.**
///
/// وهذه هي العلّةُ التي شكا منها صاحبُ التطبيق: «مربّع الرسالة مفصولٌ
/// عن محيطه». وكان الحقلُ يُلغي `border` وحدَه، فيعود الإطارُ من
/// `inputDecorationTheme` في السمة العامّة — رمادياً من `enabledBorder`
/// وأخضرَ بثخنِ نقطتين من `focusedBorder`.
///
/// **فلا يكفي إلغاءُ حالٍ واحدة**: السمةُ تُعيده حالاً بعد حال، فتُلغى
/// الستُّ صراحةً. وكذلك `filled`، فالكبسولةُ هي التي تُلوَّن لا الحقل.
///
/// وأُفرِدت ههنا لتُحرَس باختبار: لو أُعيد إليها إطارٌ، أو زِيد في
/// السمة حالٌ سابعة، سقط الحارسُ قبل أن يبلغ أحداً.
const InputDecoration chatFieldDecoration = InputDecoration(
  hintText: 'اكتب رسالة',
  isDense: true,
  filled: false,
  border: InputBorder.none,
  enabledBorder: InputBorder.none,
  focusedBorder: InputBorder.none,
  disabledBorder: InputBorder.none,
  errorBorder: InputBorder.none,
  focusedErrorBorder: InputBorder.none,
  // **وأربعَ عشرةَ رأساً وعَجُزاً لا اثنتَي عشرة**: السطرُ الواحدُ
  // يُمسي ثمانياً وأربعين كأزرار الكبسولة، فيستوي النصُّ والأيقونات في
  // صفٍّ مصفوفٍ من أسفل
  contentPadding: EdgeInsets.symmetric(horizontal: 4, vertical: 14),
);
