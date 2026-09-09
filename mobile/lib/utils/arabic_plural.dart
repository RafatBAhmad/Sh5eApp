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

/// **كميةُ اللقاء كما تُقال**: «نصف صفحة»، «صفحة»، «صفحة ونصف».
///
/// وأقلُّ ما يُطلَب من طالبٍ نصفُ صفحة، فلا يُكتب «٠٫٥ صفحة» — ذاك
/// عددٌ يُقرأ ولا يُقال، والشيخُ يقول «نصف صفحة».
///
/// وما زاد على الصفحتين بنصفٍ يُقال «٣ صفحات ونصف» — العددُ على مذهبه
/// والنصفُ يتلوه.
String planAmountLabel(num n) {
  if (n <= 0) return 'لا مقرَّر';
  final whole = n.floor();
  final hasHalf = n - whole >= 0.5;
  if (whole == 0) return 'نصف صفحة';
  if (!hasHalf) return pageCount(whole);
  // «صفحة واحدة ونصف» ركيك: الواحدُ يسقط ذكرُه إذا تلاه النصف
  if (whole == 1) return 'صفحة ونصف';
  if (whole == 2) return 'صفحتان ونصف';
  return '${pageCount(whole)} ونصف';
}

/// أوصافُ نصفَي الصفحة كما تُقال
const _halfName = ['الأعلى', 'الأسفل'];

/// **مدى اللقاء كما يُقرأ** — والنصفُ يُقال نصفاً لا صفحة.
///
/// و[fromHalf] و[toHalf] لا يكونان إلا لمن قُسّم بالأنصاف: صفرٌ لأعلى
/// الصفحة وواحدٌ لأسفلها. فمن حفظ سبعةَ أسطرٍ لا يُكتب له «الصفحة ٣٤٢»
/// وكأنّه حفظها كلَّها، ولا يُكتب للقاءين متتاليين في صفحةٍ واحدة
/// السطرُ نفسُه مرّتين فيظنّهما تكراراً.
///
/// وهي القاعدةُ التي في `planLabel.js#halfRange` من الخادم بعينها —
/// تُكتب هنا لأنّ الهاتفَ يبني المدى بنفسه من الأرقام، ويُكتب في موضعٍ
/// واحدٍ منه لا في كل نموذج.
String pageRangeLabel(int from, int to, {int? fromHalf, int? toHalf}) {
  if (fromHalf == null || toHalf == null) {
    return from == to ? 'الصفحة $from' : 'الصفحات $from-$to';
  }
  // نصفٌ واحدٌ في صفحةٍ واحدة
  if (from == to && fromHalf == toHalf) {
    return 'نصف صفحة $from (${_halfName[fromHalf.clamp(0, 1)]})';
  }
  // وصفحةٌ كاملةٌ لا تُقال نصفين وإن قُسّمت بهما
  if (from == to) return 'الصفحة $from';
  // ومدىً طرفُه نصفٌ: يُسمّى طرفاه بأنصافهما
  final head = fromHalf == 0 ? '$from' : '$from (${_halfName[1]})';
  final tail = toHalf == 1 ? '$to' : '$to (${_halfName[0]})';
  return 'الصفحات $head-$tail';
}
