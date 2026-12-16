/// يومٌ واحدٌ من شريط الأسبوع.
class ReciteDay {
  /// "YYYY-MM-DD" بتوقيت صاحبه
  final String day;
  final int ayahs;
  final int goal;
  final bool met;

  const ReciteDay({
    required this.day,
    required this.ayahs,
    required this.goal,
    required this.met,
  });

  factory ReciteDay.fromJson(Map<String, dynamic> json) => ReciteDay(
        day: json['day']?.toString() ?? '',
        ayahs: (json['ayahs'] as num?)?.toInt() ?? 0,
        goal: (json['goal'] as num?)?.toInt() ?? 1,
        met: json['met'] == true,
      );

  /// حرفُ اليوم في العربية — من تاريخه لا من ترتيبه في القائمة.
  ///
  /// ويُقرأ النصُّ لا `DateTime.now()`: الخادمُ قسم الأيامَ بتوقيت
  /// صاحبها، فمن قرأها بساعة الجهاز أعادها إلى توقيتٍ آخر.
  String get letter {
    final at = DateTime.tryParse('${day}T00:00:00Z');
    if (at == null) return '';
    const letters = ['ن', 'ث', 'ر', 'خ', 'ج', 'س', 'ح'];
    // `weekday`: الإثنين ١ … الأحد ٧
    return letters[at.weekday - 1];
  }
}

/// المواظبةُ كما يراها صاحبُها: هدفُ اليوم، وما تلاه فيه، وسلسلتُه.
class ReciteSummary {
  final String day;
  final int goal;
  final int todayAyahs;

  /// كم آيةً جاءت من تسميعٍ مصحَّح، وكم من قراءةٍ مع القارئ
  final int todayChecked;
  final int todayRead;

  final bool todayMet;
  final int streakDays;

  /// سبعةُ أيامٍ من الأقدم إلى اليوم — وأيامُ الفراغ أصفارٌ لا فجوات
  final List<ReciteDay> week;

  const ReciteSummary({
    this.day = '',
    this.goal = 5,
    this.todayAyahs = 0,
    this.todayChecked = 0,
    this.todayRead = 0,
    this.todayMet = false,
    this.streakDays = 0,
    this.week = const [],
  });

  factory ReciteSummary.fromJson(Map<String, dynamic> json) {
    final today = Map<String, dynamic>.from(
      (json['today'] as Map?) ?? const {},
    );
    return ReciteSummary(
      day: json['day']?.toString() ?? '',
      goal: (json['goal'] as num?)?.toInt() ?? 5,
      todayAyahs: (today['ayahs'] as num?)?.toInt() ?? 0,
      todayChecked: (today['checked'] as num?)?.toInt() ?? 0,
      todayRead: (today['read'] as num?)?.toInt() ?? 0,
      todayMet: today['met'] == true,
      streakDays: (json['streakDays'] as num?)?.toInt() ?? 0,
      week: (json['week'] as List? ?? const [])
          .map((e) => ReciteDay.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
    );
  }

  /// ما بقي لبلوغ الهدف — ولا ينزل عن صفر
  int get remaining => goal - todayAyahs < 0 ? 0 : goal - todayAyahs;
}
