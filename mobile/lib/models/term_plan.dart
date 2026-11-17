/// الخطة الفصلية بطبقاتها: إطارُ الدار الزمني، ولقاءاتُ الطالب، ومؤشرات
/// إنجاز الأهداف.

import '../utils/arabic_plural.dart';

int? _int(dynamic v) {
  if (v == null) return null;
  if (v is num) return v.toInt();
  return int.tryParse('$v');
}

num? _num(dynamic v) {
  if (v == null) return null;
  if (v is num) return v;
  return num.tryParse('$v');
}

/// الإطار الزمني والأهداف الكليّة لخطةٍ فصلية
class TermInfo {
  /// العدد الإجمالي للقاءات الفصل
  final int? totalMeetings;

  /// نصيبُ الأسبوع منها — يشتقّه الخادم من المدّة والعدد
  final int? meetingsPerWeek;

  /// **أيامُ لقاءات هذه الخطة** — وفارغةً تُقرأ أيامُ الحلقة.
  ///
  /// وكانت الأيامُ للحلقة وحدَها، فحلقةٌ دوامُها السبت لا يمكن أن
  /// يكون لطالبها خطّةٌ فردية ثلاثاءَ وخميساً: تُؤرَّخ بطاقاتُ لقاءاته
  /// بالسبوت وهو لا يحضر فيها.
  ///
  /// **وخلوُّها يعني «أيامَ حلقتي» لا «لا أيامَ لي»**.
  final List<String> days;

  /// هدفٌ لا يُقاس بعدد: «تخريج دفعة جديدة من الحفظة»
  final String goalNote;

  /// أهدافُ الدار الكليّة بالأجزاء
  final int? memorizeParts;
  final int? reviewParts;

  const TermInfo({
    this.totalMeetings,
    this.meetingsPerWeek,
    this.days = const [],
    this.goalNote = '',
    this.memorizeParts,
    this.reviewParts,
  });

  factory TermInfo.fromJson(Map<String, dynamic>? j) {
    final m = j ?? const {};
    return TermInfo(
      totalMeetings: _int(m['totalMeetings']),
      meetingsPerWeek: _int(m['meetingsPerWeek']),
      days: m['days'] is List
          ? List<String>.from(
              (m['days'] as List).map((d) => '$d').where((d) => d.isNotEmpty))
          : const [],
      goalNote: '${m['goalNote'] ?? ''}',
      memorizeParts: _int(m['memorizeParts']),
      reviewParts: _int(m['reviewParts']),
    );
  }

  Map<String, dynamic> toJson() => {
        'totalMeetings': totalMeetings,
        'meetingsPerWeek': meetingsPerWeek,
        'days': days,
        'goalNote': goalNote,
        'memorizeParts': memorizeParts,
        'reviewParts': reviewParts,
      };

  bool get isEmpty =>
      totalMeetings == null &&
      days.isEmpty &&
      goalNote.isEmpty &&
      memorizeParts == null &&
      reviewParts == null;
}

/// نصيبُ مسارٍ واحد من لقاءٍ واحد
class MeetingSide {
  final String progressId;
  final String type; // 'new' أو 'test'
  final int fromPage;
  final int toPage;
  final int? newFromPage;
  final int? newToPage;
  final num pages;
  final int? part;
  final int? testNumber;
  final String status; // pending | done | absent
  final num? score;
  final DateTime? doneAt;
  final bool edited;
  final String note;

  /// السورُ التي في مقرَّر اللقاء — يحسبها الخادم ويُرسلها
  final String surahs;

  /// مقرَّرُ اللقاء بالآيات حين تكون الآيةُ مكيالَ القسمة
  final int? fromAyah;
  final int? toAyah;

  /// وموضعُ النصف حين يكون النصفُ مكيالَ القسمة: صفرٌ لأعلى الصفحة
  /// وواحدٌ لأسفلها. ولا يُرسَلان إلا لمن قُسّم بالأنصاف
  final int? fromHalf;
  final int? toHalf;

