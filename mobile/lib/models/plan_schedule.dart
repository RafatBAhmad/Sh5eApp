/// جدول الخطة: إعدادات المسار، ولقاءاته، وحال الطالب منه.

import '../utils/arabic_plural.dart';

/// **الكميةُ تُقوَّم أنصافاً** — والقديمُ يبقى على حاله: خطةٌ حُفظت
/// بصفحتين تُقرأ صفحتين، وما جاء كسراً لا يُقال (٠٫٣) يُقوَّم نصفاً.
///
/// وهي عليا لا داخل صنف: يقرؤها إعدادُ المسار وحالُ الجدول معاً.
double _halfSteps(dynamic v) {
  final n = v is num ? v.toDouble() : double.tryParse('$v');
  if (n == null || n <= 0) return 1;
  final steps = (n * 2).round();
  return (steps < 1 ? 1 : (steps > 40 ? 40 : steps)) / 2;
}

/// إعدادات مسارٍ واحد (حفظ أو مراجعة) يُولَّد منه الجدول
class PlanTrack {
  final bool enabled;

  /// 'page' أو 'part' — الإدخال بالصفحة أو بالجزء، والحساب بالصفحات
  final String unit;
  final int? from;
  final int? to;


  /// الجديد في كل لقاء — نصفُ صفحةٍ أو صفحةٌ أو صفحةٌ ونصف
  final double pagesPerMeeting;

  /// اختبارات كل جزء (٤ في عُرف الدار، ٠ = بلا اختبارات)
  final int testsPerPart;

  /// عدد اللقاءات في الفصل — يُقصّ الجدول عنده
  final int? meetings;

  /// 'plan' من نقطة الخطة، 'student' من آخر ما أتمّه كلُّ طالب
  final String startFrom;

  /// كيف يُبنى الجدول:
  ///   'range'    المدى يقود، والجدول يطول أو يقصر بحسبه (الأصل)
  ///   'quantity' عددُ اللقاءات يقود، والكميةُ تُقسَم عليه (الفصلية)
  final String mode;

  /// كمية الفصل في النمط الكمّي، ووحدتُها: 'page' أو 'part'
  /// أو 'memorized' = **كلُّ محفوظه** (للمراجعة وحدها): تُقسَم أجزاؤه
  /// المحفوظة كلُّها على لقاءات الفصل بلا أن يُكتب عدد، فيتبع العددُ
  /// الطالبَ ولا يُطارَد بالتعديل كلّما زاد محفوظُه.
  final int? amount;
  final String amountUnit;

  /// مكيالُ القسمة حين تفيض اللقاءات عن المادّة:
  ///   'page' الصفحةُ أصغرُ ما يُقسَم، فما فاض بلا مقرَّر (الأصل)
  ///   'half' تُقسَم الصفحةُ نصفين بأسطرها هي — أقلُّ ما يُطلَب من مبتدئ
  ///   'ayah' تُقسَم الصفحاتُ آياتٍ فلا يبقى لقاءٌ فارغ
  final String splitBy;

  /// اتجاه الحفظ: 'auto' يُستنبَط من محفوظ الطالب، أو 'asc' صاعداً من
  /// الجزء الأول، أو 'desc' نازلاً من الثلاثين.
  ///
  /// والنازلُ ليس عكسَ الصاعد: صاعدٌ داخل الجزء، نازلٌ بين الأجزاء —
  /// فمن في الجزء ٢٨ يتلو ٥٤٢ حتى ٥٦١ ثم يقفز إلى ٥٢٢.
  final String direction;

  /// أتدور المراجعةُ على المحفوظ أم تقف عند آخره؟ (للمراجعة وحدها)
  final bool cycle;

  const PlanTrack({
    this.enabled = false,
    this.unit = 'page',
    this.from,
    this.to,
    this.pagesPerMeeting = 1,
    this.testsPerPart = 4,
    this.meetings,
    this.startFrom = 'plan',
    this.mode = 'range',
    this.amount,
    this.amountUnit = 'part',
    this.splitBy = 'page',
    this.direction = 'auto',
    this.cycle = true,
  });

  bool get isQuantity => mode == 'quantity';

