/// منبّهُ الصلاة بالاتصال الهاتفي.
class WakeCall {
  final String id;
  final String phoneNumber;

  /// fajr | dhuhr | asr | maghrib | isha | custom
  final String prayer;

  /// "HH:MM" بتوقيت صاحبه
  final String time;

  /// فارقُ توقيته عن UTC بالدقائق — يُرسله التطبيق من ساعة الجهاز
  final int utcOffsetMinutes;

  /// أيام الأسبوع — الفارغة تعني كل يوم
  final List<String> days;

  /// كم دقيقةً يُعاد الاتصال حتى يُجيب (عشرٌ حدّاً أدنى)
  final int retryMinutes;

  /// كم دقيقةً بين محاولةٍ وأخرى
  final int retryEveryMinutes;
  final bool isActive;

  /// هل هناك إلحاحٌ جارٍ الآن؟ — يظهر زرّ «استيقظت»
  final bool ringing;

  const WakeCall({
    required this.id,
    required this.phoneNumber,
    required this.time,
    this.prayer = 'fajr',
    this.utcOffsetMinutes = 0,
    this.days = const [],
    this.retryMinutes = 10,
    this.retryEveryMinutes = 2,
    this.isActive = true,
    this.ringing = false,
  });

  static int _int(dynamic v, [int fallback = 0]) {
    if (v is num) return v.toInt();
    return int.tryParse('$v') ?? fallback;
  }

  factory WakeCall.fromJson(Map<String, dynamic> j) {
    final current = j['current'] is Map
        ? Map<String, dynamic>.from(j['current'] as Map)
        : const <String, dynamic>{};
    final endsAt = current['endsAt'] == null
        ? null
        : DateTime.tryParse('${current['endsAt']}');
    return WakeCall(
      id: '${j['_id'] ?? ''}',
      phoneNumber: '${j['phoneNumber'] ?? ''}',
      prayer: '${j['prayer'] ?? 'fajr'}',
      time: '${j['time'] ?? '00:00'}',
      utcOffsetMinutes: _int(j['utcOffsetMinutes']),
      days: (j['days'] as List? ?? const []).map((d) => '$d').toList(),
      retryMinutes: _int(j['retryMinutes'], 10),
      retryEveryMinutes: _int(j['retryEveryMinutes'], 2),
      isActive: j['isActive'] != false,
      // جارٍ: بدأ ولم يُؤكَّد ولم تنقضِ مدّتُه
      ringing: current['confirmedAt'] == null &&
          endsAt != null &&
          endsAt.isAfter(DateTime.now()),
    );
  }

  static const prayerNames = {
    'fajr': 'الفجر',
    'dhuhr': 'الظهر',
    'asr': 'العصر',
    'maghrib': 'المغرب',
    'isha': 'العشاء',
    'custom': 'تذكير',
  };

  static const dayNames = {
    'sunday': 'الأحد',
    'monday': 'الاثنين',
    'tuesday': 'الثلاثاء',
    'wednesday': 'الأربعاء',
    'thursday': 'الخميس',
    'friday': 'الجمعة',
    'saturday': 'السبت',
  };

  String get prayerLabel => prayerNames[prayer] ?? 'تذكير';

  String get daysLabel => days.isEmpty
      ? 'كل يوم'
      : days.map((d) => dayNames[d] ?? d).join('، ');

  /// «يُعاد الاتصال ١٠ دقائق، كل دقيقتين»
  String get retryLabel {
    final every = retryEveryMinutes == 1
        ? 'كل دقيقة'
        : (retryEveryMinutes == 2 ? 'كل دقيقتين' : 'كل $retryEveryMinutes دقائق');
    return 'إلحاحٌ $retryMinutes دقائق — $every';
  }
}
