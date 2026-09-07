/// عددٌ معدودٌ بالعربية — على مذاهبها الأربعة لا على مذهبٍ واحد.
///
/// فالعربيةُ تُعامل العددَ أربعَ معاملات: الواحدُ يُذكَر وحده («آية
/// واحدة»)، والاثنان بالمثنّى («آيتان»)، ومن ثلاثةٍ إلى عشرةٍ بجمع
/// القلّة («٥ آيات»)، وما زاد على عشرةٍ بالمفرد («١١ آية»).
///
/// وكانت تُكتب على مذهبٍ واحد — «$n آية» لكلّ ما فوق الواحد — فيُقرأ
/// «٢ آية» و«٥ آية»، وهما خطآن لا يُغتفران في تطبيقٍ كلُّ كلامه عربيّ
/// ويقرؤه طلبةُ علمٍ يُقوَّم لسانُهم فيه.
///
/// @param one صيغةُ الواحد كاملةً: «آية واحدة»
/// @param two صيغةُ المثنّى: «آيتان»
/// @param few جمعُ القلّة بلا عدد: «آيات» — يُسبَق بالرقم
/// @param many المفرد بلا عدد: «آية» — يُسبَق بالرقم
String arabicCount(
  num n, {
  required String one,
  required String two,
  required String few,
  required String many,
}) {
  final whole = n == n.roundToDouble() ? n.toInt() : null;
  // الكسرُ لا مثنّى له ولا جمع: «٢٫٥ صفحات»
  if (whole == null) return '$n $few';
  if (whole == 1) return one;
  if (whole == 2) return two;
  if (whole >= 3 && whole <= 10) return '$whole $few';
  return '$whole $many';
}

/// عددُ الآيات كما يُقرأ
String ayahCount(num n) => arabicCount(
      n,
      one: 'آية واحدة',
      two: 'آيتان',
      few: 'آيات',
      many: 'آية',
    );

/// عددُ الصفحات كما يُقرأ — والكسرُ يُكتب كسراً لا يُبتَر
String pageCount(num n) {
  if (n != n.roundToDouble()) {
    return '${n.toStringAsFixed(2)} صفحات';
  }
  return arabicCount(
    n,
    one: 'صفحة واحدة',
    two: 'صفحتان',
    few: 'صفحات',
    many: 'صفحة',
  );
}
