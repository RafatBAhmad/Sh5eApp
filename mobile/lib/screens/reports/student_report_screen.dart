import 'dart:math' as math;
import 'dart:ui' show ImageFilter;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../models/grading_rules.dart';
import '../../providers/auth_provider.dart';
import '../../providers/member_provider.dart';
import '../../providers/report_provider.dart';
import '../../utils/arabic_plural.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
import '../../widgets/nudge_button.dart';
import '../../widgets/prior_record_sheet.dart';
import '../../widgets/ui_kit.dart';

/// تقرير تقدم الطالب: رحلة الحفظ (شبكة/مسار)، النتائج، الحضور، السلوك.
class StudentReportScreen extends StatefulWidget {
  final String studentId;
  final String? studentName;

  const StudentReportScreen({
    super.key,
    required this.studentId,
    this.studentName,
  });

  @override
  State<StudentReportScreen> createState() => _StudentReportScreenState();
}

class _StudentReportScreenState extends State<StudentReportScreen> {
  // عرض الحفظ: false = شبكة الأجزاء، true = مسار الرحلة (شجرة المعالم)
  bool _journeyMode = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<ReportProvider>().fetchStudentReport(widget.studentId);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Text('تقرير ${widget.studentName ?? 'الطالب'}'),
        actions: [
          // تنبيهٌ يدويّ يخصّ هذا الطالب — يصله هو ووليُّ أمره.
          // من لا يملكه لا يراه: الشيخ لا يرى إلا طلاب حلقاته أصلاً
          if (context.read<AuthProvider>().user?.canManage == true ||
              context.read<AuthProvider>().user?.isTeacher == true)
            NudgeButton(
              subject: NudgeSubject.student,
              id: widget.studentId,
            ),
          // لقاءات الفصل: عشرون بطاقةً فيها ما أُنجز وما بقي — وهي
          // المدخل الذي طلبته الدار: «زرٌّ للقاءات، لما أكبس عليه تظهر
          // اللقاءات ومقدارُ الحفظ والمراجعة»
          IconButton(
            tooltip: 'لقاءات الفصل',
            icon: const Icon(Icons.event_note_outlined),
            onPressed: () => context.push(
                '/reports/student/${widget.studentId}/meetings'
                '?name=${Uri.encodeComponent(widget.studentName ?? '')}'),
          ),
          // شهادة آخر الفصل — يفتحها الشيخ والوليّ والطالب نفسه
          IconButton(
            tooltip: 'شهادة نهاية الفصل',
            icon: const Icon(Icons.workspace_premium_outlined),
            onPressed: () => context.push(
                '/reports/student/${widget.studentId}/term-certificate'
                '?name=${Uri.encodeComponent(widget.studentName ?? '')}'),
          ),
          // كشفٌ بمدىً يختاره: علامات كل يوم وما طُلب فيه
          IconButton(
            tooltip: 'كشف بين تاريخين',
            icon: const Icon(Icons.date_range_outlined),
            onPressed: () => context.push(
                '/reports/student/${widget.studentId}/log'
                '?name=${Uri.encodeComponent(widget.studentName ?? '')}'),
          ),
        ],
      ),
      body: Consumer<ReportProvider>(
        builder: (context, provider, child) {
          if (provider.isLoading) {
            return const Center(child: CircularProgressIndicator());
          }

          final report = provider.studentReport;
          if (report == null) {
            return ErrorRetry(
              message: provider.error ?? 'تعذر تحميل التقرير',
              onRetry: () => provider.fetchStudentReport(widget.studentId),
            );
          }

          final memorization = report['memorization'] ?? {};
          final recitations = report['recitations'] ?? {};
          final attendance = report['attendance'] ?? {};
          final behavior = report['behavior'] ?? {};
          final semester = report['semester'] ?? {};
          final curve = List<Map<String, dynamic>>.from(report['curve'] ?? []);
          final pace = (report['pace'] as Map?) ?? const {};
          final sard = (report['sard'] as Map?) ?? const {};
          // تقدّمُه في كلّ خطّةٍ على حدة — ومن كان في حلقتين لم يُفرَّق
          // له بينهما إلّا هنا
          final plans =
              List<Map<String, dynamic>>.from(report['plans'] ?? const []);
          // لقاءات الحلقة: علامة الحفظ والمراجعة وواجب اللقاء القادم
          final sessions =
              List<Map<String, dynamic>>.from(report['sessions'] ?? const []);
          // شبكة الأجزاء تُظهر المحفوظ كله: المسمَّع + السابق
          final partsPassed = List<int>.from(
              memorization['partsAll'] ?? memorization['partsPassed'] ?? []);
          final priorParts = List<int>.from(memorization['priorParts'] ?? []);
          final priorSardParts =
              List<int>.from(memorization['priorSardParts'] ?? []);
          // الشيخ والمشرف ومالك الدار يُثبّتون رصيد ما قبل التطبيق —
          // والشيخ لا يبلغ شاشة الأعضاء أصلاً فمن هنا مدخله
          final viewer = context.read<AuthProvider>().user;
          final canEditPrior = viewer?.canManage == true ||
              viewer?.isTeacher == true;
          final passedCount = (memorization['totalMemorized'] ??
              memorization['partsPassedCount'] ??
              partsPassed.length) as int;
          final progress = (memorization['progressPercent'] ?? 0).toDouble();

          return Stack(
            children: [
              ListView(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
                children: [
                  FadeInUp(child: _HeroProgress(count: passedCount, percent: progress)),
                  const SizedBox(height: 14),

                  // بطاقات إحصائية زجاجية متدرّجة
                  FadeInUp(
                    delay: const Duration(milliseconds: 60),
                    child: Row(
                      children: [
                        Expanded(
                          child: _GradientStat(
                            gradient: const [Color(0xFF2E7D5B), Color(0xFF2A8C7C)],
                            icon: Icons.check_circle_outline,
                            value: '${recitations['passed'] ?? 0}',
                            label: 'تسميعات ناجحة',
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _GradientStat(
                            gradient: const [Color(0xFFC0492F), Color(0xFFD9663F)],
                            icon: Icons.refresh_outlined,
                            value: '${recitations['failed'] ?? 0}',
                            label: 'محاولات راسبة',
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: _GradientStat(
                            gradient: AppTheme.goldGradient,
                            icon: Icons.grade_outlined,
                            value: recitations['averageScore'] != null
                                ? '${recitations['averageScore']}'
                                : '—',
                            label: 'متوسط الدرجات',
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),

                  // مدّة الفصل واللقاءات المتبقية (إن تحدّدت تواريخه)
                  if (semester['termStartDate'] != null &&
                      semester['termEndDate'] != null)
                    FadeInUp(
                      delay: const Duration(milliseconds: 90),
                      child: _SemesterCard(semester: semester),
                    ),

                  // الحضور
                  if (((attendance['present'] ?? 0) +
                          (attendance['absent'] ?? 0) +
                          (attendance['late'] ?? 0)) >
                      0)
                    FadeInUp(
                      delay: const Duration(milliseconds: 110),
                      child: GlassCard(
                        margin: const EdgeInsets.only(top: 4, bottom: 12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const _SectionTitle(
                                icon: Icons.event_available_outlined,
                                title: 'الحضور'),
                            const SizedBox(height: 8),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceAround,
                              children: [
                                _MiniStat(
                                    label: 'حاضر',
                                    value: attendance['present'] ?? 0,
                                    color: Colors.green),
                                _MiniStat(
                                    label: 'غائب',
                                    value: attendance['absent'] ?? 0,
                                    color: Colors.red),
                                _MiniStat(
                                    label: 'متأخر',
                                    value: attendance['late'] ?? 0,
                                    color: Colors.orange),
                                _MiniStat(
                                    label: 'مستأذن',
                                    value: attendance['excused'] ?? 0,
                                    color: Colors.blueGrey),
                              ],
                            ),
                            if (attendance['rate'] != null) ...[
                              const SizedBox(height: 8),
                              Text('نسبة الحضور: ${attendance['rate']}%'),
                            ],
                          ],
                        ),
                      ),
                    ),

                  // السلوك
                  if ((behavior['count'] ?? 0) > 0)
                    FadeInUp(
                      delay: const Duration(milliseconds: 130),
                      child: GlassCard(
                        margin: const EdgeInsets.only(bottom: 12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const _SectionTitle(
                                icon: Icons.emoji_events_outlined,
                                title: 'السلوك'),
                            const SizedBox(height: 8),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceAround,
                              children: [
                                _MiniStat(
                                    label: 'مجموع النقاط',
                                    value: behavior['points'] ?? 0,
                                    color: (behavior['points'] ?? 0) >= 0
                                        ? Colors.green
                                        : Colors.red),
                                _MiniStat(
                                    label: 'إيجابي',
                                    value: behavior['positive'] ?? 0,
                                    color: Colors.green),
                                _MiniStat(
                                    label: 'ملاحظات',
                                    value: behavior['negative'] ?? 0,
                                    color: Colors.orange),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),

                  // الرصيد السابق — ما حفظه وما سرده قبل التطبيق.
                  // يظهر لمن يملك تعديله ولو كان فارغاً، فمن هنا يُثبَّت
                  if (priorParts.isNotEmpty || canEditPrior)
                    FadeInUp(
                      delay: const Duration(milliseconds: 140),
                      child: _PriorRecordCard(
                        studentId: widget.studentId,
                        studentName: widget.studentName ?? 'الطالب',
                        priorParts: priorParts,
                        priorNote: '${memorization['priorNote'] ?? ''}',
                        priorSardParts: priorSardParts,
                        priorSardNote: '${memorization['priorSardNote'] ?? ''}',
                        passedCount:
                            (memorization['partsPassedCount'] ?? 0) as int,
                        canEdit: canEditPrior,
                        onSaved: () => context
                            .read<ReportProvider>()
                            .fetchStudentReport(widget.studentId),
                      ),
                    ),

                  // آخر لقاء: علامته وواجب اللقاء القادم — كان الطالب
                  // لا يرى ما سجّله شيخه عنه ولا ما هو مطلوب منه
                  if (sessions.isNotEmpty)
                    FadeInUp(
                      delay: const Duration(milliseconds: 138),
                      child: _LastSessionCard(session: sessions.last),
                    ),

                  // منحنى العلامات: الحفظ والمراجعة عبر اللقاءات.
                  // يظهر بلقاءٍ مُقيَّمٍ واحد — كان يشترط لقاءين فيغيب
                  // القسم كلّه عمّن له لقاءٌ واحد بلا بيان
                  if (sessions.isNotEmpty)
                    FadeInUp(
                      delay: const Duration(milliseconds: 140),
                      child: _SessionsChartCard(sessions: sessions),
                    ),

                  // مسار السرد: المطلوب الآن والمحطات المنجزة
                  if (sard.isNotEmpty)
                    FadeInUp(
                      delay: const Duration(milliseconds: 142),
                      child: _SardCard(sard: sard),
                    ),

                  // وتيرة الحفظ وفترات الفتور
                  if (pace.isNotEmpty)
                    FadeInUp(
                      delay: const Duration(milliseconds: 145),
                      child: _PaceCard(pace: pace),
                    ),

                  // تقدّمُه في خططه — لكلّ خطّةٍ سطرُها باسم حلقتها
                  if (plans.isNotEmpty)
                    FadeInUp(
                      delay: const Duration(milliseconds: 147),
                      child: _PlansCard(plans: plans),
                    ),

                  // منحنى التقدم في الحفظ عبر الزمن
                  if (curve.length >= 2)
                    FadeInUp(
                      delay: const Duration(milliseconds: 150),
                      child: GlassCard(
                        margin: const EdgeInsets.only(bottom: 12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const _SectionTitle(
                                icon: Icons.show_chart,
                                title: 'منحنى التقدم في الحفظ'),
                            const SizedBox(height: 16),
                            SizedBox(height: 180, child: _curveChart(curve)),
                            const SizedBox(height: 8),
                            Text(
                              'الأجزاء المُتقنة تراكمياً عبر ${curve.length} تسميعاً',
                              style: TextStyle(
                                  fontSize: 12, color: Colors.grey[600]),
                            ),
                          ],
                        ),
                      ),
                    ),

                  // رحلة الحفظ — شبكة أو مسار حسب الوضع المختار
                  FadeInUp(
                    delay: const Duration(milliseconds: 170),
                    child: GlassCard(
                      margin: const EdgeInsets.only(bottom: 4),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          _SectionTitle(
                            icon: _journeyMode
                                ? Icons.timeline_outlined
                                : Icons.grid_view_outlined,
                            title: _journeyMode
                                ? 'رحلة الحفظ'
                                : 'الأجزاء المُتقنة',
                          ),
                          const SizedBox(height: 12),
                          AnimatedSwitcher(
                            duration: const Duration(milliseconds: 350),
                            child: _journeyMode
                                ? _JourneyPath(
                                    key: const ValueKey('journey'),
                                    passed: partsPassed.toSet())
                                : _PartsGrid(
                                    key: const ValueKey('grid'),
                                    passed: partsPassed.toSet()),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),

              // شريط تنقّل عائم منحنٍ للتبديل بين العرضين
              Positioned(
                left: 0,
                right: 0,
                bottom: 20,
                child: Center(
                  child: _FloatingToggle(
                    journeyMode: _journeyMode,
                    onChanged: (v) => setState(() => _journeyMode = v),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _curveChart(List<Map<String, dynamic>> curve) {
    return LineChart(
      LineChartData(
        minY: 0,
        gridData: const FlGridData(show: true),
        titlesData: FlTitlesData(
          topTitles:
              const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          rightTitles:
              const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          bottomTitles:
              const AxisTitles(sideTitles: SideTitles(showTitles: false)),
          leftTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 28,
              interval: 5,
              getTitlesWidget: (v, _) =>
                  Text('${v.toInt()}', style: const TextStyle(fontSize: 10)),
            ),
          ),
        ),
        borderData: FlBorderData(show: false),
        lineBarsData: [
          LineChartBarData(
            isCurved: true,
            color: AppTheme.primaryColor,
            barWidth: 3,
            dotData: const FlDotData(show: true),
            belowBarData: BarAreaData(
              show: true,
              color: AppTheme.primaryColor.withValues(alpha: 0.1),
            ),
            spots: [
              for (var i = 0; i < curve.length; i++)
                FlSpot(i.toDouble(),
                    (curve[i]['partsCumulative'] ?? 0).toDouble()),
            ],
          ),
        ],
      ),
    );
  }
}

/// آخر لقاء: علامته وواجبه القادم.
///
/// الطالب كان لا يرى ما سجّله شيخه عنه في الحلقة ولا ما طُلب منه للمرة
/// القادمة، فيسأل عنه أو ينساه.
class _LastSessionCard extends StatelessWidget {
  final Map<String, dynamic> session;
  const _LastSessionCard({required this.session});

  // fmt لا toStringAsFixed(0): دارٌ أوزانها عشرية تُخرج ٩٦٫٢٥، وتقريبُها
  // إلى ٩٦ يُري الطالب غيرَ علامته
  String _gradeText(dynamic grade) =>
      grade == null ? '—' : '${GradingRules.fmt(grade as num)} / 100';

  Widget _gradeTile(String label, String value, Color color) => Column(
        children: [
          Text(value,
              style: TextStyle(
                  fontSize: 18, fontWeight: FontWeight.bold, color: color)),
          Text(label,
              style: const TextStyle(fontSize: 12, color: Colors.grey)),
        ],
      );

  @override
  Widget build(BuildContext context) {
    final memo = (session['memorization'] as Map?) ?? const {};
    final review = (session['review'] as Map?) ?? const {};
    final next = (session['nextAssignment'] as Map?) ?? const {};
    final attended = session['attended'] == true;
    final date = DateTime.tryParse('${session['date']}');
    final dateText =
        date == null ? '' : '${date.year}/${date.month}/${date.day}';

    final nextMemo = '${next['memorization'] ?? ''}'.trim();
    final nextReview = '${next['review'] ?? ''}'.trim();

    return GlassCard(
      margin: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _SectionTitle(
              icon: Icons.assignment_turned_in_outlined,
              title: 'آخر لقاء${dateText.isEmpty ? '' : ' — $dateText'}'),
          const SizedBox(height: 12),
          if (!attended)
            Text(
              session['status'] == 'excused' ? 'كنت مستأذناً' : 'لم تحضر',
              style: TextStyle(color: Colors.grey[700]),
            )
          else ...[
            Row(
              children: [
                Expanded(
                  child: _gradeTile(
                      'الحفظ', _gradeText(memo['grade']), AppTheme.primaryColor),
                ),
                Expanded(
                  child: _gradeTile('المراجعة', _gradeText(review['grade']),
                      AppTheme.secondaryColor),
                ),
              ],
            ),
            if ('${memo['amount'] ?? ''}'.trim().isNotEmpty ||
                '${review['amount'] ?? ''}'.trim().isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                'سمّعت: ${memo['amount'] ?? ''}'
                '${'${review['amount'] ?? ''}'.trim().isEmpty ? '' : ' • راجعت: ${review['amount']}'}',
                style: TextStyle(fontSize: 12, color: Colors.grey[700]),
              ),
            ],
          ],
          if (nextMemo.isNotEmpty || nextReview.isNotEmpty) ...[
            const Divider(height: 20),
            const Text('واجب اللقاء القادم',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
            const SizedBox(height: 4),
            if (nextMemo.isNotEmpty)
              Row(children: [
                const Icon(Icons.menu_book_outlined,
                    size: 16, color: AppTheme.primaryColor),
                const SizedBox(width: 6),
                Expanded(child: Text('حفظ: $nextMemo')),
              ]),
            if (nextReview.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(children: [
                  const Icon(Icons.repeat,
                      size: 16, color: AppTheme.secondaryColor),
                  const SizedBox(width: 6),
                  Expanded(child: Text('مراجعة: $nextReview')),
                ]),
              ),
          ],
        ],
      ),
    );
  }
}

/// منحنى علامات اللقاءات: خطّ للحفظ وخطّ للمراجعة.
///
/// يوم الغياب فراغٌ في الخطّ لا نقطةُ صفر: الصفر يقول «سمّع فأخفق»،
/// والغياب يقول «لم يكن هناك» — والخلط بينهما يشوّه القراءة كلها.
class _SessionsChartCard extends StatelessWidget {
  final List<Map<String, dynamic>> sessions;
  const _SessionsChartCard({required this.sessions});

  /// نقاط مسارٍ واحد — والفراغ (nullSpot) يوم لا علامة فيه.
  ///
  /// تُعاد فارغةً إن لم يكن في المسار علامةٌ واحدة: قائمةٌ كلها فراغات
  /// تُسقط fl_chart بـLateInitializationError على mostRightSpot، فالطالب
  /// الذي سمّع ولم يراجع كان تقريره يعرض مربّعاً أحمر بدل منحناه.
  List<FlSpot> _spots(String key) {
    if (_countWith(key) == 0) return const [];
    final out = <FlSpot>[];
    for (var i = 0; i < sessions.length; i++) {
      final part = (sessions[i][key] as Map?) ?? const {};
      final grade = part['grade'];
      out.add(grade == null
          ? FlSpot.nullSpot
          : FlSpot(i.toDouble(), (grade as num).toDouble()));
    }
    return out;
  }

  /// خطّ مسارٍ للرسم، أو null إن لم يكن فيه ما يُرسم
  LineChartBarData? _bar(String key, Color color) {
    final spots = _spots(key);
    if (spots.isEmpty) return null;
    return LineChartBarData(
      isCurved: true,
      preventCurveOverShooting: true,
      color: color,
      barWidth: 3,
      dotData: const FlDotData(show: true),
      spots: spots,
    );
  }

  int _countWith(String key) => sessions
      .where((s) => ((s[key] as Map?) ?? const {})['grade'] != null)
      .length;

  double _averageOf(String key) {
    final values = sessions
        .map((s) => ((s[key] as Map?) ?? const {})['grade'])
        .whereType<num>()
        .toList();
    if (values.isEmpty) return 0;
    return values.reduce((a, b) => a + b) / values.length;
  }

  @override
  Widget build(BuildContext context) {
    final absences = sessions.where((s) => s['attended'] != true).length;
    final memBar = _bar('memorization', AppTheme.primaryColor);
    final revBar = _bar('review', AppTheme.secondaryColor);
    final bars = [if (memBar != null) memBar, if (revBar != null) revBar];

    // لا علامة بعد: لا منحنى يُرسم — ونقول ذلك بدل بطاقةٍ فارغة
    if (bars.isEmpty) {
      return GlassCard(
        margin: const EdgeInsets.only(bottom: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const _SectionTitle(
                icon: Icons.stacked_line_chart, title: 'علاماتك عبر اللقاءات'),
            const SizedBox(height: 10),
            Text(
              'لم تُسجَّل علامات بعد — يظهر المنحنى مع أول لقاءٍ مُقيَّم.',
              style: TextStyle(fontSize: 12, color: Colors.grey[600]),
            ),
          ],
        ),
      );
    }

    return GlassCard(
      margin: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _SectionTitle(
              icon: Icons.stacked_line_chart, title: 'علاماتك عبر اللقاءات'),
          const SizedBox(height: 12),
          // لا نُعلِّم مساراً لا خطّ له
          Row(
            children: [
              if (memBar != null) _legendDot(AppTheme.primaryColor, 'الحفظ'),
              if (memBar != null && revBar != null) const SizedBox(width: 14),
              if (revBar != null)
                _legendDot(AppTheme.secondaryColor, 'المراجعة'),
            ],
          ),
          const SizedBox(height: 12),
          SizedBox(
            height: 190,
            child: LineChart(
              LineChartData(
                minY: 0,
                maxY: 100,
                gridData: const FlGridData(show: true, horizontalInterval: 25),
                titlesData: FlTitlesData(
                  topTitles:
                      const AxisTitles(sideTitles: SideTitles(showTitles: false)),
                  rightTitles:
                      const AxisTitles(sideTitles: SideTitles(showTitles: false)),
                  bottomTitles:
                      const AxisTitles(sideTitles: SideTitles(showTitles: false)),
                  leftTitles: AxisTitles(
                    sideTitles: SideTitles(
                      showTitles: true,
                      reservedSize: 32,
                      interval: 25,
                      getTitlesWidget: (v, _) => Text('${v.toInt()}',
                          style: const TextStyle(fontSize: 10)),
                    ),
                  ),
                ),
                borderData: FlBorderData(show: false),
                lineBarsData: bars,
              ),
            ),
          ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 10,
            runSpacing: 6,
            children: [
              // متوسط مسارٍ بلا علامات ليس صفراً — بل لا شيء
              if (memBar != null)
                _chip('متوسط الحفظ',
                    '${_averageOf('memorization').toStringAsFixed(0)}/100'),
              if (revBar != null)
                _chip('متوسط المراجعة',
                    '${_averageOf('review').toStringAsFixed(0)}/100'),
              _chip(
                  'لقاءات مُقيَّمة',
                  '${_countWith('memorization') > _countWith('review') ? _countWith('memorization') : _countWith('review')}'),
              if (absences > 0) _chip('غياب', '$absences'),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'الفراغ في الخطّ يوم لم تحضر فيه — لا علامة صفر.',
            style: TextStyle(fontSize: 11, color: Colors.grey[600]),
          ),
        ],
      ),
    );
  }

  Widget _legendDot(Color color, String label) => Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
              width: 10,
              height: 10,
              decoration:
                  BoxDecoration(color: color, shape: BoxShape.circle)),
          const SizedBox(width: 5),
          Text(label, style: const TextStyle(fontSize: 12)),
        ],
      );

  Widget _chip(String label, String value) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: AppTheme.primaryColor.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Text('$label: $value',
            style: const TextStyle(
                fontSize: 11, fontWeight: FontWeight.bold)),
      );
}

/// بطاقة البطل: حلقة تقدم دائرية + النسبة (مع احتفال عند بلوغ 15 جزءاً).
class _HeroProgress extends StatelessWidget {
  final int count;
  final double percent;
  const _HeroProgress({required this.count, required this.percent});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 22),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: AppTheme.primaryGradient,
          begin: Alignment.topRight,
          end: Alignment.bottomLeft,
        ),
        borderRadius: BorderRadius.circular(AppTheme.radiusXl),
        boxShadow: [
          BoxShadow(
            color: AppTheme.primaryColor.withValues(alpha: 0.3),
            blurRadius: 18,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Column(
        children: [
          SizedBox(
            width: 150,
            height: 150,
            child: Stack(
              alignment: Alignment.center,
              children: [
                SizedBox(
                  width: 150,
                  height: 150,
                  child: TweenAnimationBuilder<double>(
                    tween: Tween(
                        begin: 0, end: (percent / 100).clamp(0.0, 1.0)),
                    duration: const Duration(milliseconds: 900),
                    curve: Curves.easeOutCubic,
                    builder: (context, p, _) => CircularProgressIndicator(
                      value: p,
                      strokeWidth: 12,
                      backgroundColor: Colors.white24,
                      valueColor:
                          const AlwaysStoppedAnimation<Color>(Colors.white),
                    ),
                  ),
                ),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text('$count',
                        style: const TextStyle(
                            fontSize: 40,
                            fontWeight: FontWeight.bold,
                            color: Colors.white)),
                    const Text('من 30 جزءاً',
                        style:
                            TextStyle(fontSize: 12, color: Colors.white70)),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Text('نسبة الحفظ: ${percent.toStringAsFixed(1)}%',
              style: const TextStyle(
                  color: Colors.white, fontWeight: FontWeight.bold)),
          if (count >= 15)
            const Padding(
              padding: EdgeInsets.only(top: 6),
              child: Text('🎉 تجاوز نصف القرآن — ما شاء الله',
                  style: TextStyle(color: Colors.amberAccent, fontSize: 12)),
            ),
        ],
      ),
    );
  }
}

/// بطاقة إحصائية زجاجية بخلفية متدرّجة.
class _GradientStat extends StatelessWidget {
  final List<Color> gradient;
  final IconData icon;
  final String value;
  final String label;
  const _GradientStat({
    required this.gradient,
    required this.icon,
    required this.value,
    required this.label,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 8),
      decoration: BoxDecoration(
        gradient: LinearGradient(
            colors: gradient,
            begin: Alignment.topRight,
            end: Alignment.bottomLeft),
        borderRadius: BorderRadius.circular(AppTheme.radiusLg),
        boxShadow: [
          BoxShadow(
            color: gradient.last.withValues(alpha: 0.28),
            blurRadius: 10,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        children: [
          Icon(icon, color: Colors.white, size: 22),
          const SizedBox(height: 6),
          Text(value,
              style: const TextStyle(
                  color: Colors.white,
                  fontSize: 20,
                  fontWeight: FontWeight.bold)),
          const SizedBox(height: 2),
          Text(label,
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white70, fontSize: 11)),
        ],
      ),
    );
  }
}

/// بطاقة مدّة الفصل الدراسي واللقاءات المتبقية.
class _SemesterCard extends StatelessWidget {
  final Map semester;
  const _SemesterCard({required this.semester});

  String _fmt(dynamic iso) {
    final d = DateTime.tryParse(iso?.toString() ?? '')?.toLocal();
    if (d == null) return '—';
    return '${d.year}/${d.month.toString().padLeft(2, '0')}/${d.day.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final timePct = (semester['timeProgressPercent'] ?? 0).toDouble();
    return GlassCard(
      margin: const EdgeInsets.only(top: 4, bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _SectionTitle(
              icon: Icons.calendar_month_outlined, title: 'الفصل الدراسي'),
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('البداية: ${_fmt(semester['termStartDate'])}',
                  style: const TextStyle(fontSize: 12)),
              Text('النهاية: ${_fmt(semester['termEndDate'])}',
                  style: const TextStyle(fontSize: 12)),
            ],
          ),
          const SizedBox(height: 10),
          ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: LinearProgressIndicator(
              value: (timePct / 100).clamp(0.0, 1.0),
              minHeight: 8,
              backgroundColor: Colors.grey.withValues(alpha: 0.2),
              valueColor:
                  const AlwaysStoppedAnimation(AppTheme.secondaryColor),
            ),
          ),
          const SizedBox(height: 10),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceAround,
            children: [
              _MiniStat(
                  label: 'لقاءات مطلوبة',
                  value: semester['sessions'] ?? 0,
                  color: AppTheme.primaryColor),
              _MiniStat(
                  label: 'منقضية (تقديري)',
                  value: semester['sessionsElapsed'] ?? 0,
                  color: Colors.orange),
              _MiniStat(
                  label: 'متبقّية (تقديري)',
                  value: semester['sessionsRemaining'] ?? 0,
                  color: Colors.green),
              _MiniStat(
                  label: 'أيام متبقّية',
                  value: semester['daysRemaining'] ?? 0,
                  color: Colors.blueGrey),
            ],
          ),
        ],
      ),
    );
  }
}

/// مسار الرحلة المتعرّج (شجرة المعالم) — 30 عقدة على منحنى متموّج.
class _JourneyPath extends StatelessWidget {
  final Set<int> passed;
  const _JourneyPath({super.key, required this.passed});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final width = constraints.maxWidth;
        const nodeSize = 54.0;
        const vGap = 82.0;
        final centerX = width / 2;
        final amp = math.max(0.0, (width / 2) - (nodeSize / 2) - 10);
        final totalHeight = 30 * vGap + 30;

        final points = <Offset>[];
        for (var i = 0; i < 30; i++) {
          final y = 30 + i * vGap;
          final x = centerX + amp * math.sin(i * math.pi / 3);
          points.add(Offset(x, y));
        }

        final nodes = <Widget>[];
        for (var i = 0; i < 30; i++) {
          final part = i + 1;
          final done = passed.contains(part);
          final isMilestone = part % 5 == 0;
          nodes.add(Positioned(
            left: points[i].dx - nodeSize / 2,
            top: points[i].dy - nodeSize / 2,
            child: _JourneyNode(
              part: part,
              done: done,
              isMilestone: isMilestone,
              size: nodeSize,
            ),
          ));
        }

        return SizedBox(
          width: width,
          height: totalHeight,
          child: Stack(
            children: [
              Positioned.fill(
                child: CustomPaint(
                  painter: _PathPainter(points: points, passed: passed),
                ),
              ),
              ...nodes,
            ],
          ),
        );
      },
    );
  }
}

