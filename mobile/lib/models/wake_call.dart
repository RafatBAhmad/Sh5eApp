/// مدينةٌ يُحسب بها وقتُ الصلاة — تُجلَب من الخادم لا من التطبيق.
class PrayerLocation {
  final String key;
  final String city;
  final String country;
  final double latitude;
  final double longitude;

  /// طريقةُ الحساب المعتمدةُ في بلدها — افتراضاً لا إلزاماً
  final String method;

  const PrayerLocation({
    required this.key,
    required this.city,
    required this.country,
    required this.latitude,
    required this.longitude,
    required this.method,
  });

  factory PrayerLocation.fromJson(Map<String, dynamic> j) => PrayerLocation(
        key: '${j['key'] ?? ''}',
        city: '${j['city'] ?? ''}',
        country: '${j['country'] ?? ''}',
        latitude: (j['latitude'] as num?)?.toDouble() ?? 0,
        longitude: (j['longitude'] as num?)?.toDouble() ?? 0,
        method: '${j['method'] ?? 'jordan'}',
      );

  String get label => '$city، $country';
}

/// خيارٌ باسمٍ ومفتاح — طريقةُ حسابٍ أو مذهب
class NamedOption {
  final String key;
  final String label;

  const NamedOption({required this.key, required this.label});

  factory NamedOption.fromJson(Map<String, dynamic> j) => NamedOption(
        key: '${j['key'] ?? ''}',
        label: '${j['label'] ?? ''}',
      );
}

/// منبّهُ الصلاة بالاتصال الهاتفي.
class WakeCall {
  final String id;
  final String phoneNumber;

  /// fajr | dhuhr | asr | maghrib | isha | custom
  final String prayer;

  /// `prayer`: يحسب الخادمُ وقتَه كلَّ يوم. `fixed`: ساعةٌ كتبها بيده.
  final String mode;

  /// "HH:MM" بتوقيت صاحبه — وفي وجه الحساب تُهمَل
  final String time;

  /// ساعةُ اليوم كما حسبها **الخادم** — وهي التي يرنّ عندها فعلاً.
  ///
  /// ولا يحسبها التطبيقُ بمكتبةٍ من عنده: لو حسبها لَرأى صاحبُه ٥:٠٩
  /// ورنّ هاتفُه ٥:١١، فلا يدري أيُّهما الصواب.
  final String? todayTime;

  /// اسمُ المنبّه حين لا يكون لصلاة — «سحور»، «دواء». ويُقال في المكالمة.
  final String label;

  /// موقعُ الحساب — يُحفَظ بإحداثيّه، والاسمُ للعرض وحده
  final double? latitude;
  final double? longitude;
  final String cityLabel;

  /// طريقةُ الحساب ومذهبُ العصر
  final String method;
  final String madhab;

  /// دقائقُ قبل الأذان (سالبة) أو بعده (موجبة)
  final int offsetMinutes;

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
    this.mode = 'fixed',
    this.todayTime,
    this.label = '',
    this.latitude,
    this.longitude,
    this.cityLabel = '',
    this.method = 'jordan',
    this.madhab = 'shafi',
    this.offsetMinutes = 0,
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
    final location = j['location'] is Map
        ? Map<String, dynamic>.from(j['location'] as Map)
        : const <String, dynamic>{};
    return WakeCall(
      id: '${j['_id'] ?? ''}',
      phoneNumber: '${j['phoneNumber'] ?? ''}',
      prayer: '${j['prayer'] ?? 'fajr'}',
      mode: '${j['mode'] ?? 'fixed'}',
      time: '${j['time'] ?? '00:00'}',
      todayTime: j['todayTime'] == null ? null : '${j['todayTime']}',
      label: '${j['label'] ?? ''}',
      latitude: (location['latitude'] as num?)?.toDouble(),
      longitude: (location['longitude'] as num?)?.toDouble(),
      cityLabel: '${location['cityLabel'] ?? ''}',
      method: '${j['method'] ?? 'jordan'}',
      madhab: '${j['madhab'] ?? 'shafi'}',
      offsetMinutes: _int(j['offsetMinutes']),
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

  /// هل يحسب الخادمُ وقتَه كلَّ يوم؟
  bool get isComputed => mode == 'prayer';

  /// عنوانُ المنبّه: اسمُ الصلاة، أو الاسمُ الذي سمّاه به
  String get prayerLabel {
    if (prayer == 'custom' && label.isNotEmpty) return label;
    return prayerNames[prayer] ?? 'تذكير';
  }

  /// الساعةُ المعروضة: المحسوبةُ لليوم إن كانت، وإلّا المكتوبة
  String get displayTime => todayTime ?? time;

  /// «قبل الأذان بـ١٥ دقيقة» — أو فارغٌ إن لم تكن إزاحة
  String get offsetLabel {
    if (offsetMinutes == 0) return '';
    final n = offsetMinutes.abs();
    // جمعُ القلّة إلى العشر، ثمّ تمييزٌ مفرد: «٥ دقائق» و«١٥ دقيقة»
    final unit = n == 1
        ? 'دقيقة'
        : (n == 2 ? 'دقيقتين' : (n <= 10 ? '$n دقائق' : '$n دقيقة'));
    return offsetMinutes < 0 ? 'قبل الأذان بـ$unit' : 'بعد الأذان بـ$unit';
  }

  /// سطرُ الحساب تحت الساعة — ما يُطمئن صاحبَه أن الوقت ليس مكتوباً بيده
  String get sourceLabel {
    if (!isComputed) return 'ساعةٌ ثابتة';
    final where = cityLabel.isEmpty ? 'موقعك' : cityLabel;
    final offset = offsetLabel.isEmpty ? '' : ' — $offsetLabel';
    return 'يُحسب كلَّ يومٍ من $where$offset';
  }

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
