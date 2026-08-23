/// بحث عربي متسامح.
///
/// الأسماء تُكتب بصور شتّى: «إبراهيم» و«ابراهيم»، «يحيى» و«يحيي»، «طه»
/// و«طة»، ومع تشكيل وبدونه. والمقارنة الحرفية تُخفي الاسم عمّن يكتبه
/// بصورةٍ أخرى، فيظنّه غير موجود. نوحّد الصور قبل المقارنة.

final RegExp _tashkeel = RegExp(r'[ً-ْٰـ]');

/// توحيد صور الحروف وإسقاط التشكيل والتطويل
String arabicNormalize(String input) {
  var s = input.trim().toLowerCase().replaceAll(_tashkeel, '');
  s = s
      .replaceAll(RegExp(r'[أإآٱ]'), 'ا')
      .replaceAll('ة', 'ه')
      .replaceAll('ى', 'ي')
      .replaceAll('ؤ', 'و')
      .replaceAll('ئ', 'ي')
      .replaceAll('ء', '');
  // المسافات المتكرّرة مسافة واحدة
  return s.replaceAll(RegExp(r'\s+'), ' ');
}

/// هل يطابق [text] ما كُتب في [query]؟
///
/// كل كلمة في السؤال يجب أن ترد في النصّ — فيصحّ البحث بـ«محمد الضاني»
/// عن «محمد سائد عارف الضاني» ولو لم تتجاور الكلمتان.
bool arabicMatches(String text, String query) {
  final q = arabicNormalize(query);
  if (q.isEmpty) return true;
  final t = arabicNormalize(text);
  return q.split(' ').every((word) => word.isEmpty || t.contains(word));
}
