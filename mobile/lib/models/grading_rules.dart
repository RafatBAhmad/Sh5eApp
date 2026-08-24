/// قاعدة احتساب العلامة من الأخطاء — تضبطها الدار من إعداداتها.
///
/// الشيخ في الحلقة لا يفكّر بعلامةٍ من مئة وهو يسمع؛ يعدّ ما وقع:
///   الفتح    — توقّف الطالب فلقّنه الشيخ الكلمة أو الآية التالية
///   التعتّة  — تردّد وتلعثم ثم مضى
///   التنبيه  — نبّهه على لحنٍ يسير فصحّحه
/// فيُدوّن العدد، ويُحتسب الباقي من مئة.
class GradingRules {
  final int passScore;
  final int openPenalty;
  final int hesitationPenalty;
  final int promptPenalty;
  final bool enabled;

  const GradingRules({
    this.passScore = 60,
    this.openPenalty = 5,
    this.hesitationPenalty = 3,
    this.promptPenalty = 2,
    this.enabled = true,
  });

  factory GradingRules.fromJson(Map<String, dynamic>? json) {
    int n(String key, int fallback) {
      final v = json?[key];
      if (v is num) return v.toInt();
      return int.tryParse('${v ?? ''}') ?? fallback;
    }

    return GradingRules(
      passScore: n('passScore', 60),
      openPenalty: n('openPenalty', 5),
      hesitationPenalty: n('hesitationPenalty', 3),
      promptPenalty: n('promptPenalty', 2),
      enabled: json?['enabled'] != false,
    );
  }

  /// العلامة من مئة بعد خصم الأخطاء
  int score({int open = 0, int hesitation = 0, int prompt = 0}) {
    final deduction =
        open * openPenalty + hesitation * hesitationPenalty + prompt * promptPenalty;
    final value = 100 - deduction;
    return value < 0 ? 0 : (value > 100 ? 100 : value);
  }

  bool passes(num score) => score >= passScore;

  /// وصفٌ مختصر للشيخ: «فتح ٥ • تعتّة ٣ • تنبيه ٢ • النجاح ٦٠»
  String get summary =>
      'فتح $openPenalty • تعتّة $hesitationPenalty • تنبيه $promptPenalty'
      ' • النجاح $passScore';
}
