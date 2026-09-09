import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/plan_schedule.dart';
import '../../utils/arabic_plural.dart';
import '../../providers/auth_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// جدول لقاءات طالبٍ في الخطة — عرضاً وتعديلاً.
///
/// المولِّد يقترح والشيخ يقرّر: كل لقاءٍ يُعدَّل مداه، ويُسجَّل غيابه،
/// وتوضع علامته. وما بقي يُعاد توليده بسرعةٍ جديدة إن تخلّف الطالب.
class PlanScheduleScreen extends StatefulWidget {
  final String studentId;
  final String studentName;

  const PlanScheduleScreen({
    super.key,
    required this.studentId,
    this.studentName = '',
  });

  @override
  State<PlanScheduleScreen> createState() => _PlanScheduleScreenState();
}

class _PlanScheduleScreenState extends State<PlanScheduleScreen> {
  List<PlanProgress> _schedules = const [];
  bool _loading = true;

  bool get _canEdit {
    final u = context.read<AuthProvider>().user;
    return u != null && !u.isStudent && u.role != 'parent';
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final provider = context.read<StudyPlanProvider>();
    final list = await provider.studentSchedules(widget.studentId);
    if (!mounted) return;
    setState(() {
      _schedules = list;
      _loading = false;
    });
  }

  Future<void> _apply(Future<bool> Function() action, String failure) async {
    final ok = await action();
    if (!mounted) return;
    if (!ok) {
      final err = context.read<StudyPlanProvider>().error ?? failure;
      showAppSnackBar(context, err, isError: true);
      return;
    }
    await _load();
  }

  // ===== تعديل لقاء =====