  /// **كم آيةً في مقرَّر هذا اللقاء** — يحسبها الخادم من حدود الصفحات.
  ///
  /// وبها يُسجَّل المنفَّذُ بالآية: الصفحةُ فيها عشرُ آياتٍ وقد حفظ
  /// ثمانياً. و`null` لمقرَّرٍ طرفُه نصفُ صفحة: لا تُعرَف آياتُه
  /// يقيناً، فلا يُفتَح له هذا الباب.
  final int? assignedAyahs;

  const MeetingSide({
    required this.progressId,
    required this.type,
    required this.fromPage,
    required this.toPage,
    required this.pages,
    this.newFromPage,
    this.newToPage,
    this.part,
    this.testNumber,
    this.status = 'pending',
    this.score,
    this.doneAt,
    this.edited = false,
    this.note = '',
    this.surahs = '',
    this.fromAyah,
    this.toAyah,
    this.fromHalf,
    this.toHalf,
    this.assignedAyahs,
  });

  factory MeetingSide.fromJson(Map<String, dynamic> j) => MeetingSide(
        progressId: '${j['progressId'] ?? ''}',
        type: j['type'] == 'test' ? 'test' : 'new',
        fromPage: _int(j['fromPage']) ?? 1,
        toPage: _int(j['toPage']) ?? 1,
        newFromPage: _int(j['newFromPage']),
        newToPage: _int(j['newToPage']),
        pages: _num(j['pages']) ?? 0,
        part: _int(j['part']),
        testNumber: _int(j['testNumber']),
        status: const ['pending', 'done', 'absent'].contains(j['status'])
            ? '${j['status']}'
            : 'pending',
        score: _num(j['score']),
        doneAt: j['doneAt'] == null ? null : DateTime.tryParse('${j['doneAt']}'),
        edited: j['edited'] == true,
        note: '${j['note'] ?? ''}',
        surahs: '${j['surahs'] ?? ''}',
        fromAyah: _int(j['fromAyah']),
        toAyah: _int(j['toAyah']),
        fromHalf: _int(j['newFromHalf'] ?? j['fromHalf']),
        toHalf: _int(j['newToHalf'] ?? j['toHalf']),
        assignedAyahs: _int(j['assignedAyahs']),
      );

  bool get isTest => type == 'test';
  bool get isDone => status == 'done';
  bool get isAbsent => status == 'absent';

  /// قُسّم هذا اللقاء بالآيات لا بالصفحات
  bool get byAyah => fromAyah != null && toAyah != null;

  /// ولا مقرَّرَ له: صفرُ صفحاتٍ **وصفرُ آيات** — فكسرُ الصفحة قد
  /// يُقرَّب إلى صفرٍ وفيه آياتٌ تُسمَّع
  bool get isEmpty => pages == 0 && !byAyah;

  /// المدى كما يُقرأ: «الصفحات ٢٢-٢٥» أو «الصفحة ٢٢» أو «نصف صفحة
  /// ٣٤٢ (الأعلى)» لمن قُسّم بالأنصاف
  String get rangeLabel {
    final from = newFromPage ?? fromPage;
    final to = newToPage ?? toPage;
    if (isEmpty) return 'لا مقرّر';
    return pageRangeLabel(from, to, fromHalf: fromHalf, toHalf: toHalf);
  }

  /// المدى ومعه السورة: «الصفحة ٥٤٢ — المجادلة».
  ///
  /// و«الصفحة ٥٤٢» وحدها لا يعرف منها الشيخُ ما يُسمّعه حتى يفتح
  /// المصحف.
  /// ولا سورةَ لما لا مقرَّرَ له — «لا مقرّر — المجادلة» تناقضٌ يُقرأ
  String get rangeWithSurah =>
      (surahs.isEmpty || isEmpty) ? rangeLabel : '$rangeLabel — $surahs';

  /// حجمُ المقرَّر: صفحاتٍ أو آيات — وبالكسر حين يكون كسراً.
  ///
  /// و«٠٫٥٥ صفحات» لا تُقرأ، فمن قُسّم له بالآيات يُقال له عددُ آياته:
  /// «١١ آية» خبرٌ يُعمَل به، وكسرُ الصفحة حسابٌ داخليّ.
  ///
  /// **والعددُ يُعدّ على مذاهب العربية الأربعة** لا على مذهبٍ واحد:
  /// كان يُكتب «$n آية» لكلّ ما فوق الواحد، فيُقرأ «٢ آية» و«٥ آية».
  String get pagesLabel {
    if (byAyah) return ayahCount(toAyah! - fromAyah! + 1);
    if (pages == 0) return '—';
    return pageCount(pages);
  }
}

