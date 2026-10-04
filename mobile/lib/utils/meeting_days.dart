/// تواريخُ لقاءات الفصل من أيامه ومدّته.
///
/// **ولِمَ تُحسَب ههنا والخادمُ يحسبها؟** لأنّ صاحبَ الخطة يحتاج أن
/// يراها **قبل أن يحفظ**: يختار الأيامَ والمدى فيرى كم لقاءً يسعها
/// الفصلُ ومتى أوّلُها وآخرُها. ولو انتُظر الخادمُ لَحفظ ثمّ اكتشف أنّ
/// العددَ لا يسعه.
///
/// **والخادمُ هو المرجع**: هو الذي يشتقّ العددَ عند الحفظ، وهذه
/// للعرض. وهي صورةٌ من `backend/src/utils/meetingDates.js` — فإن
/// تبدّلت القاعدةُ هناك فهذه تتبعها.

/// أيامُ الأسبوع بترتيب `DateTime.weekday`… لا، بترتيب الأحدِ أوّلاً
/// كما في الخادم (`sunday` = 0)
const List<String> kWeekDayKeys = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

/// **ترجمةُ `DateTime.weekday` إلى مفتاح اليوم.**
///
/// و`DateTime.weekday` يبدأ بالاثنين (١) وينتهي بالأحد (٧)، ومفاتيحُنا
/// تبدأ بالأحد. فلا يُطرَح رقمٌ من رقم: جدولٌ صريحٌ لا يُخطئ.
const Map<int, String> _keyOfWeekday = {
  DateTime.sunday: 'sunday',
  DateTime.monday: 'monday',
  DateTime.tuesday: 'tuesday',
  DateTime.wednesday: 'wednesday',
  DateTime.thursday: 'thursday',
  DateTime.friday: 'friday',
  DateTime.saturday: 'saturday',
};

/// مفتاحُ يومِ تاريخٍ بعينه — ولا يُحسَب بطرحٍ ولا بباقي قسمة
String weekDayKey(DateTime d) => _keyOfWeekday[d.weekday] ?? '';

/// يومٌ بلا ساعة — فالمقارنةُ بالأيام لا بالساعات
DateTime _dayOf(DateTime d) => DateTime(d.year, d.month, d.day);

/// تُقبل `['saturday']` كما يُقبل جدولُ الحلقة `[{day: 'saturday'}]`
Set<String> normaliseDays(Iterable<dynamic>? days) {
  if (days == null) return <String>{};
  final out = <String>{};
  for (final d in days) {
    final key = d is Map ? '${d['day'] ?? ''}' : '$d';
    final lower = key.toLowerCase().trim();
    if (kWeekDayKeys.contains(lower)) out.add(lower);
  }
  return out;
}

/// **تواريخُ اللقاءات بين تاريخين على أيامٍ بعينها.**
///
/// أوّلُها أوّلُ يومٍ موافقٍ يقع في البدء أو بعده، وآخرُها آخرُ يومٍ
/// موافقٍ لا يتجاوز النهاية — **ويومُ النهاية نفسُه معدود**.
List<DateTime> meetingDatesIn({
  DateTime? start,
  DateTime? end,
  Iterable<dynamic>? days,
  int? limit,
}) {
  final wanted = normaliseDays(days);
  if (start == null || end == null || wanted.isEmpty) return const [];
  var cursor = _dayOf(start);
  final stop = _dayOf(end);
  if (stop.isBefore(cursor)) return const [];

  final out = <DateTime>[];
  // حدٌّ للدوران: أيامُ المدّة معدودة، ولا يُنتظَر من المستخدم مدىً
  // معقول — فصلٌ من عشر سنين لا يُعلّق الشاشة
  const maxDays = 366 * 5;
  for (var step = 0; step <= maxDays; step += 1) {
    if (cursor.isAfter(stop)) break;
    if (limit != null && out.length >= limit) break;
    if (wanted.contains(weekDayKey(cursor))) out.add(cursor);
    cursor = cursor.add(const Duration(days: 1));
  }
  return out;
}

/// كم لقاءً يسعه الفصلُ على أيامه — صفرٌ لما لا يُحسَب
int meetingsFitting({
  DateTime? start,
  DateTime? end,
  Iterable<dynamic>? days,
}) =>
    meetingDatesIn(start: start, end: end, days: days).length;
