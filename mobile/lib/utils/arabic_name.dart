/// التحقق من الاسم الرباعي بالعربية — نفس قاعدة الخادم
/// (backend/src/utils/arabicName.js) كي يظهر الخطأ قبل الرحلة للشبكة.
///
/// سياسة الدور: يُسجَّل العضو باسمه الرباعي كاملاً وبالعربية — لا حروف
/// لاتينية ولا أرقام — كي تتطابق السجلات مع الشهادات الورقية.

/// الحروف العربية والتشكيل والمسافة فاصلاً
final RegExp _arabicOnly = RegExp(r'^[ء-غـ-ْٰٱ\s]+$');

/// أقل عدد لأجزاء الاسم (رباعي)
const int minNameParts = 4;

/// يوحّد المسافات ويحذف الزوائد
String normalizeArabicName(String value) =>
    value.replaceAll(RegExp(r'\s+'), ' ').trim();

/// يُعيد نص الخطأ، أو null إن كان الاسم صالحاً
String? validateArabicFullName(String? value) {
  final name = normalizeArabicName(value ?? '');

  if (name.isEmpty) return 'الاسم مطلوب';
  if (!_arabicOnly.hasMatch(name)) {
    return 'اكتب الاسم بالعربية فقط — بلا حروف لاتينية أو أرقام';
  }

  final parts = name.split(' ').where((p) => p.isNotEmpty).toList();
  if (parts.length < minNameParts) {
    return 'أدخل الاسم الرباعي كاملاً (اسمك واسم أبيك وجدّك وعائلتك)';
  }
  if (parts.any((p) => p.length < 2)) {
    return 'كل جزء من الاسم حرفان على الأقل';
  }
  if (name.length > 80) return 'الاسم طويل جداً';

  return null;
}
