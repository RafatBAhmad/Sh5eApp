import '../utils/constants.dart';
import 'recitation_model.dart';

class Certificate {
  final String id;
  final String certificateNumber;
  final String studentId;
  final String studentName;
  final String? instituteName;
  final String? teacherName;
  final List<Part> partsCompleted;
  final DateTime issueDate;
  final String status;
  final String? grade;
  final num? score;
  final String? notes;

  /// نوع المكرمة: 'certificate' شهادة تسميع، 'shield' درع إتقان السرد
  final String kind;

  /// عدد الأجزاء التي استُحقّ بها الدرع (للدرع وحده)
  final int? awardParts;

  /// مدى السرد الذي استُحقّ به الدرع — «من ٢٦ إلى ٣٠»
  final int? awardFrom;
  final int? awardTo;

  /// **حالُ آخر طلبِ طباعةٍ لهذه الشهادة — أو `null` إن لم تُرسَل قطّ.**
  ///
  /// و`status` وحدَها لا تكفي: `requested` هي حالةُ كلِّ شهادةٍ تُصدَر،
  /// والإرسالُ لا يُغيّرها، وإلغاءُ الطلب يُعيدها إليها. فثلاثُ حالاتٍ
  /// تُقرأ لفظاً واحداً — ولا يدري صاحبُ الدار أرسل أم لم يُرسِل.
  final String? printOrderStatus;

  /// **أتعذّر على الخادم أن يعلم؟** — فرقٌ بين خلوٍّ يَعلم وخلوٍّ لا يَعلم.
  ///
  /// فخلوُّ `printOrderStatus` يُقرأ «لم تُرسَل قطّ»، وهو المعنى الذي
  /// قام هذا العملُ ليرفعه. فلو تعثّر استعلامُ الطلبات ورُدَّ الخلوُّ
  /// صامتاً **لَعادت العلّةُ من باب الخطأ**.
  final bool printOrderUnknown;

  Certificate({
    required this.id,
    required this.certificateNumber,
    required this.studentId,
    required this.studentName,
    this.instituteName,
    this.teacherName,
    this.partsCompleted = const [],
    required this.issueDate,
    required this.status,
    this.grade,
    this.score,
    this.notes,
    this.kind = 'recitation',
    this.awardParts,
    this.awardFrom,
    this.awardTo,
    this.printOrderStatus,
    this.printOrderUnknown = false,
  });

  /// **ولا يُقسَر النوعُ قسراً.**
  ///
  /// `as String?` تُلقي `TypeError` لحالةٍ جاءت رقماً أو غيرَ نصّ،
  /// **فتسقط قراءةُ الشهادة كلِّها** — ولأجل حقلٍ زائدٍ عليها. فيُفحَص
  /// النوعُ ويُطرَح ما لم يصحّ.
  static String? _orderStatusOf(dynamic printOrder) {
    if (printOrder is! Map) return null;
    final status = printOrder['status'];
    return status is String ? status : null;
  }

  factory Certificate.fromJson(Map<String, dynamic> json) {
    final student = json['student'];
    final institute = json['institute'];
    final recitation = json['recitation'];

    String? teacherName;
    String? grade;
    num? score;
    if (recitation is Map) {
      final teacher = recitation['teacher'];
      if (teacher is Map) teacherName = teacher['name'];
      final result = recitation['result'];
      if (result is Map) {
        grade = result['grade'];
        score = result['score'];
      }
    }

    return Certificate(
      id: (json['_id'] ?? '').toString(),
      certificateNumber: json['certificateNumber'] ?? '',
      studentId: student is Map
          ? (student['_id'] ?? '').toString()
          : (student ?? '').toString(),
      studentName: student is Map ? (student['name'] ?? 'طالب') : 'طالب',
      instituteName: institute is Map ? institute['name'] : null,
      teacherName: teacherName,
      partsCompleted: (json['partsCompleted'] as List?)
              ?.map((p) => Part.fromJson(p))
              .toList() ??
          [],
      issueDate: DateTime.tryParse(json['issueDate'] ?? '') ?? DateTime.now(),
      status: json['status'] ?? 'requested',
      grade: grade,
      score: score,
      notes: json['notes'],
      kind: json['kind'] ?? 'recitation',
      awardParts: (json['awardParts'] as num?)?.toInt(),
      awardFrom: json['awardRange'] is Map
          ? (json['awardRange']['from'] as num?)?.toInt()
          : null,
      awardTo: json['awardRange'] is Map
          ? (json['awardRange']['to'] as num?)?.toInt()
          : null,
      printOrderStatus: _orderStatusOf(json['printOrder']),
      printOrderUnknown: json['printOrderUnknown'] == true,
    );
  }