class _JourneyNode extends StatelessWidget {
  final int part;
  final bool done;
  final bool isMilestone;
  final double size;
  const _JourneyNode({
    required this.part,
    required this.done,
    required this.isMilestone,
    required this.size,
  });

  @override
  Widget build(BuildContext context) {
    IconData? badge;
    if (part == 30) {
      badge = Icons.workspace_premium; // ختمة القرآن
    } else if (part == 15) {
      badge = Icons.star; // نصف القرآن
    } else if (isMilestone) {
      badge = Icons.emoji_events;
    }

    return Tooltip(
      message: 'الجزء $part — ${done ? 'تم الحفظ' : 'لم يُحفظ بعد'}',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: size,
            height: size,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              gradient: done
                  ? LinearGradient(
                      colors: part >= 30
                          ? AppTheme.goldGradient
                          : AppTheme.primaryGradient,
                      begin: Alignment.topRight,
                      end: Alignment.bottomLeft,
                    )
                  : null,
              color: done ? null : Colors.white,
              shape: BoxShape.circle,
              border: Border.all(
                color: done
                    ? Colors.white
                    : (isMilestone
                        ? AppTheme.secondaryColor
                        : Colors.grey.withValues(alpha: 0.4)),
                width: isMilestone ? 2.5 : 1.5,
              ),
              boxShadow: done
                  ? [
                      BoxShadow(
                        color: AppTheme.primaryColor.withValues(alpha: 0.35),
                        blurRadius: 8,
                        offset: const Offset(0, 3),
                      ),
                    ]
                  : null,
            ),
            child: badge != null
                ? Icon(badge,
                    color: done ? Colors.white : AppTheme.secondaryColor,
                    size: 24)
                : Text('$part',
                    style: TextStyle(
                        color: done ? Colors.white : Colors.grey[600],
                        fontWeight: FontWeight.bold,
                        fontSize: 16)),
          ),
          if (badge != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text('$part',
                  style: TextStyle(
                      fontSize: 10,
                      color: done ? AppTheme.primaryColor : Colors.grey,
                      fontWeight: FontWeight.bold)),
            ),
        ],
      ),
    );
  }
}