/// لقاءٌ واحد كما يُعرَض في بطاقته: فيه حفظُه ومراجعتُه معاً
class MeetingCard {
  final int index;

  /// pending | done | absent | partial
  ///
  /// و«partial» حالٌ قائمةٌ بنفسها: سمّع الحفظ ولم يسمّع المراجعة (أو
  /// العكس)، فلا هي إتمامٌ ولا غياب.
  final String status;
  final num? score;
  final bool isNext;
  final MeetingSide? memorize;
  final MeetingSide? review;

  /// **موعدُ اللقاء المرسوم** — يحسبه الخادم من أيام دوام الحلقة وتاريخِ
  /// بدء الفصل: حلقةٌ دوامُها السبتَ والثلاثاءَ والخميس، فاللقاء الأوّل
  /// أوّلُ يومٍ منها يقع في البدء أو بعده، والثاني ما يليه.
  ///
  /// وهو غيرُ `heldAt`: ذاك يومُ انعقاده فعلاً، وهذا يومُه في الرسم.
  /// وما لا يُحسَب لا يُخمَّن: حلقةٌ بلا أيام دوامٍ تبقى بطاقتُها بلا
  /// تاريخ ولا يُكتب لها يومٌ من عندنا.
  final DateTime? plannedDate;
  final String plannedDay;

  /// **لقاءٌ زائدٌ على ما يسعه الفصل** — لا موضعَ له في التقويم.
  ///
  /// فخلوُّ التاريخ وجهان: جدولٌ لا تُحسَب تواريخُه أصلاً (لا أيامَ
  /// ولا بدء)، ولقاءٌ عددُه يتجاوز ما تسعه مدّةُ الفصل على أيامه.
  /// ولولا هذا الوسمُ لَاستوى البابان في العرض: فراغٌ لا يُدرى
  /// أعطبٌ هو أم زيادةٌ على الفصل.
  final bool beyondTerm;

  const MeetingCard({
    required this.index,
    this.status = 'pending',
    this.score,
    this.isNext = false,
    this.memorize,
    this.review,
    this.plannedDate,
    this.plannedDay = '',
    this.beyondTerm = false,
  });

  factory MeetingCard.fromJson(Map<String, dynamic> j) => MeetingCard(
        index: _int(j['index']) ?? 0,
        status: const ['pending', 'done', 'absent', 'partial']
                .contains(j['status'])
            ? '${j['status']}'
            : 'pending',
        score: _num(j['score']),
        isNext: j['isNext'] == true,
        memorize: j['memorize'] is Map
            ? MeetingSide.fromJson(Map<String, dynamic>.from(j['memorize'] as Map))
            : null,
        review: j['review'] is Map
            ? MeetingSide.fromJson(Map<String, dynamic>.from(j['review'] as Map))
            : null,
        plannedDate: j['plannedDate'] == null
            ? null
            : DateTime.tryParse('${j['plannedDate']}'),
        plannedDay: '${j['plannedDay'] ?? ''}',
        beyondTerm: j['beyondTerm'] == true,
      );

  bool get isDone => status == 'done';
  bool get isAbsent => status == 'absent';
  bool get isPartial => status == 'partial';
  bool get isPending => status == 'pending';

  /// يوم انعقاد اللقاء — يُقرأ من أيّ مسارٍ سجّله
  DateTime? get heldAt => memorize?.doneAt ?? review?.doneAt;