  /// «كلُّ محفوظه»: لا كميةَ تُكتب — تُحسَب لكل طالبٍ من محفوظه هو
  bool get followsStudent => amountUnit == 'memorized';

  String get amountUnitLabel => switch (amountUnit) {
        'page' => 'صفحة',
        'memorized' => 'محفوظه',
        _ => 'جزء',
      };

  static int? _int(dynamic v) {
    if (v == null) return null;
    if (v is num) return v.toInt();
    return int.tryParse('$v');
  }

  factory PlanTrack.fromJson(Map<String, dynamic>? j) {
    final m = j ?? const {};
    return PlanTrack(
      enabled: m['enabled'] == true,
      unit: const ['part', 'surah'].contains(m['unit'])
          ? '${m['unit']}'
          : 'page',
      from: _int(m['from']),
      to: _int(m['to']),
      pagesPerMeeting: _halfSteps(m['pagesPerMeeting']),
      testsPerPart: _int(m['testsPerPart']) ?? 4,
      meetings: _int(m['meetings']),
      startFrom: m['startFrom'] == 'student' ? 'student' : 'plan',
      mode: m['mode'] == 'quantity' ? 'quantity' : 'range',
      amount: _int(m['amount']),
      amountUnit: const ['page', 'memorized'].contains(m['amountUnit'])
          ? '${m['amountUnit']}'
          : 'part',
      splitBy: const ['ayah', 'half'].contains(m['splitBy'])
          ? '${m['splitBy']}'
          : 'page',
      direction: const ['asc', 'desc'].contains(m['direction'])
          ? '${m['direction']}'
          : 'auto',
      cycle: m['cycle'] != false,
    );
  }

  Map<String, dynamic> toJson() => {
        'enabled': enabled,
        'unit': unit,
        'from': from,
        'to': to,
        'pagesPerMeeting': pagesPerMeeting,
        'testsPerPart': testsPerPart,
        'meetings': meetings,
        'startFrom': startFrom,
        'mode': mode,
        'amount': amount,
        'amountUnit': amountUnit,
        'splitBy': splitBy,
        'direction': direction,
        'cycle': cycle,
      };

  PlanTrack copyWith({
    bool? enabled,
    String? unit,
    int? from,
    int? to,
    double? pagesPerMeeting,
    int? testsPerPart,
    int? meetings,
    String? startFrom,
    String? mode,
    int? amount,
    String? amountUnit,
    String? splitBy,
    String? direction,
    bool? cycle,
  }) =>
      PlanTrack(
        enabled: enabled ?? this.enabled,
        unit: unit ?? this.unit,
        from: from ?? this.from,
        to: to ?? this.to,
        pagesPerMeeting: pagesPerMeeting ?? this.pagesPerMeeting,
        testsPerPart: testsPerPart ?? this.testsPerPart,
        meetings: meetings ?? this.meetings,
        startFrom: startFrom ?? this.startFrom,
        mode: mode ?? this.mode,
        amount: amount ?? this.amount,
        amountUnit: amountUnit ?? this.amountUnit,
        splitBy: splitBy ?? this.splitBy,
        direction: direction ?? this.direction,
        cycle: cycle ?? this.cycle,
      );

  /// نسخةٌ بأرقامٍ جديدة، وكلُّ ما سواها يبقى كما هو.
  ///
  /// **ولِمَ لا `copyWith`؟** لأنّها تقرأ `from ?? this.from`، فلا
  /// تستطيع **محوَ** رقم: يمسح الشيخ «٢١» من الحقل فتبقى ٢١ في الخطة.
  /// فلزم بناءٌ صريح.
  ///
  /// **ولِمَ لا بناءٌ صريحٌ في الشاشة؟** لأنّ البناء الصريح يُسقط كلَّ
  /// حقلٍ لا يُسمّى إلى أصله، ومن كتبه هناك نسي ثلاثة: الاتجاهَ
  /// والدورانَ ومكيالَ القسمة. وهو يُبنى مع **كلِّ حرفٍ يُكتَب في أيّ
  /// رقم**، فكان الشيخُ يختار «نازل ٣٠→١» ثمّ يكتب المدى فيعود
  /// «تلقائي» بلا أن يُنبَّه — ولا يظهر ذلك إلّا في جدولٍ خرج على غير
  /// ما أراد.
  ///
  /// فجُمع الأمران ههنا: الأرقامُ تُمحى، وما سواها محفوظٌ بحكم الموضع.
  /// ومن زاد حقلاً في `PlanTrack` زاده هنا مرّةً واحدة.
  PlanTrack withNumbers({
    required int? from,
    required int? to,
    required int? meetings,
    required int? amount,
  }) =>
      PlanTrack(
        enabled: enabled,
        unit: unit,
        from: from,
        to: to,
        pagesPerMeeting: pagesPerMeeting,
        testsPerPart: testsPerPart,
        meetings: meetings,
        startFrom: startFrom,
        mode: mode,
        amount: amount,
        amountUnit: amountUnit,
        splitBy: splitBy,
        direction: direction,
        cycle: cycle,
      );