/// يرسم المسار المتموّج الواصل بين العقد.
class _PathPainter extends CustomPainter {
  final List<Offset> points;
  final Set<int> passed;
  _PathPainter({required this.points, required this.passed});

  @override
  void paint(Canvas canvas, Size size) {
    if (points.length < 2) return;
    final base = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 6
      ..strokeCap = StrokeCap.round
      ..color = Colors.grey.withValues(alpha: 0.25);

    final path = Path()..moveTo(points.first.dx, points.first.dy);
    for (var i = 1; i < points.length; i++) {
      final prev = points[i - 1];
      final curr = points[i];
      final midY = (prev.dy + curr.dy) / 2;
      path.cubicTo(prev.dx, midY, curr.dx, midY, curr.dx, curr.dy);
    }
    canvas.drawPath(path, base);
  }

  @override
  bool shouldRepaint(covariant _PathPainter old) =>
      old.points != points || old.passed != passed;
}

/// شبكة الأجزاء الثلاثين (العرض البديل).
class _PartsGrid extends StatelessWidget {
  final Set<int> passed;
  const _PartsGrid({super.key, required this.passed});

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: List.generate(30, (i) {
        final part = i + 1;
        final done = passed.contains(part);
        return Container(
          width: 42,
          height: 42,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            gradient: done
                ? const LinearGradient(colors: AppTheme.primaryGradient)
                : null,
            color: done ? null : Colors.grey[200],
            borderRadius: BorderRadius.circular(12),
          ),
          child: Text('$part',
              style: TextStyle(
                  color: done ? Colors.white : Colors.grey[500],
                  fontWeight: FontWeight.bold)),
        );
      }),
    );
  }
}