  /// موعدُ اللقاء كما يُقرأ: «الخميس ٢٠٢٦/٠٧/٠٢».
  ///
  /// ويُفضَّل يومُ انعقاده على يوم رسمه إن وقع: الرسمُ توقُّعٌ، والوقوعُ
  /// خبر. ومن انعقد لقاؤه في غير يومه (تأجيلٌ أو تعويض) يُقرأ يومُه هو.
  ///
  /// **والاثنان ليسا من جنسٍ واحد**، فلا يُقرآن بمِسطرةٍ واحدة:
  ///
  ///   `heldAt` **لحظةٌ** وقعت، فتُقرأ بساعة القارئ (`toLocal`).
  ///
  ///   `plannedDate` **تاريخٌ** لا لحظة — «الخميس الثاني من تمّوز» —
  ///   يبنيه الخادمُ منتصفَ ليلٍ بتوقيت UTC. فلو قُرئ بساعة القارئ
  ///   لَانزاح يوماً كاملاً عند من هو غربَ غرينتش، فيُكتب تاريخُ
  ///   الأربعاء واسمُ الخميس في سطرٍ واحد. فيُقرأ كما بُني: بـUTC.
  String get whenLabel {
    final held = heldAt;
    final at = held ?? plannedDate;
    if (at == null) return beyondTerm ? 'بعد نهاية الفصل' : '';
    final d = held != null ? at.toLocal() : at.toUtc();
    final ymd = '${d.year}/${d.month.toString().padLeft(2, '0')}/'
        '${d.day.toString().padLeft(2, '0')}';
    // واسمُ اليوم من الخادم لموعد الرسم، ومن التاريخ نفسه لِما انعقد
    final day = held != null ? _dayName(d) : plannedDay;
    return day.isEmpty ? ymd : '$day $ymd';
  }

  static const _days = [
    'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس',
    'الجمعة', 'السبت', 'الأحد'
  ];

  static String _dayName(DateTime d) => _days[(d.weekday - 1) % 7];

  String get statusLabel {
    if (isDone) return 'منجَز';
    if (isAbsent) return 'غياب';
    if (isPartial) return 'منجَز جزئياً';
    return isNext ? 'اللقاء القادم' : 'لم يأتِ بعد';
  }
}

/// حصيلةُ لقاءات الطالب ومقرّرِ فصله
class MeetingsReport {
  final List<MeetingCard> meetings;
  final int? nextIndex;
  final int total;
  final int done;
  final int partial;
  final int absent;
  final int pending;
  final String termTitle;
  final DateTime? startDate;
  final DateTime? endDate;

  const MeetingsReport({
    this.meetings = const [],
    this.nextIndex,
    this.total = 0,
    this.done = 0,
    this.partial = 0,
    this.absent = 0,
    this.pending = 0,
    this.termTitle = '',
    this.startDate,
    this.endDate,
  });

  factory MeetingsReport.fromJson(Map<String, dynamic> j) {
    final summary = j['summary'] is Map
        ? Map<String, dynamic>.from(j['summary'] as Map)
        : const <String, dynamic>{};
    final term = j['term'] is Map
        ? Map<String, dynamic>.from(j['term'] as Map)
        : const <String, dynamic>{};
    return MeetingsReport(
      meetings: (j['meetings'] as List? ?? const [])
          .map((e) => MeetingCard.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
      nextIndex: _int(j['nextIndex']),
      total: _int(summary['total']) ?? 0,
      done: _int(summary['done']) ?? 0,
      partial: _int(summary['partial']) ?? 0,
      absent: _int(summary['absent']) ?? 0,
      pending: _int(summary['pending']) ?? 0,
      termTitle: '${term['title'] ?? ''}',
      startDate: term['startDate'] == null
          ? null
          : DateTime.tryParse('${term['startDate']}'),
      endDate: term['endDate'] == null
          ? null
          : DateTime.tryParse('${term['endDate']}'),
    );
  }

  bool get isEmpty => meetings.isEmpty;

  /// نسبةُ ما أُنجز — المنجَز جزئياً يُحسب نصفاً، فهو نصفُ لقاء حقاً.
  ///
  /// والحصرُ بيدٍ لا بـclamp: تلك تردّ `num` فلا تقبلها `double`.
  double get progress {
    if (total == 0) return 0;
    final value = (done + partial / 2) / total;
    if (value < 0) return 0;
    return value > 1 ? 1 : value;
  }
}

/// مؤشرات مسارٍ واحد في خطة
class TrackKpi {
  final bool enabled;
  final int students;
  final int targetPages;
  final int coveredPages;
  final num coveredPercent;
  final num meetingsPercent;
  final num coveredParts;
  final int meetingsTotal;
  final int meetingsDone;
  final int meetingsAbsent;