  /// أعلى حدٍّ للإدخال بحسب الوحدة: ٦٠٤ صفحةً، أو ٣٠ جزءاً، أو ١١٤ سورة.
  ///
  /// **ولا يُستعمَل اليوم في موضع** — وإنّما يُذكَر ههنا لأنّه لو أُغفل
  /// لَورث منه أوّلُ من يربط حدودَ الإدخال سقفَ الصفحات لسورةٍ سقفُها
  /// مئةٌ وأربع عشرة، فيقبل الحقلُ «٥٠٠» ويردّها الخادمُ بلا بيان.
  int get maxValue => switch (unit) {
        'part' => 30,
        'surah' => 114,
        _ => 604,
      };
  String get unitLabel => switch (unit) {
        'part' => 'جزء',
        'surah' => 'سورة',
        _ => 'صفحة',
      };
}

/// لقاءٌ واحد في جدول طالب
class PlanItem {
  final int index;

  /// 'new' لقاء حفظٍ جديد، 'test' اختبار
  final String type;
  final int fromPage;
  final int toPage;
  final int? newFromPage;
  final int? newToPage;
  final num pages;

  /// مقرَّرُ اللقاء بالآيات حين تكون الآيةُ مكيالَ القسمة — بالترقيم
  /// المتّصل من أوّل الفاتحة. و`surahs` يحمل وصفَه المقروء
  /// («المجادلة ١–٦»)، فلا يُترجَم الرقمُ في الهاتف.
  final int? fromAyah;
  final int? toAyah;

  /// وموضعُ النصف حين يكون النصفُ مكيالَ القسمة: صفرٌ لأعلى الصفحة
  /// وواحدٌ لأسفلها. ولا يُرسَلان إلا لمن قُسّم بالأنصاف
  final int? fromHalf;
  final int? toHalf;
  final int? part;
  final int? testNumber;

  /// 'pending' | 'done' | 'absent'
  final String status;
  final num? score;
  final DateTime? doneAt;

  /// عُدّل مداه بيد الشيخ — إعادة التوليد لا تدهسه
  final bool edited;
  final String note;

  /// السورُ التي في مقرَّر اللقاء: «المجادلة» أو «المجادلة، الحشر».
  ///
  /// يحسبها الخادمُ ويُرسلها — وجدولُ السور مئةٌ وأربع عشرة، فلا يُكتب
  /// في الموضعين فيفترقا يوماً ولا يُدرى أيُّهما الصواب.
  final String surahs;

  const PlanItem({
    required this.index,
    required this.type,
    required this.fromPage,
    required this.toPage,
    required this.pages,
    this.newFromPage,
    this.newToPage,
    this.fromAyah,
    this.toAyah,
    this.fromHalf,
    this.toHalf,
    this.part,
    this.testNumber,
    this.status = 'pending',
    this.score,
    this.doneAt,
    this.edited = false,
    this.note = '',
    this.surahs = '',
  });

  static int? _int(dynamic v) {
    if (v == null) return null;
    if (v is num) return v.toInt();
    return int.tryParse('$v');
  }