/// شريط تنقّل عائم منحنٍ للتبديل بين مسار الرحلة وشبكة الأجزاء.
class _FloatingToggle extends StatelessWidget {
  final bool journeyMode;
  final ValueChanged<bool> onChanged;
  const _FloatingToggle({required this.journeyMode, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(30),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 14, sigmaY: 14),
        child: Container(
          padding: const EdgeInsets.all(5),
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.85),
            borderRadius: BorderRadius.circular(30),
            border: Border.all(color: Colors.white.withValues(alpha: 0.6)),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.15),
                blurRadius: 16,
                offset: const Offset(0, 6),
              ),
            ],
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              _seg('الرحلة', Icons.timeline_outlined, journeyMode,
                  () => onChanged(true)),
              _seg('الأجزاء', Icons.grid_view_outlined, !journeyMode,
                  () => onChanged(false)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _seg(String label, IconData icon, bool active, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 250),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
        decoration: BoxDecoration(
          gradient: active
              ? const LinearGradient(colors: AppTheme.primaryGradient)
              : null,
          borderRadius: BorderRadius.circular(24),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon,
                size: 18,
                color: active ? Colors.white : AppTheme.primaryColor),
            const SizedBox(width: 6),
            Text(label,
                style: TextStyle(
                    color: active ? Colors.white : AppTheme.primaryColor,
                    fontWeight: FontWeight.bold,
                    fontSize: 13)),
          ],
        ),
      ),
    );
  }
}