  const TrackKpi({
    this.enabled = false,
    this.students = 0,
    this.targetPages = 0,
    this.coveredPages = 0,
    this.coveredPercent = 0,
    this.meetingsPercent = 0,
    this.coveredParts = 0,
    this.meetingsTotal = 0,
    this.meetingsDone = 0,
    this.meetingsAbsent = 0,
  });

  factory TrackKpi.fromJson(Map<String, dynamic>? j) {
    final m = j ?? const {};
    final mt = m['meetings'] is Map
        ? Map<String, dynamic>.from(m['meetings'] as Map)
        : const <String, dynamic>{};
    return TrackKpi(
      enabled: m['enabled'] == true,
      students: _int(m['students']) ?? 0,
      targetPages: _int(m['targetPages']) ?? 0,
      coveredPages: _int(m['coveredPages']) ?? 0,
      coveredPercent: _num(m['coveredPercent']) ?? 0,
      meetingsPercent: _num(m['meetingsPercent']) ?? 0,
      coveredParts: _num(m['coveredParts']) ?? 0,
      meetingsTotal: _int(mt['total']) ?? 0,
      meetingsDone: _int(mt['done']) ?? 0,
      meetingsAbsent: _int(mt['absent']) ?? 0,
    );
  }
}

/// مؤشرات أداء خطة: ما أُنجز من أهدافها، وأين موضعُها من الزمن
class PlanKpis {
  final String title;
  final String scope;
  final int students;
  final int derivedPlans;

  /// كم مضى من الفصل — به يُقاس التقدّم لا بالنسبة وحدها
  final num? elapsedPercent;
  final int? onTrack;
  final int? offTrack;
  final TrackKpi memorize;
  final TrackKpi review;
  final TermInfo term;

  /// أهداف الدار الكليّة مقابل ما تحقّق منها
  final String goalNote;
  final num? memorizeGoalPercent;
  final num? reviewGoalPercent;
  final num memorizePartsDone;
  final num reviewPartsDone;

  const PlanKpis({
    this.title = '',
    this.scope = 'group',
    this.students = 0,
    this.derivedPlans = 0,
    this.elapsedPercent,
    this.onTrack,
    this.offTrack,
    this.memorize = const TrackKpi(),
    this.review = const TrackKpi(),
    this.term = const TermInfo(),
    this.goalNote = '',
    this.memorizeGoalPercent,
    this.reviewGoalPercent,
    this.memorizePartsDone = 0,
    this.reviewPartsDone = 0,
  });

  factory PlanKpis.fromJson(Map<String, dynamic> j) {
    final plan = j['plan'] is Map
        ? Map<String, dynamic>.from(j['plan'] as Map)
        : const <String, dynamic>{};
    final tracks = j['tracks'] is Map
        ? Map<String, dynamic>.from(j['tracks'] as Map)
        : const <String, dynamic>{};
    final goals = j['goals'] is Map
        ? Map<String, dynamic>.from(j['goals'] as Map)
        : const <String, dynamic>{};
    return PlanKpis(
      title: '${plan['title'] ?? ''}',
      scope: '${plan['scope'] ?? 'group'}',
      students: _int(j['students']) ?? 0,
      derivedPlans: _int(j['derivedPlans']) ?? 0,
      elapsedPercent: _num(j['elapsedPercent']),
      onTrack: _int(j['onTrack']),
      offTrack: _int(j['offTrack']),
      memorize: TrackKpi.fromJson(tracks['memorize'] is Map
          ? Map<String, dynamic>.from(tracks['memorize'] as Map)
          : null),
      review: TrackKpi.fromJson(tracks['review'] is Map
          ? Map<String, dynamic>.from(tracks['review'] as Map)
          : null),
      term: TermInfo.fromJson(plan['term'] is Map
          ? Map<String, dynamic>.from(plan['term'] as Map)
          : null),
      goalNote: '${goals['note'] ?? ''}',
      memorizeGoalPercent: _num(goals['memorizePercent']),
      reviewGoalPercent: _num(goals['reviewPercent']),
      memorizePartsDone: _num(goals['memorizePartsDone']) ?? 0,
      reviewPartsDone: _num(goals['reviewPartsDone']) ?? 0,
    );
  }
}