  factory PlanItem.fromJson(Map<String, dynamic> j) => PlanItem(
        index: _int(j['index']) ?? 0,
        type: j['type'] == 'test' ? 'test' : 'new',
        fromPage: _int(j['fromPage']) ?? 1,
        toPage: _int(j['toPage']) ?? 1,
        newFromPage: _int(j['newFromPage']),
        newToPage: _int(j['newToPage']),
        pages: (j['pages'] is num) ? j['pages'] as num : 0,
        fromAyah: _int(j['fromAyah']),
        toAyah: _int(j['toAyah']),
        fromHalf: _int(j['newFromHalf'] ?? j['fromHalf']),
        toHalf: _int(j['newToHalf'] ?? j['toHalf']),
        part: _int(j['part']),
        testNumber: _int(j['testNumber']),
        status: const ['pending', 'done', 'absent'].contains(j['status'])
            ? '${j['status']}'
            : 'pending',
        score: j['score'] is num ? j['score'] as num : null,
        doneAt: j['doneAt'] != null ? DateTime.tryParse('${j['doneAt']}') : null,
        edited: j['edited'] == true,
        note: '${j['note'] ?? ''}',
        surahs: '${j['surahs'] ?? ''}',
      );

  bool get isTest => type == 'test';
  bool get isDone => status == 'done';
  bool get isAbsent => status == 'absent';
  bool get isPending => status == 'pending';

  /// عنوان اللقاء كما يُقرأ: «اختبار ٢ — الجزء ١» أو «حفظ — الجزء ١»
  String get title {
    final p = part != null ? ' — الجزء $part' : '';
    return isTest ? 'اختبار $testNumber$p' : 'حفظ$p';
  }

  /// **لقاءٌ بلا مقرَّر** — يقع حين تفيض اللقاءاتُ عن الصفحات.
  ///
  /// فخمسون لقاءً لأربعين صفحةً تُوزَّع عليها الصفحاتُ فيبقى عشرةُ
  /// لقاءاتٍ بلا جديد، مبثوثةً بينها لا مجموعةً في آخرها.
  bool get isRest => !isTest && pages == 0 && fromAyah == null;

  /// قُسّم هذا اللقاء بالآيات لا بالصفحات
  bool get byAyah => fromAyah != null && toAyah != null;

  /// مدى التسميع: «الصفحات ١-١٠» أو «الصفحة ٦»
  ///
  /// وما لا مقرَّرَ له لا يُسمّى له صفحة. والبياناتُ تحمل للقاء الفارغ
  /// رقمَ الصفحة التالية (الحقلان مطلوبان في النموذج)، فكان يُقرأ
  /// «الصفحة ٥٤٧ — ٠ ص» ثم يليه «الصفحة ٥٤٧ — ١ ص»: صفحةٌ مكرّرة في
  /// الظاهر، وإنّما الأولى راحةٌ لا تسميعَ فيها.
  String get rangeLabel {
    if (isRest) return 'لا مقرّر';
    // وبالآيات تُذكَر الصفحةُ ويُذكَر معها موضعُها منها: «ص٥٤٢» وحدها
    // لا تقول للطالب أيَّ ستٍّ من آياتها يُسمّع
    return pageRangeLabel(fromPage, toPage,
        fromHalf: fromHalf, toHalf: toHalf);
  }

  /// المدى ومعه السورة: «الصفحة ٥٤٢ — المجادلة».
  ///
  /// و«الصفحة ٥٤٢» وحدها لا تقول للطالب شيئاً، ولا يعرف الشيخُ منها
  /// ما يُسمّعه حتى يفتح المصحف.
  String get rangeWithSurah =>
      (surahs.isEmpty || isRest) ? rangeLabel : '$rangeLabel — $surahs';

  /// الجديد في هذا اللقاء وحده — ما بعده تراكمٌ لتثبيته
  String? get newLabel {
    if (isTest || newFromPage == null || newToPage == null) return null;
    if (newFromPage == fromPage && newToPage == toPage) return null;
    return newFromPage == newToPage
        ? 'الجديد: صفحة $newFromPage'
        : 'الجديد: $newFromPage-$newToPage';
  }
}

/// حال الطالب من فصله — به يقرّر الشيخ رفع الكمية
class PlanPace {
  final int total;
  final int done;
  final int absent;
  final int remaining;
  final int pagesLeft;
  final int? lastMemorizedPage;