/// **تقدّمُه في كلّ خطّةٍ على حدة.**
///
/// وكان التقريرُ لا يعرف الخططَ أصلاً: بُني كلُّه على التسميعات، فيقيس
/// **الطالبَ** لا **الخطة**. ومن كان في ثلاث حلقاتٍ لم يعرف من رقمٍ
/// واحدٍ يجمع عملَه فيها جميعاً أيَّ حلقةٍ يُقصّر فيها.
///
/// ولكلّ خطّةٍ **اسمُ حلقتها**: خطّتان عنوانُهما «خطة الحلقة» لا
/// يُميَّزان بغيره.
class _PlansCard extends StatelessWidget {
  final List<Map<String, dynamic>> plans;
  const _PlansCard({required this.plans});

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      margin: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _SectionTitle(
              icon: Icons.assignment_outlined, title: 'تقدّمه في خططه'),
          const SizedBox(height: 4),
          Text(
            'لكل خطةٍ جدولُها ونسبتُها — والحضور يمضي بجدول حلقته وحدها.',
            style: TextStyle(fontSize: 11, color: Colors.grey[600]),
          ),
          const SizedBox(height: 12),
          for (final p in plans) _row(p),
        ],
      ),
    );
  }

  Widget _row(Map<String, dynamic> p) {
    final percent = (p['percent'] as num?)?.toDouble() ?? 0;
    final done = (p['done'] as num?)?.toInt() ?? 0;
    final total = (p['total'] as num?)?.toInt() ?? 0;
    final required = (p['requiredPerMeeting'] as num?)?.toDouble() ?? 0;
    final perMeeting = (p['perMeeting'] as num?)?.toDouble();
    // متأخّرٌ إن لزمته سرعةٌ أعلى ممّا وُضع له — وهو حكمُ شاشة الجدول
    final behind = perMeeting != null && perMeeting > 0 && required > perMeeting;
    final group = '${p['groupName'] ?? ''}';
    final track = p['track'] == 'review' ? 'مراجعة' : 'حفظ';

    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                p['track'] == 'review'
                    ? Icons.replay_outlined
                    : Icons.menu_book_outlined,
                size: 16,
                color: AppTheme.primaryColor,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '${p['planTitle'] ?? ''} — $track',
                  style: const TextStyle(
                      fontWeight: FontWeight.w600, fontSize: 13),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Text('${percent.toStringAsFixed(0)}%',
                  style: const TextStyle(
                      fontWeight: FontWeight.bold, fontSize: 13)),
            ],
          ),
          if (group.isNotEmpty || p['isPrimary'] == true)
            Padding(
              padding: const EdgeInsets.only(top: 2, right: 22),
              child: Row(
                children: [
                  if (group.isNotEmpty)
                    Flexible(
                      child: Text('حلقة: $group',
                          style: TextStyle(
                              fontSize: 11, color: Colors.grey[600]),
                          overflow: TextOverflow.ellipsis),
                    ),
                  if (p['isPrimary'] == true) ...[
                    if (group.isNotEmpty) const SizedBox(width: 8),
                    Icon(Icons.emoji_events_outlined,
                        size: 11, color: AppTheme.secondaryColor),
                    const SizedBox(width: 3),
                    Text('بها يُقاس الترتيب',
                        style: TextStyle(
                            fontSize: 11, color: AppTheme.secondaryColor)),
                  ],
                ],
              ),
            ),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: LinearProgressIndicator(
              value: total > 0 ? done / total : 0,
              minHeight: 6,
              backgroundColor: Colors.grey.withValues(alpha: 0.25),
              color: behind ? Colors.orange[700] : AppTheme.primaryColor,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            behind
                ? '$done من $total لقاءً — يلزمه $required صفحة في اللقاء '
                    'بدل ${planAmountLabel(perMeeting!)}'
                : '$done من $total لقاءً',
            style: TextStyle(
              fontSize: 11,
              color: behind ? Colors.orange[800] : Colors.grey[600],
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  final IconData icon;
  final String title;
  const _SectionTitle({required this.icon, required this.title});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(icon, color: AppTheme.primaryColor, size: 20),
        const SizedBox(width: 8),
        Text(title,
            style:
                const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
      ],
    );
  }
}

