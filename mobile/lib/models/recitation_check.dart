/// موضعُ كلمةٍ واحدة في المقابلة.
///
/// و`type` أربعة: `ok` أُصيبت، و`wrong` أُبدلت بغيرها، و`missed` تُركت،
/// و`extra` زِيدت ليست من النصّ. ويُزاد عليها `madd` من تحليل التجويد:
/// كلمةٌ أُصيب نصُّها وقُصِّر مدُّها — وليست من المقابلة في شيء، وإنما
/// تُعرَض في الورقة نفسِها لأنّ الطالبَ يريدها كما يريد تلك.
class RecitationWord {
  final String type;
  final int index;
  final String? expected;
  final String? actual;

  /// توضيحٌ لهذا الموضع بعينه، يَغلِب الشرحَ العامَّ لنوعه.
  ///
  /// فالمتروكةُ كالمتروكة يُقال فيهما قولٌ واحد، وأمّا المدُّ فيختلف
  /// بمقداره: «قصّرتَ حركتين» غيرُ «قصّرتَ أربعاً».
  final String? note;

  const RecitationWord({
    required this.type,
    required this.index,
    this.expected,
    this.actual,
    this.note,
  });

  factory RecitationWord.fromJson(Map<String, dynamic> j) => RecitationWord(
        type: '${j['type'] ?? 'ok'}',
        index: (j['index'] as num?)?.toInt() ?? 0,
        expected: j['expected']?.toString(),
        actual: j['actual']?.toString(),
      );

  bool get isOk => type == 'ok';

  /// ما يُعرض في مكان الكلمة: المتروكةُ تُعرض بالمطلوب لتُقرأ، والزائدةُ
  /// بما قيل فعلاً — وإلا ظهرت فراغاتٌ لا يُفهم ما تعنيه
  String get display => expected ?? actual ?? '';

  /// وما قاله الطالب في موضع الكلمة المبدَلة — إن خالف المطلوب.
  ///
  /// **والمبدَلةُ وحدها لها وجهان**، وكانت تُعرض بوجهٍ واحد: المطلوبُ
  /// فقط. فيرى الطالبُ الكلمةَ الصحيحة مُعلَّمةً ولا يرى ما قال هو —
  /// فلا يعرف أين زلّ لسانُه. والشيخُ في الحلقة يقول «قلتَ ملك،
  /// والصواب ربّ» لا «الصواب ربّ» وحدها.
  String? get saidInstead =>
      type == 'wrong' && actual != null && actual != expected ? actual : null;
}

/// نتيجةُ مقابلة تلاوةٍ بنصّها — كما يحسبها الخادم.
class RecitationCheck {
  final int total;
  final int correct;
  final double score;
  final List<RecitationWord> diff;
  final List<RecitationWord> missed;
  final List<RecitationWord> extra;
  final List<RecitationWord> wrong;

  const RecitationCheck({
    this.total = 0,
    this.correct = 0,
    this.score = 0,
    this.diff = const [],
    this.missed = const [],
    this.extra = const [],
    this.wrong = const [],
  });

  static List<RecitationWord> _list(dynamic v) => (v as List? ?? const [])
      .map((e) => RecitationWord.fromJson(Map<String, dynamic>.from(e as Map)))
      .toList();

  factory RecitationCheck.fromJson(Map<String, dynamic> j) => RecitationCheck(
        total: (j['total'] as num?)?.toInt() ?? 0,
        correct: (j['correct'] as num?)?.toInt() ?? 0,
        score: (j['score'] as num?)?.toDouble() ?? 0,
        diff: _list(j['diff']),
        missed: _list(j['missed']),
        extra: _list(j['extra']),
        wrong: _list(j['wrong']),
      );

  int get mistakes => missed.length + extra.length + wrong.length;

  /// الأخطاءُ بترتيب وقوعها في النصّ.
  ///
  /// و`missed` و`wrong` و`extra` مفرّقةٌ بأنواعها — وهي نافعةٌ للعدّ،
  /// لا للتنقّل: الطالبُ يمرّ على أخطائه كما وقعت، الأولى فالثانية، لا
  /// متروكاتٍ كلَّها ثم مبدَلاتٍ كلَّها.
  List<RecitationWord> get mistakeWords =>
      diff.where((w) => !w.isOk).toList();

  /// كلمةٌ تُقال لصاحبها — لا رقمٌ يُلقى في وجهه.
  ///
  /// والثناءُ قبل التنبيه: هكذا يُصحّح الشيخُ في الحلقة.
  String get verdict {
    if (total == 0) return 'لم يصل شيءٌ من تلاوتك';
    if (mistakes == 0) return 'أحسنتَ — تلاوةٌ بلا خطأ';
    if (score >= 90) return 'أحسنتَ، وبقيت كلماتٌ يسيرة';
    if (score >= 75) return 'جيّد — راجِعْ ما تحته خطّ';
    if (score >= 50) return 'تحتاج مراجعةً قبل التسميع';
    return 'أعِدْ حفظَ هذا المقطع ثم سمّعه';
  }
}