  /// ما بقي من صفحاتٍ على ما بقي من لقاءات — السرعة التي يُتمّ بها
  /// الفصل في موعده
  final num requiredPerMeeting;

  const PlanPace({
    this.total = 0,
    this.done = 0,
    this.absent = 0,
    this.remaining = 0,
    this.pagesLeft = 0,
    this.lastMemorizedPage,
    this.requiredPerMeeting = 0,
  });

  static int _int(dynamic v) => v is num ? v.toInt() : (int.tryParse('$v') ?? 0);

  factory PlanPace.fromJson(Map<String, dynamic>? j) {
    final m = j ?? const {};
    return PlanPace(
      total: _int(m['total']),
      done: _int(m['done']),
      absent: _int(m['absent']),
      remaining: _int(m['remaining']),
      pagesLeft: _int(m['pagesLeft']),
      lastMemorizedPage:
          m['lastMemorizedPage'] == null ? null : _int(m['lastMemorizedPage']),
      requiredPerMeeting:
          m['requiredPerMeeting'] is num ? m['requiredPerMeeting'] as num : 0,
    );
  }

  double get progress => total == 0 ? 0 : done / total;
}

/// جدول طالبٍ في مسارٍ واحد
class PlanProgress {
  final String id;
  final String track;
  final String planTitle;
  final List<PlanItem> items;
  final PlanPace pace;
  final DateTime? startDate;
  final DateTime? endDate;
  /// الجديد في كل لقاء — نصفُ صفحةٍ أو صفحةٌ أو صفحةٌ ونصف
  final double pagesPerMeeting;

  /// نمطُ الجدول من إعداداته: 'quantity' عددُ لقاءاته مُلزِم والكميةُ
  /// تُقسَم عليه، و'range' المدى يقود
  final String mode;

  /// حدودُ الجدول الكمّي — بها يُعدَّل بدل السرعة
  final int? amount;
  final String amountUnit;
  final int? meetings;

  const PlanProgress({
    required this.id,
    required this.track,
    required this.items,
    required this.pace,
    this.planTitle = '',
    this.startDate,
    this.endDate,
    this.pagesPerMeeting = 1,
    this.mode = 'range',
    this.amount,
    this.amountUnit = 'part',
    this.meetings,
  });

  bool get isQuantity => mode == 'quantity';
  String get amountUnitLabel => amountUnit == 'page' ? 'صفحة' : 'جزء';

  factory PlanProgress.fromJson(Map<String, dynamic> j) {
    final plan = j['plan'];
    final cfg = j['config'] is Map ? j['config'] as Map : const {};
    return PlanProgress(
      id: '${j['_id'] ?? j['progressId'] ?? ''}',
      track: j['track'] == 'review' ? 'review' : 'memorize',
      planTitle: plan is Map ? '${plan['title'] ?? ''}' : '${j['planTitle'] ?? ''}',
      items: (j['items'] as List? ?? const [])
          .map((e) => PlanItem.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList(),
      pace: PlanPace.fromJson(
          j['pace'] is Map ? Map<String, dynamic>.from(j['pace'] as Map) : null),
      startDate: j['startDate'] != null
          ? DateTime.tryParse('${j['startDate']}')
          : null,
      endDate:
          j['endDate'] != null ? DateTime.tryParse('${j['endDate']}') : null,
      pagesPerMeeting: cfg['pagesPerMeeting'] is num
          ? _halfSteps(cfg['pagesPerMeeting'])
          : 1,
      mode: cfg['mode'] == 'quantity' ? 'quantity' : 'range',
      amount: cfg['amount'] is num ? (cfg['amount'] as num).toInt() : null,
      amountUnit: cfg['amountUnit'] == 'page' ? 'page' : 'part',
      meetings:
          cfg['meetings'] is num ? (cfg['meetings'] as num).toInt() : null,
    );
  }

  String get trackLabel => track == 'review' ? 'المراجعة' : 'الحفظ';

  /// أول لقاءٍ لم يُنفَّذ — هو ما يُعرَض على الشيخ اليوم
  PlanItem? get next {
    for (final i in items) {
      if (i.isPending) return i;
    }
    return null;
  }
}
