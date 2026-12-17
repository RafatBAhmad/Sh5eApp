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


/// خطأٌ كما يردّه نموذج «معلّم القرآن» — فونيماً أو صفةً أو حكماً.
///
/// **وهذا غيرُ `TajweedFinding`.** ذاك مدٌّ قُصِّر يُقاس بالزمن، وهذا
/// حرفٌ أُبدل أو حكمٌ أُخلَّ به، يعرفه نموذجٌ صوتيٌّ لا ساعة.
class TajweedError {
  /// `tajweed` حكمٌ، و`letter` حرفٌ، و`tashkeel` حركة
  final String kind;

  /// `insert` زِيد، و`delete` تُرك، و`replace` أُبدل
  final String how;

  final String rule;
  final String ruleNote;
  final String expected;
  final String said;

  /// الكلمةُ بالرسم العثماني — أنفعُ للطالب من فونيمٍ مجرّد
  final String word;

  final int? ayah;
  final int? wordIndex;

  const TajweedError({
    this.kind = 'letter',
    this.how = '',
    this.rule = '',
    this.ruleNote = '',
    this.expected = '',
    this.said = '',
    this.word = '',
    this.ayah,
    this.wordIndex,
  });

  factory TajweedError.fromJson(Map<String, dynamic> j) => TajweedError(
        kind: '${j['kind'] ?? 'letter'}',
        how: '${j['how'] ?? ''}',
        rule: '${j['rule'] ?? ''}'.trim(),
        ruleNote: '${j['ruleNote'] ?? ''}'.trim(),
        expected: '${j['expected'] ?? ''}'.trim(),
        said: '${j['said'] ?? ''}'.trim(),
        word: '${j['word'] ?? ''}'.trim(),
        ayah: (j['ayah'] as num?)?.toInt(),
        wordIndex: (j['wordIndex'] as num?)?.toInt(),
      );

  /// عنوانُ الخطأ: اسمُ الحكم إن عُرف، وإلّا نوعُه
  String get title {
    if (rule.isNotEmpty) return rule;
    return switch (kind) {
      'tajweed' => 'حكمُ تجويد',
      'tashkeel' => 'حركةٌ لم تُصَبْ',
      _ => 'حرفٌ لم يُصَبْ',
    };
  }

  /// ما جرى، بعبارةٍ يفهمها الطالب لا برمزِ الخدمة
  String get what => switch (how) {
        'delete' => 'تركتَه',
        'insert' => 'زِدتَه',
        'replace' => 'أبدلتَه بغيره',
        _ => 'لم يُصَبْ',
      };

  String get explanation {
    final parts = <String>[what];
    if (said.isNotEmpty && expected.isNotEmpty) {
      parts.add('المطلوب «$expected» وقلتَ «$said»');
    }
    if (ruleNote.isNotEmpty) parts.add(ruleNote);
    return '${parts.join('. ')}.';
  }

  RecitationWord get asWord => RecitationWord(
        type: kind == 'tajweed' ? 'madd' : 'wrong',
        index: wordIndex ?? 0,
        // الكلمةُ أوّلاً، فإن لم تُعرَف فالحرفُ المطلوب، فإن لم يكن
        // فاسمُ الحكم — ولا يُترَك الطالبُ أمام سطرٍ فارغ
        expected: word.isNotEmpty
            ? word
            : (expected.isNotEmpty ? expected : title),
        actual: said.isNotEmpty ? said : null,
        note: explanation,
      );
}

/// ما رُدَّ من تحليل التجويد.
///
/// **و`measures` يُصرَّح به ولا يُترك للظنّ**: المقيسُ اليومَ المدودُ
/// وحدَها، لا المخارجُ ولا التفخيمُ ولا الغنّة. فمن قيل له «تجويدُك
/// سليم» وإنما قِيسَ مدُّه فقد غُشَّ، ويُقال له «مدودُك سليمة».
class TajweedReport {
  /// `timing` قياسُ المدود بالزمن، و`muaalem` النموذجُ الصوتيّ
  final String engine;

  /// سببُ المجّان إن كان: `region` بلدُه، و`declared` إقرارُه
  final String? free;

  final List<String> measures;
  final bool calibrated;
  final int? beat;
  final int judged;
  final int skipped;
  final List<TajweedFinding> findings;

  /// أخطاءُ النموذج الصوتيّ — فارغةٌ في محرّك الزمن
  final List<TajweedError> errors;

  /// سمّع غيرَ ما اختار: الخدمةُ تجد الموضعَ بنفسها فتكشف ذلك
  final bool elsewhere;

  final String? note;

  const TajweedReport({
    this.engine = 'timing',
    this.free,
    this.measures = const [],
    this.calibrated = false,
    this.beat,
    this.judged = 0,
    this.skipped = 0,
    this.findings = const [],
    this.errors = const [],
    this.elsewhere = false,
    this.note,
  });

  factory TajweedReport.fromJson(Map<String, dynamic> j) => TajweedReport(
        engine: '${j['engine'] ?? 'timing'}',
        free: j['free']?.toString(),
        elsewhere: j['elsewhere'] == true,
        note: j['note']?.toString(),
        errors: (j['errors'] as List? ?? const [])
            .map((e) =>
                TajweedError.fromJson(Map<String, dynamic>.from(e as Map)))
            .toList(),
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

  /// أهذا هو النموذجُ الصوتيّ؟ به يُعرَف ما يُقال للطالب أنه قِيسَ
  bool get isMuaalem => engine == 'muaalem';

  /// كلمةٌ تُقال لصاحبه — ولا تتجاوز ما قِيسَ إلى ما لم يُقَس
  String get verdict {
    if (elsewhere) return note ?? 'ما تلوتَه ليس المقطعَ الذي اخترتَه';
    if (isMuaalem) {
      if (errors.isEmpty) return 'أحسنتَ — لم يُكشَفْ خطأٌ في هذا المقطع';
      return 'مواضعُ تحتاج مراجعة: ${errors.length}';
    }
    if (!calibrated) {
      return 'التلاوةُ أقصرُ من أن يُقاس عليها إيقاعُك — سمّعْ مقطعاً أطول';
    }
    if (judged == 0) return 'لا مدَّ فرعيَّ في هذا المقطع يُقاس';
    if (findings.isEmpty) return 'أحسنتَ — مدودُك موفّاةٌ في هذا المقطع';
    return 'مدودٌ قُصِّرت: ${findings.length}';
  }
}
