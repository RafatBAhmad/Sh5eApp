/// قاعدة احتساب العلامة من الأخطاء — تضبطها الدار من إعداداتها.
///
/// الشيخ في الحلقة لا يفكّر بعلامةٍ من مئة وهو يسمع؛ يعدّ ما وقع:
///   الفتح    — توقّف الطالب فلقّنه الشيخ الكلمة أو الآية التالية
///   التعتّة  — تردّد وتلعثم ثم مضى
///   التنبيه  — نبّهه على لحنٍ يسير فصحّحه
/// فيُدوّن العدد، ويُحتسب الباقي من مئة.
class GradingRules {
  // double لا int: دارٌ تجعل التنبيه رُبعَ درجة، وint كانت تبتلع الكسر
  // فتصير ٠٫٢٥ صفراً — أي لا خصم أصلاً
  final double passScore;
  final double openPenalty;
  final double hesitationPenalty;
  final double promptPenalty;
  final bool enabled;

  const GradingRules({
    this.passScore = 60,
    this.openPenalty = 5,
    this.hesitationPenalty = 3,
    this.promptPenalty = 2,
    this.enabled = true,
  });

  factory GradingRules.fromJson(Map<String, dynamic>? json) {
    double n(String key, double fallback) {
      final v = json?[key];
      if (v is num) return v.toDouble();
      return double.tryParse('${v ?? ''}') ?? fallback;
    }

    return GradingRules(
      passScore: n('passScore', 60),
      openPenalty: n('openPenalty', 5),
      hesitationPenalty: n('hesitationPenalty', 3),
      promptPenalty: n('promptPenalty', 2),
      enabled: json?['enabled'] != false,
    );
  }

  /// العلامة من مئة بعد خصم الأخطاء.
  ///
  /// تُقرَّب إلى خانتين: ٣ × ٠٫١ تُخرج ٩٩٫٦٩٩٩٩ في حساب العشريات،
  /// فتُعرض علامةٌ مشوّهة على الشيخ.
  double score({int open = 0, int hesitation = 0, int prompt = 0}) {
    final deduction =
        open * openPenalty + hesitation * hesitationPenalty + prompt * promptPenalty;
    final value = 100 - deduction;
    final clamped = value < 0 ? 0.0 : (value > 100 ? 100.0 : value);
    return (clamped * 100).round() / 100;
  }

  /// وزنٌ معدوم = الدار لا تعدّ هذا النوع، فلا يُعرض عدّاده
  bool countsOpen() => openPenalty > 0;
  bool countsHesitation() => hesitationPenalty > 0;
  bool countsPrompt() => promptPenalty > 0;

  /// رقمٌ بلا أصفارٍ زائدة: ٥ لا ٥٫٠، و٠٫٢٥ كما هي
  static String fmt(num v) {
    if (v == v.roundToDouble()) return v.toInt().toString();
    return v.toStringAsFixed(2).replaceAll(RegExp(r'0+$'), '');
  }

  bool passes(num score) => score >= passScore;

  /// وصفٌ مختصر للشيخ: «فتح ٥ • تعتّة ٣ • تنبيه ٢ • النجاح ٦٠»
  String get summary =>
      'فتح ${fmt(openPenalty)} • تعتّة ${fmt(hesitationPenalty)}'
      ' • تنبيه ${fmt(promptPenalty)} • النجاح ${fmt(passScore)}';
}