  /// أعند المطبعة طلبٌ قائمٌ لهذه الشهادة؟ — فلا تُرسَل ثانيةً
  bool get atPress =>
      printOrderStatus == 'pending' || printOrderStatus == 'printing';

  /// **خبرُ الإرسال — يُقال صريحاً لا يُترك للظنّ.**
  ///
  /// و`null` لشهادةٍ لم تُرسَل قطّ: فلا يُكتَب لها شيء، وغيابُ الخبر
  /// هو الخبر.
  String? get pressNote {
    // ولا يُقال «لم تُرسَل» لما لا يُعلَم: الصمتُ ههنا دعوى
    if (printOrderUnknown) return 'تعذّر جلب خبر المطبعة — أعِد التحديث';
    switch (printOrderStatus) {
      case 'pending':
        return 'أُرسلت للمطبعة — بانتظار أن تبدأ';
      case 'printing':
        return 'المطبعة تطبعها الآن';
      case 'completed':
        return 'أتمّت المطبعة طباعتها';
      case 'cancelled':
        // **والملغى خبرٌ عن حاضرها لا عن ماضيها.** فطلبٌ أُلغي ثمّ
        // مضت الشهادةُ في طريقها — نُقلت يداً إلى «مطبوعة» أو
        // «مسلَّمة» — لا يُقال لصاحبها «أَعِد إرسالها» وهي مطبوعةٌ في
        // يده. فالدعوةُ إلى الإعادة تصحّ لمن وقف حيث رُدّ
        return status == 'requested'
            ? 'أُلغى طلبُ طباعتها — أَعِد إرسالها إن شئت'
            : null;
      default:
        return null;
    }
  }

  String get statusArabic => AppConstants.certificateStatusName(status);
  String get gradeArabic => AppConstants.gradeName(grade);

  bool get isShield => kind == 'shield';

  /// مدى الدرع نصّاً — «من الجزء ٢٦ إلى الجزء ٣٠»
  String? get awardRangeText => (awardFrom != null && awardTo != null)
      ? 'من الجزء $awardFrom إلى الجزء $awardTo'
      : null;

  /// وصف المكرمة: الدرع بعدد أجزائه ومداه، والشهادة **بأرقام** أجزائها.
  ///
  /// العدد وحده لا يكفي في الاثنين: «١ جزء» لا تقول للمطبعة أيَّ جزءٍ
  /// تنقش، والنازل خمسته «٢٦–٣٠» لا «١–٥». والمتّصلة تُختصر مدىً
  /// والمتفرّقة تُعدّ بأرقامها — كما يفعل الخادم في العنوان نفسه.
  String get title {
    if (isShield) {
      final range = awardRangeText;
      return range == null
          ? 'درع إتقان ${awardParts ?? 0} أجزاء'
          : 'درع إتقان ${awardParts ?? 0} أجزاء — $range';
    }

    final numbers = partsCompleted
        .map((p) => p.partNumber)
        .where((n) => n >= 1 && n <= 30)
        .toSet()
        .toList()
      ..sort();

    if (numbers.isEmpty) return 'شهادة تسميع';
    if (numbers.length == 1) return 'الجزء ${numbers.first}';

    final contiguous = numbers.last - numbers.first + 1 == numbers.length;
    return contiguous
        ? 'الأجزاء من ${numbers.first} إلى ${numbers.last}'
        : 'الأجزاء ${numbers.join('، ')}';
  }
}