class _MiniStat extends StatelessWidget {
  final String label;
  final num value;
  final Color color;
  const _MiniStat(
      {required this.label, required this.value, required this.color});

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text('$value',
            style: TextStyle(
                fontSize: 20, fontWeight: FontWeight.bold, color: color)),
        Text(label,
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 11)),
      ],
    );
  }
}

/// وتيرة الحفظ: كم جزءاً شهرياً، سرعة الإنجاز، وفترات الفتور.
/// «فترة فتور» = انقطاع بين إنجازين أطول من العتبة التي يرسلها الخادم.
class _PaceCard extends StatelessWidget {
  final Map pace;
  const _PaceCard({required this.pace});

  static const _monthNames = [
    'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
    'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
  ];

  String _monthLabel(Map m) {
    final n = (m['monthNumber'] ?? 0) as int;
    return (n >= 1 && n <= 12) ? _monthNames[n - 1] : '${m['month']}';
  }

  String _fmtDate(dynamic iso) {
    final d = DateTime.tryParse('${iso ?? ''}')?.toLocal();
    if (d == null) return '—';
    return '${d.year}/${d.month.toString().padLeft(2, '0')}/'
        '${d.day.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final months = List<Map<String, dynamic>>.from(
        (pace['months'] as List? ?? const []).map((e) => Map<String, dynamic>.from(e)));
    final gaps = List<Map<String, dynamic>>.from(
        (pace['gaps'] as List? ?? const []).map((e) => Map<String, dynamic>.from(e)));
    final currentSlump = (pace['currentSlumpDays'] ?? 0) as int;
    final threshold = (pace['slumpThresholdDays'] ?? 30) as int;
    final maxParts = months.fold<int>(
        0, (mx, m) => ((m['parts'] ?? 0) as int) > mx ? (m['parts'] as int) : mx);

