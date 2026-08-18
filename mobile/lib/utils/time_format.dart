/// تنسيق الأوقات بنظام 12 ساعة (ص/م).
///
/// الخادم يخزّن الأوقات نصاً بصيغة 24 ساعة ("HH:MM") — وهي صيغة تخزين
/// لا عرض. كل ما يظهر للمستخدم يمرّ من هنا فيُقرأ كما يقرأه الناس:
/// "16:30" → "4:30 م".
library;

/// يحوّل "HH:MM" إلى 12 ساعة مع ص/م. يعيد النص كما هو إن كان غير صالح.
String formatTime12(String? hhmm) {
  if (hhmm == null || hhmm.isEmpty) return '';
  final parts = hhmm.split(':');
  if (parts.length < 2) return hhmm;

  final hour = int.tryParse(parts[0]);
  final minute = int.tryParse(parts[1]);
  if (hour == null || minute == null) return hhmm;

  return formatHourMinute12(hour, minute);
}

/// يحوّل ساعة ودقيقة (24 ساعة) إلى نص 12 ساعة مع ص/م
String formatHourMinute12(int hour, int minute) {
  final period = hour < 12 ? 'ص' : 'م';
  final h12 = hour % 12 == 0 ? 12 : hour % 12;
  final mm = minute.toString().padLeft(2, '0');
  return '$h12:$mm $period';
}

/// وقت من DateTime بنظام 12 ساعة — للطوابع الزمنية (الإشعارات، الرسائل)
String formatDateTime12(DateTime dt) => formatHourMinute12(dt.hour, dt.minute);