  Future<void> _itemActions(PlanProgress s, PlanItem item) async {
    if (!_canEdit) return;
    final provider = context.read<StudyPlanProvider>();
    await showAppSheet(
      context,
      scrollable: false,
      builder: (sheetCtx) => SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text('اللقاء ${item.index} — ${item.title}',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.grade_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('وضع العلامة'),
                subtitle: Text(item.score != null
                    ? 'العلامة الآن ${item.score}'
                    : 'من صفر إلى مئة — والكسور مقبولة'),
                onTap: () {
                  Navigator.pop(sheetCtx);
                  _scoreDialog(s, item);
                },
              ),
              ListTile(
                leading: const Icon(Icons.edit_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('تعديل الكمية'),
                subtitle: Text('المدى الآن ${item.rangeLabel}'),
                onTap: () {
                  Navigator.pop(sheetCtx);
                  _rangeDialog(s, item);
                },
              ),
              ListTile(
                leading: const Icon(Icons.event_busy_outlined,
                    color: Colors.orange),
                title: const Text('تسجيل غياب'),
                subtitle: Text(
                    s.isQuantity
                        // في الجدول الكمّي عددُ اللقاءات ثابت، فالمادّة
                        // تُقسَم على ما بقي لا تتراكم على التالي وحده
                        ? 'المادّة لا تضيع — تُقسَم على اللقاءات المتبقية'
                        : 'المادّة لا تضيع — تتراكم على اللقاء التالي',
                    style: const TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(sheetCtx);
                  _apply(
                    () => provider.updateItem(s.id, item.index,
                        status: 'absent'),
                    'تعذّر تسجيل الغياب',
                  );
                },
              ),
              if (!item.isPending)
                ListTile(
                  leading: const Icon(Icons.undo, color: Colors.grey),
                  title: const Text('إرجاعه غير منفَّذ'),
                  onTap: () {
                    Navigator.pop(sheetCtx);
                    _apply(
                      () => provider.updateItem(s.id, item.index,
                          status: 'pending', clearScore: true),
                      'تعذّر الإرجاع',
                    );
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _scoreDialog(PlanProgress s, PlanItem item) async {
    final c = TextEditingController(text: item.score?.toString() ?? '');
    final value = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('علامة اللقاء ${item.index}'),
        content: TextField(
          controller: c,
          autofocus: true,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          // النقطة مسموحة: العلامة قد تكون ٩٩٫٢٥ كما في بقيّة التطبيق
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))
          ],
          decoration: const InputDecoration(
            labelText: 'من ١٠٠',
            hintText: 'مثال: 99.25',
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, c.text.trim()),
              child: const Text('حفظ')),
        ],
      ),
    );
    c.dispose();
    if (value == null || !mounted) return;
    final n = num.tryParse(value);
    if (n == null || n < 0 || n > 100) {
      showAppSnackBar(context, 'العلامة من صفر إلى مئة', isError: true);
      return;
    }
    final provider = context.read<StudyPlanProvider>();
    await _apply(
      () => provider.updateItem(s.id, item.index, score: n),
      'تعذّر حفظ العلامة',
    );
  }

  Future<void> _rangeDialog(PlanProgress s, PlanItem item) async {
    final fromC = TextEditingController(text: '${item.fromPage}');
    final toC = TextEditingController(text: '${item.toPage}');
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('كمية اللقاء ${item.index}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'ما يُسمّعه الطالب في هذا اللقاء — ارفعه أو اخفضه بحسب ما يطيق.',
              style: TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: fromC,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    decoration: const InputDecoration(labelText: 'من صفحة'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: toC,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    decoration: const InputDecoration(labelText: 'إلى صفحة'),
                  ),
                ),
              ],
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('حفظ')),
        ],
      ),
    );
    final from = int.tryParse(fromC.text.trim());
    final to = int.tryParse(toC.text.trim());
    fromC.dispose();
    toC.dispose();
    if (saved != true || !mounted) return;
    if (from == null || to == null || from < 1 || to > 604 || from > to) {
      showAppSnackBar(context, 'المدى من ١ إلى ٦٠٤ والبداية قبل النهاية',
          isError: true);
      return;
    }
    final provider = context.read<StudyPlanProvider>();
    await _apply(
      () => provider.updateItem(s.id, item.index, fromPage: from, toPage: to),
      'تعذّر حفظ الكمية',
    );
  }

  // ===== إعادة توليد ما بقي =====

  /// تعديلُ حدود الجدول الكمّي لطالبٍ بعينه: كميّتُه وعددُ لقاءاته.
  ///
  /// وهي «المرونة» التي اشترطتها الدار في الخطة الفردية: ترث الطالبةُ
  /// كميةَ حلقتها ثم يرفعها الشيخ لها أو يخفضها وحدها، ثم تُقسَم على ما
  /// بقي من لقاءاتها تلقائياً.
  Future<void> _editQuantity(PlanProgress s) async {
    final amountC =
        TextEditingController(text: s.amount?.toString() ?? '');
    final meetingsC = TextEditingController(
        text: (s.meetings ?? s.items.length).toString());
    var unit = s.amountUnit;

    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (c, setD) => AlertDialog(
          title: const Text('كمية الفصل ولقاءاته'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'اللقاءات المنعقدة تبقى كما هي، وتُقسَم البقيّةُ على ما بقي.\n\n'
                'بقي ${s.pace.pagesLeft} صفحة في ${s.pace.remaining} لقاءً.',
                style: const TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: amountC,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: const InputDecoration(
                    labelText: 'كمية الفصل', isDense: true),
              ),
              const SizedBox(height: 8),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'part', label: Text('أجزاء')),
                  ButtonSegment(value: 'page', label: Text('صفحات')),
                ],
                selected: {unit},
                onSelectionChanged: (v) => setD(() => unit = v.first),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: meetingsC,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: const InputDecoration(
                    labelText: 'عدد لقاءات الفصل', isDense: true),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(c), child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Navigator.pop(c, true),
                child: const Text('حفظ وأعِد التوزيع')),
          ],
        ),
      ),
    );

    final amount = int.tryParse(amountC.text.trim());
    final meetings = int.tryParse(meetingsC.text.trim());
    amountC.dispose();
    meetingsC.dispose();
    if (go != true || !mounted) return;

    final provider = context.read<StudyPlanProvider>();
    await _apply(
      () => provider.regenerate(s.id,
          amount: amount, amountUnit: unit, meetings: meetings),
      'تعذّرت إعادة التوزيع',
    );
  }

  Future<void> _regenerate(PlanProgress s) async {
    if (s.isQuantity) return _editQuantity(s);
    var step = s.pagesPerMeeting;
    final confirmed = await showDialog<double>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (c, setD) => AlertDialog(
          title: const Text('تغيير سرعة ما بقي'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'اللقاءات المنفَّذة وغياباتها تبقى كما هي، ويُعاد بناء ما لم '
                'يُنفَّذ من بعد آخر صفحةٍ سُمّعت.\n\n'
                'بقي ${s.pace.pagesLeft} صفحة في ${s.pace.remaining} لقاءً — '
                'أي ${s.pace.requiredPerMeeting} صفحة في اللقاء ليُتمّ الفصل '
                'في موعده.',
                style: const TextStyle(fontSize: 13),
              ),
              const SizedBox(height: 16),
              const Text('الجديد في كل لقاء:',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              // النصفُ أوّلُ الخيارات: أقلُّ ما يُطلَب من مبتدئ
              Wrap(
                spacing: 8,
                children: const [0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 5.0]
                    .map((n) => ChoiceChip(
                          label: Text(planAmountLabel(n)),
                          selected: step == n,
                          onSelected: (_) => setD(() => step = n),
                        ))
                    .toList(),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(c), child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Navigator.pop(c, step),
                child: const Text('أعِد التوليد')),
          ],
        ),
      ),
    );
    if (confirmed == null || !mounted) return;
    final provider = context.read<StudyPlanProvider>();
    await _apply(
      () => provider.regenerate(s.id, pagesPerMeeting: confirmed),
      'تعذّرت إعادة التوليد',
    );
  }

  // ===== العرض =====

  Color _statusColor(PlanItem i) {
    if (i.isDone) return AppTheme.successColor;
    if (i.isAbsent) return Colors.orange;
    return Colors.grey;
  }

  IconData _statusIcon(PlanItem i) {
    if (i.isDone) return Icons.check_circle;
    if (i.isAbsent) return Icons.event_busy;
    return Icons.radio_button_unchecked;
  }

  Widget _header(PlanProgress s) {
    final pace = s.pace;
    // متأخّرٌ إن لزمته سرعةٌ أعلى مما وُضع له
    final behind = pace.requiredPerMeeting > s.pagesPerMeeting;
    return Card(
      margin: const EdgeInsets.fromLTRB(12, 12, 12, 6),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  s.track == 'review'
                      ? Icons.replay_outlined
                      : Icons.menu_book_outlined,
                  color: AppTheme.primaryColor,
                ),
                const SizedBox(width: 8),
                Text(s.trackLabel,
                    style: const TextStyle(
                        fontWeight: FontWeight.bold, fontSize: 16)),
                const Spacer(),
                if (_canEdit)
                  TextButton.icon(
                    onPressed: () => _regenerate(s),
                    icon: Icon(
                        s.isQuantity ? Icons.pie_chart_outline : Icons.speed,
                        size: 18),
                    label: Text(s.isQuantity ? 'الكمية' : 'السرعة'),
                  ),
              ],
            ),
            if (s.planTitle.isNotEmpty)
              Text(s.planTitle,
                  style: TextStyle(fontSize: 12, color: Colors.grey[600])),
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: pace.progress,
                minHeight: 8,
                backgroundColor: Colors.grey.withValues(alpha: 0.25),
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 14,
              runSpacing: 4,
              children: [
                Text('أُنجز ${pace.done} من ${pace.total}',
                    style: const TextStyle(fontSize: 12)),
                if (pace.absent > 0)
                  Text('غياب ${pace.absent}',
                      style: const TextStyle(
                          fontSize: 12, color: Colors.orange)),
                Text('بقي ${pace.pagesLeft} صفحة',
                    style: const TextStyle(fontSize: 12)),
              ],
            ),
            if (behind) ...[
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(8),
                decoration: BoxDecoration(
                  color: Colors.orange.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.info_outline,
                        size: 16, color: Colors.orange),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'ليُتمّ الفصل في موعده يلزمه '
                        '${pace.requiredPerMeeting} صفحة في اللقاء '
                        'بدل ${planAmountLabel(s.pagesPerMeeting)}',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _tile(PlanProgress s, PlanItem item) {
    final color = _statusColor(item);
    return ListTile(
      dense: true,
      leading: Icon(_statusIcon(item), color: color, size: 22),
      title: Row(
        children: [
          Text('${item.index}. ',
              style: TextStyle(fontSize: 13, color: Colors.grey[600])),
          if (item.isTest)
            Container(
              margin: const EdgeInsets.only(left: 6),
              padding:
                  const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
              decoration: BoxDecoration(
                color: AppTheme.secondaryColor.withValues(alpha: 0.2),
                borderRadius: BorderRadius.circular(4),
              ),
              child: Text('اختبار ${item.testNumber}',
                  style: const TextStyle(
                      fontSize: 11, fontWeight: FontWeight.bold)),
            ),
          Expanded(
            child: Text(item.rangeWithSurah,
                style: TextStyle(
                    fontSize: 14,
                    fontWeight:
                        item.isTest ? FontWeight.bold : FontWeight.normal)),
          ),
          Text('${item.pages} ص',
              style: TextStyle(fontSize: 12, color: Colors.grey[600])),
        ],
      ),
      subtitle: Row(
        children: [
          if (item.newLabel != null)
            Text(item.newLabel!,
                style: TextStyle(fontSize: 11, color: Colors.grey[600])),
          if (item.edited)
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 6),
              child: Text('عُدّلت',
                  style: TextStyle(fontSize: 11, fontStyle: FontStyle.italic)),
            ),
          if (item.isAbsent)
            const Text('غائب',
                style: TextStyle(fontSize: 11, color: Colors.orange)),
        ],
      ),
      trailing: item.score != null
          ? Text('${item.score}',
              style: TextStyle(
                  fontWeight: FontWeight.bold, color: AppTheme.successColor))
          : (_canEdit ? const Icon(Icons.more_horiz, size: 18) : null),
      onTap: _canEdit ? () => _itemActions(s, item) : null,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.studentName.isEmpty
            ? 'جدول الخطة'
            : 'جدول ${widget.studentName}'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _schedules.isEmpty
              ? const EmptyState(
                  icon: Icons.event_note_outlined,
                  message: 'لا جدول مُسنَد لهذا الطالب بعد',
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    children: [
                      for (final s in _schedules) ...[
                        _header(s),
                        for (final item in s.items) _tile(s, item),
                        const SizedBox(height: 12),
                      ],
                    ],
                  ),
                ),
    );
  }
}