    return GlassCard(
      margin: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _SectionTitle(
              icon: Icons.speed_outlined, title: 'وتيرة الحفظ'),
          const SizedBox(height: 12),

          // ===== مؤشرات السرعة =====
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (pace['partsPerMonth'] != null)
                _PaceChip(
                  icon: Icons.trending_up,
                  label: '${pace['partsPerMonth']} جزء/شهر',
                  color: AppTheme.primaryColor,
                ),
              if (pace['avgDaysBetweenParts'] != null)
                _PaceChip(
                  icon: Icons.timer_outlined,
                  label: 'كل ${pace['avgDaysBetweenParts']} يوماً جزء',
                  color: Colors.blueGrey,
                ),
              if (pace['bestMonth'] != null)
                _PaceChip(
                  icon: Icons.emoji_events_outlined,
                  label: 'أفضل شهر: ${pace['bestMonth']['parts']} أجزاء',
                  color: Colors.amber[800]!,
                ),
              _PaceChip(
                icon: Icons.calendar_month_outlined,
                label: '${pace['productiveMonths'] ?? 0} شهراً منتجاً',
                color: Colors.teal,
              ),
            ],
          ),
          const SizedBox(height: 16),

          // ===== أعمدة الأجزاء شهرياً (آخر 12 شهراً) =====
          if (months.isNotEmpty) ...[
            SizedBox(
              height: 90,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: months.map((m) {
                  final parts = (m['parts'] ?? 0) as int;
                  final h = maxParts == 0 ? 0.0 : (parts / maxParts) * 60.0;
                  return Expanded(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        if (parts > 0)
                          Text('$parts',
                              style: const TextStyle(
                                  fontSize: 9, fontWeight: FontWeight.bold)),
                        Container(
                          margin: const EdgeInsets.symmetric(horizontal: 1.5),
                          height: h < 3 ? 3 : h,
                          decoration: BoxDecoration(
                            color: parts == 0
                                ? Colors.grey[300]
                                : AppTheme.primaryColor,
                            borderRadius: BorderRadius.circular(3),
                          ),
                        ),
                        const SizedBox(height: 3),
                        Text(_monthLabel(m).substring(0, 3),
                            style: TextStyle(
                                fontSize: 8, color: Colors.grey[600])),
                      ],
                    ),
                  );
                }).toList(),
              ),
            ),
            const SizedBox(height: 6),
            Text('الأجزاء المُنجَزة شهرياً — آخر 12 شهراً',
                style: TextStyle(fontSize: 11, color: Colors.grey[600])),
          ],

          // ===== فترات الفتور =====
          const SizedBox(height: 14),
          if (currentSlump > 0)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.orange.withValues(alpha: 0.10),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                children: [
                  const Icon(Icons.warning_amber_rounded,
                      color: Colors.orange, size: 20),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'فتور حالي: مضى $currentSlump يوماً بلا جزء جديد',
                      style: const TextStyle(
                          fontSize: 13, fontWeight: FontWeight.bold),
                    ),
                  ),
                ],
              ),
            )
          else if (pace['daysSinceLastPass'] != null)
            Row(
              children: [
                const Icon(Icons.check_circle_outline,
                    color: Colors.green, size: 18),
                const SizedBox(width: 6),
                Text('آخر إنجاز قبل ${pace['daysSinceLastPass']} يوماً',
                    style: const TextStyle(fontSize: 12)),
              ],
            ),

          if (gaps.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text('فترات فتور سابقة (${gaps.length}) — انقطاع $threshold يوماً فأكثر',
                style: const TextStyle(
                    fontSize: 12, fontWeight: FontWeight.bold)),
            const SizedBox(height: 6),
            ...gaps.take(5).map((g) => Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Row(
                    children: [
                      Container(
                        width: 6,
                        height: 6,
                        decoration: const BoxDecoration(
                            color: Colors.orange, shape: BoxShape.circle),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${g['days']} يوماً — من ${_fmtDate(g['from'])} '
                          'إلى ${_fmtDate(g['to'])}',
                          style: const TextStyle(fontSize: 12),
                        ),
                      ),
                    ],
                  ),
                )),
          ] else if (currentSlump == 0 && (pace['longestGapDays'] ?? 0) == 0)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('لا فترات فتور — وتيرة منتظمة 👏',
                  style: TextStyle(fontSize: 12, color: Colors.green[700])),
            ),
        ],
      ),
    );
  }
}

class _PaceChip extends StatelessWidget {
  final IconData icon;
  final String label;
  final Color color;
  const _PaceChip(
      {required this.icon, required this.label, required this.color});

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 14, color: color),
            const SizedBox(width: 5),
            Text(label,
                style: TextStyle(
                    fontSize: 11.5,
                    color: color,
                    fontWeight: FontWeight.bold)),
          ],
        ),
      );
}

/// الرصيد السابق: ما حفظه وما سرده قبل التطبيق.
/// يعرضه للجميع، ويفتح محرّره لمن يملكه — والشيخ منهم
class _PriorRecordCard extends StatelessWidget {
  final String studentId;
  final String studentName;
  final List<int> priorParts;
  final String priorNote;
  final List<int> priorSardParts;
  final String priorSardNote;
  final int passedCount;
  final bool canEdit;
  final VoidCallback onSaved;

  const _PriorRecordCard({
    required this.studentId,
    required this.studentName,
    required this.priorParts,
    required this.priorNote,
    required this.priorSardParts,
    required this.priorSardNote,
    required this.passedCount,
    required this.canEdit,
    required this.onSaved,
  });

