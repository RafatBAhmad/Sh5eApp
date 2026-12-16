import 'recitation_check.dart';

/// مدٌّ قُصِّر — موضعُه ومقدارُه.
///
/// **وبالحركات لا بالمليّ ثانية.** الطالبُ يعرف «أربعُ حركات» ولا
/// يعرف «أربعُ مئةِ مليّ ثانية»، والمليّ ثانيةُ تختلف بين المتمهّل
/// والمسرع وكلاهما مصيب — فالخادمُ يقيس بإيقاع صاحبها ويردُّ الحركات.
class TajweedFinding {
  final int index;
  final String word;
  final String label;
  final int harakat;
  final int shortByHarakat;

  const TajweedFinding({
    required this.index,
    required this.word,
    required this.label,
    required this.harakat,
    required this.shortByHarakat,
  });

  factory TajweedFinding.fromJson(Map<String, dynamic> j) => TajweedFinding(
        index: (j['index'] as num?)?.toInt() ?? 0,
        word: '${j['word'] ?? ''}',
        label: '${j['label'] ?? 'مدّ'}',
        harakat: (j['harakat'] as num?)?.toInt() ?? 0,
        shortByHarakat: (j['shortByHarakat'] as num?)?.toInt() ?? 0,
      );

  /// «حركتان» لا «٢ حركة» — والعربيةُ تُثنّي وتجمع
  static String harakatText(int n) => switch (n) {
        1 => 'حركةً واحدة',
        2 => 'حركتين',
        _ => n <= 10 ? '$n حركات' : '$n حركة',
      };

  String get how => 'هذا $label، مقدارُه ${harakatText(harakat)}. '
      'وقد قصّرتَه نحوَ ${harakatText(shortByHarakat)} بإيقاع تلاوتك '
      'أنت. اسمعِ الآيةَ من القارئ وأعِدْها، وامدُدْ حتى تُتمَّ العدد.';

  /// يُعرَض في ورقة الخطأ نفسِها — فالطالبُ يتنقّل بينها كما يتنقّل بين
  /// الكلمات المتروكة، ولا يُفتَح له بابان لشيءٍ واحد
  RecitationWord get asWord => RecitationWord(
        type: 'madd',
        index: index,
        expected: word,
        note: how,
      );
}

/// ما رُدَّ من تحليل التجويد.
///
/// **و`measures` يُصرَّح به ولا يُترك للظنّ**: المقيسُ اليومَ المدودُ
/// وحدَها، لا المخارجُ ولا التفخيمُ ولا الغنّة. فمن قيل له «تجويدُك
/// سليم» وإنما قِيسَ مدُّه فقد غُشَّ، ويُقال له «مدودُك سليمة».
class TajweedReport {
  final List<String> measures;
  final bool calibrated;
  final int? beat;
  final int judged;
  final int skipped;
  final List<TajweedFinding> findings;

  const TajweedReport({
    this.measures = const [],
    this.calibrated = false,
    this.beat,
    this.judged = 0,
    this.skipped = 0,
    this.findings = const [],
  });

  factory TajweedReport.fromJson(Map<String, dynamic> j) => TajweedReport(
        measures: (j['measures'] as List? ?? const [])
            .map((e) => '$e')
            .toList(),
        calibrated: j['calibrated'] == true,
        beat: (j['beat'] as num?)?.toInt(),
        judged: (j['judged'] as num?)?.toInt() ?? 0,
        skipped: (j['skipped'] as num?)?.toInt() ?? 0,
        findings: (j['findings'] as List? ?? const [])
            .map((e) =>
                TajweedFinding.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
      );

  /// كلمةٌ تُقال لصاحبه — ولا تتجاوز ما قِيسَ إلى ما لم يُقَس
  String get verdict {
    if (!calibrated) {
      return 'التلاوةُ أقصرُ من أن يُقاس عليها إيقاعُك — سمّعْ مقطعاً أطول';
    }
    if (judged == 0) return 'لا مدَّ فرعيَّ في هذا المقطع يُقاس';
    if (findings.isEmpty) return 'أحسنتَ — مدودُك موفّاةٌ في هذا المقطع';
    return 'مدودٌ قُصِّرت: ${findings.length}';
  }
}