  @override
  Widget build(BuildContext context) {
    final empty = priorParts.isEmpty && priorSardParts.isEmpty;
    return GlassCard(
      margin: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.history_edu_outlined,
                  color: AppTheme.secondaryColor),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      empty
                          ? 'لا رصيد مسجَّل قبل الانضمام'
                          : '${priorParts.length} جزءاً محفوظاً قبل الانضمام',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                    Text(
                      '$passedCount جزءاً مسمَّعاً داخل التطبيق',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey[600]),
                    ),
                    if (priorSardParts.isNotEmpty)
                      Text(
                        'ومنها ${priorSardParts.length} جزءاً سردها قبل الانضمام',
                        style: TextStyle(
                            fontSize: 12, color: Colors.grey[600]),
                      ),
                    if (priorNote.isNotEmpty)
                      Text(priorNote,
                          style: TextStyle(
                              fontSize: 11,
                              fontStyle: FontStyle.italic,
                              color: Colors.grey[600])),
                    if (priorSardNote.isNotEmpty)
                      Text(priorSardNote,
                          style: TextStyle(
                              fontSize: 11,
                              fontStyle: FontStyle.italic,
                              color: Colors.grey[600])),
                  ],
                ),
              ),
            ],
          ),
          if (canEdit) ...[
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerLeft,
              child: PriorRecordButton(
                studentName: studentName,
                memorized: priorParts,
                note: priorNote,
                sarded: priorSardParts,
                sardNote: priorSardNote,
                onSave: (record) => context
                    .read<MemberProvider>()
                    .setPriorMemorization(
                      studentId,
                      record.memorized,
                      note: record.note,
                      sardParts: record.sarded,
                      sardNote: record.sardNote,
                      refresh: false,
                    ),
                onSaved: onSaved,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// سطر مسار: أيقونة وعنوان صغير ونصّ عريض — للحفظ وللسرد
class _TrackRow extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String label;
  final String text;
  final String? hint;

  const _TrackRow({
    required this.icon,
    required this.color,
    required this.label,
    required this.text,
    this.hint,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Icon(icon, color: color),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label,
                    style:
                        TextStyle(fontSize: 11, color: Colors.grey[700])),
                Text(text,
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 14)),
                if (hint != null)
                  Text(hint!,
                      style: TextStyle(
                          fontSize: 11, color: Colors.grey[600])),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// مسار السرد التدريجي.
/// القاعدة: يسمّع حتى يُتمّ جزءاً فيسرده، وكل خمسة أجزاء يسردها في جلسة
/// واحدة، وكل عشرة يسرد ما قبلها تراكمياً من الجزء الأول.
class _SardCard extends StatelessWidget {
  final Map sard;
  const _SardCard({required this.sard});

  @override
  Widget build(BuildContext context) {
    final milestones = List<Map<String, dynamic>>.from(
        (sard['milestones'] as List? ?? const [])
            .map((e) => Map<String, dynamic>.from(e)));
    final blocked = sard['isBlocked'] == true;
    final blockedBy = sard['blockedBy'] as Map?;
    final upTo = sard['memorizedUpTo'] ?? 0;
    final nextMilestone = sard['nextMilestone'];
    final toNext = sard['partsToNextMilestone'];

    return GlassCard(
      margin: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _SectionTitle(
              icon: Icons.route_outlined, title: 'مسار السرد'),
          const SizedBox(height: 12),

          // ===== المساران: الحفظ والسرد =====
          // كلٌّ يمضي في طريقه: السرد المستحق لا يُخفي جزء الحفظ التالي
          _TrackRow(
            icon: Icons.play_circle_outline,
            color: AppTheme.primaryColor,
            label: 'مسار الحفظ — التالي',
            text: '${sard['nextMemorizationAction'] ?? sard['nextAction'] ?? ''}',
          ),
          const SizedBox(height: 8),
          _TrackRow(
            icon: blocked ? Icons.pending_actions : Icons.check_circle_outline,
            color: blocked ? Colors.orange : Colors.green,
            label: blocked ? 'مسار السرد — مستحق الآن' : 'مسار السرد',
            text: '${sard['nextSardAction'] ?? (blocked ? (blockedBy?['label'] ?? '') : 'لا سردَ مستحقّاً الآن')}',
            hint: blocked && blockedBy != null
                ? 'يُنجزه متى تيسّر — والحفظ يمضي في طريقه'
                : null,
          ),
          const SizedBox(height: 12),

          // ===== شريط التقدّم نحو المحطة القادمة =====
          Row(
            children: [
              Expanded(
                child: Text(
                    'أتمّ $upTo جزءاً متتالياً'
                    '${sard['direction'] == 'desc' ? ' (من الثلاثين نزولاً)' : ''}',
                    style: const TextStyle(
                        fontSize: 13, fontWeight: FontWeight.bold)),
              ),
              if (nextMilestone != null && toNext != null && toNext > 0)
                Text('باقٍ $toNext للمحطة $nextMilestone',
                    style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            ],
          ),
          const SizedBox(height: 6),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(
              value: (upTo is num ? upTo : 0) / 30,
              minHeight: 8,
              backgroundColor: Colors.grey[300],
              valueColor: const AlwaysStoppedAnimation<Color>(
                  AppTheme.primaryColor),
            ),
          ),

          // ===== المحطات =====
          if (milestones.isNotEmpty) ...[
            const SizedBox(height: 14),
            Text('محطات السرد (${sard['completedCount'] ?? 0}/${milestones.length})',
                style: const TextStyle(
                    fontSize: 12, fontWeight: FontWeight.bold)),
            const SizedBox(height: 8),
            ...milestones.map((m) {
              final done = m['completed'] == true;
              final isCumulative = m['type'] == 'cumulative_review';
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  children: [
                    Icon(
                      done
                          ? Icons.check_circle
                          : Icons.radio_button_unchecked,
                      size: 18,
                      color: done ? Colors.green : Colors.grey,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '${m['label']}',
                        style: TextStyle(
                          fontSize: 12.5,
                          color: done ? Colors.grey[700] : Colors.black87,
                          fontWeight:
                              done ? FontWeight.normal : FontWeight.w600,
                          decoration:
                              done ? TextDecoration.lineThrough : null,
                        ),
                      ),
                    ),
                    if (isCumulative)
                      Container(
                        padding: const EdgeInsets.symmetric(
                            horizontal: 6, vertical: 2),
                        decoration: BoxDecoration(
                          color: AppTheme.secondaryColor
                              .withValues(alpha: 0.15),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: const Text('تراكمي',
                            style: TextStyle(
                                fontSize: 9,
                                color: AppTheme.secondaryColor,
                                fontWeight: FontWeight.bold)),
                      ),
                  ],
                ),
              );
            }),
          ] else
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(
                'أول محطة سرد عند إتمام 5 أجزاء متتالية',
                style: TextStyle(fontSize: 12, color: Colors.grey[600]),
              ),
            ),
        ],
      ),
    );
  }
}
