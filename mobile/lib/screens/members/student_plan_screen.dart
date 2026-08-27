import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// الخطة الدراسية لطالب: تعرض خطته الفعّالة (فردية إن وُجدت، وإلا خطط الدار
/// العامة حسب نوع فصله) وتتيح للإدارة/الشيخ تخصيص خطة فردية له.
class StudentPlanScreen extends StatefulWidget {
  final String studentId;
  final String? studentName;

  const StudentPlanScreen({
    super.key,
    required this.studentId,
    this.studentName,
  });

  @override
  State<StudentPlanScreen> createState() => _StudentPlanScreenState();
}

class _StudentPlanScreenState extends State<StudentPlanScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final data = await context
        .read<StudyPlanProvider>()
        .fetchStudentPlan(widget.studentId);
    if (!mounted) return;
    setState(() {
      _data = data;
      _loading = false;
    });
  }

  Future<void> _addIndividualPlan() async {
    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _IndividualPlanForm(studentId: widget.studentId),
    );
    if (created == true) {
      await _load();
      if (mounted) showAppSnackBar(context, 'تم إنشاء الخطة الفردية');
    }
  }

  Future<void> _assignSemester() async {
    final monthsC = TextEditingController();
    final sessionsC = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تعيين الفصل الدراسي'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'اتركه فارغاً للعودة إلى قاعدة الدار الافتراضية.',
              style: TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: monthsC,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(labelText: 'عدد الأشهر'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: sessionsC,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(labelText: 'عدد اللقاءات'),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('حفظ')),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final provider = context.read<StudyPlanProvider>();
    final success = await provider.assignSemester(
      widget.studentId,
      months: int.tryParse(monthsC.text.trim()),
      sessions: int.tryParse(sessionsC.text.trim()),
    );
    if (!mounted) return;
    showAppSnackBar(
      context,
      success ? 'تم تعيين الفصل' : provider.error ?? 'تعذّر التعيين',
      isError: !success,
    );
  }

  @override
  Widget build(BuildContext context) {
    final user = context.read<AuthProvider>().user;
    final canEdit = user?.canManage == true || user?.isTeacher == true;

    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Text('خطة ${widget.studentName ?? 'الطالب'}'),
        actions: [
          // جدول اللقاءات: مادّة كل لقاء واختباراته وعلاماته — يراه
          // الطالب أيضاً، فهو صاحبه
          IconButton(
            icon: const Icon(Icons.checklist_rtl),
            tooltip: 'جدول اللقاءات',
            onPressed: () => context.push(
                '/plan-schedule/${widget.studentId}'
                '?name=${Uri.encodeComponent(widget.studentName ?? '')}'),
          ),
          if (canEdit)
            IconButton(
              icon: const Icon(Icons.event_note_outlined),
              tooltip: 'تعيين الفصل الدراسي',
              onPressed: _assignSemester,
            ),
        ],
      ),
      floatingActionButton: canEdit
          ? FloatingActionButton.extended(
              onPressed: _addIndividualPlan,
              icon: const Icon(Icons.add),
              label: const Text('خطة فردية'),
            )
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _data == null
              ? ErrorRetry(
                  message: 'تعذّر تحميل خطة الطالب', onRetry: _load)
              : RefreshIndicator(
                  onRefresh: _load,
                  child: _body(),
                ),
    );
  }

  Widget _body() {
    final d = _data!;
    final individual =
        List<Map<String, dynamic>>.from(d['individualPlans'] ?? const []);
    final general =
        List<Map<String, dynamic>>.from(d['generalPlans'] ?? const []);
    final effective = '${d['effective']}';

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
      children: [
        // ملخص حالة الطالب
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.person_outline,
                        color: AppTheme.primaryColor),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text('${d['student']?['name'] ?? ''}',
                          style: const TextStyle(
                              fontWeight: FontWeight.bold, fontSize: 16)),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    Chip(
                      avatar: const Icon(Icons.menu_book_outlined, size: 16),
                      label: Text('${d['juzMemorized'] ?? 0} جزءاً محفوظاً'),
                    ),
                    Chip(
                      avatar: const Icon(Icons.rule, size: 16),
                      label: Text(
                        '${d['semesterKind'] == 'atOrAbove' ? 'فصل مكثّف' : 'فصل ممتد'}'
                        ' (الحدّ ${d['threshold'] ?? 15})',
                      ),
                      backgroundColor:
                          AppTheme.secondaryColor.withValues(alpha: 0.15),
                    ),
                    Chip(
                      avatar: Icon(
                        effective == 'individual'
                            ? Icons.star
                            : Icons.public,
                        size: 16,
                      ),
                      label: Text(effective == 'individual'
                          ? 'يتبع خطة فردية'
                          : 'يتبع خطة الدار العامة'),
                      backgroundColor:
                          AppTheme.primaryColor.withValues(alpha: 0.12),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),

        // الخطط الفردية
        if (individual.isNotEmpty) ...[
          const _SectionHeader(
              icon: Icons.star_outline, title: 'الخطة الفردية'),
          ...individual.map((p) => _PlanTile(plan: p, highlight: true)),
        ],

        // خطط الدار العامة المنطبقة
        const _SectionHeader(
            icon: Icons.public, title: 'خطط الدار المنطبقة'),
        if (general.isEmpty)
          const Padding(
            padding: EdgeInsets.all(16),
            child: Text('لا خطط عامة منطبقة على هذا الطالب.',
                style: TextStyle(color: Colors.grey)),
          )
        else
          ...general.map((p) => _PlanTile(plan: p, highlight: false)),
      ],
    );
  }
}

class _SectionHeader extends StatelessWidget {
  final IconData icon;
  final String title;
  const _SectionHeader({required this.icon, required this.title});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 16, 4, 8),
      child: Row(
        children: [
          Icon(icon, size: 20, color: AppTheme.primaryColor),
          const SizedBox(width: 8),
          Text(title,
              style:
                  const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
        ],
      ),
    );
  }
}

class _PlanTile extends StatelessWidget {
  final Map<String, dynamic> plan;
  final bool highlight;
  const _PlanTile({required this.plan, required this.highlight});

  @override
  Widget build(BuildContext context) {
    final t = (plan['targets'] ?? const {}) as Map;
    final surahs = List<String>.from(t['surahs'] ?? const []);
    final bits = <String>[
      if (t['pages'] != null) '${t['pages']} صفحة',
      if (t['parts'] != null) '${t['parts']} جزء',
      if (t['sessions'] != null) '${t['sessions']} لقاء',
      if (surahs.isNotEmpty) 'سور: ${surahs.join('، ')}',
    ];

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      color: highlight
          ? AppTheme.primaryColor.withValues(alpha: 0.06)
          : null,
      child: ListTile(
        leading: Icon(
          highlight ? Icons.star : Icons.assignment_outlined,
          color: highlight ? AppTheme.secondaryColor : AppTheme.primaryColor,
        ),
        title: Text('${plan['title']}',
            style: const TextStyle(fontWeight: FontWeight.w600)),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              StudyPlanProvider.periodNames['${plan['period']}'] ??
                  '${plan['period']}',
              style: const TextStyle(fontSize: 12),
            ),
            if (bits.isNotEmpty)
              Text(bits.join('  •  '), style: const TextStyle(fontSize: 12)),
            if ('${plan['notes'] ?? ''}'.isNotEmpty)
              Text('${plan['notes']}',
                  style: TextStyle(fontSize: 11, color: Colors.grey[700])),
          ],
        ),
      ),
    );
  }
}

/// نموذج خطة فردية لطالب واحد
class _IndividualPlanForm extends StatefulWidget {
  final String studentId;
  const _IndividualPlanForm({required this.studentId});

  @override
  State<_IndividualPlanForm> createState() => _IndividualPlanFormState();
}

class _IndividualPlanFormState extends State<_IndividualPlanForm> {
  final _titleC = TextEditingController();
  final _pagesC = TextEditingController();
  final _partsC = TextEditingController();
  final _surahsC = TextEditingController();
  final _notesC = TextEditingController();
  String _period = 'weekly';
  DateTime? _start;
  DateTime? _end;
  bool _saving = false;

  @override
  void dispose() {
    for (final c in [_titleC, _pagesC, _partsC, _surahsC, _notesC]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pick(bool isStart) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: isStart ? (_start ?? now) : (_end ?? _start ?? now),
      firstDate: DateTime(now.year - 1),
      lastDate: DateTime(now.year + 3),
    );
    if (picked == null) return;
    setState(() {
      if (isStart) {
        _start = picked;
        if (_end != null && !_end!.isAfter(picked)) _end = null;
      } else {
        _end = picked;
      }
    });
  }

  String _fmt(DateTime? d) => d == null
      ? 'غير محدّد'
      : '${d.year}/${d.month.toString().padLeft(2, '0')}/${d.day.toString().padLeft(2, '0')}';

  Future<void> _save() async {
    if (_titleC.text.trim().isEmpty) {
      showAppSnackBar(context, 'أدخل عنوان الخطة', isError: true);
      return;
    }
    if (_start != null && _end != null && !_end!.isAfter(_start!)) {
      showAppSnackBar(context, 'تاريخ النهاية يجب أن يكون بعد البداية',
          isError: true);
      return;
    }
    setState(() => _saving = true);
    final provider = context.read<StudyPlanProvider>();
    final ok = await provider.createPlan(
      title: _titleC.text.trim(),
      period: _period,
      scope: 'student',
      studentId: widget.studentId,
      pages: int.tryParse(_pagesC.text.trim()),
      parts: int.tryParse(_partsC.text.trim()),
      surahs: _surahsC.text
          .split(RegExp(r'[،,]'))
          .map((s) => s.trim())
          .where((s) => s.isNotEmpty)
          .toList(),
      notes: _notesC.text.trim(),
      startDate: _start,
      endDate: _end,
    );
    if (!mounted) return;
    setState(() => _saving = false);
    if (ok) {
      Navigator.pop(context, true);
    } else {
      showAppSnackBar(context, provider.error ?? 'تعذّر الإنشاء', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('خطة فردية للطالب',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
              const SizedBox(height: 4),
              const Text('تتجاوز خطة الدار العامة لهذا الطالب',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: Colors.grey)),
              const SizedBox(height: 16),
              TextField(
                controller: _titleC,
                decoration: const InputDecoration(
                    labelText: 'عنوان الخطة', prefixIcon: Icon(Icons.title)),
              ),
              const SizedBox(height: 12),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'weekly', label: Text('أسبوعية')),
                  ButtonSegment(value: 'monthly', label: Text('شهرية')),
                  ButtonSegment(value: 'term', label: Text('فصلية')),
                ],
                selected: {_period},
                onSelectionChanged: (s) => setState(() => _period = s.first),
              ),
              const Divider(height: 28),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _pagesC,
                      keyboardType: TextInputType.number,
                      textAlign: TextAlign.center,
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                      decoration: const InputDecoration(
                          labelText: 'صفحات', isDense: true),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: _partsC,
                      keyboardType: TextInputType.number,
                      textAlign: TextAlign.center,
                      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                      decoration: const InputDecoration(
                          labelText: 'أجزاء', isDense: true),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _surahsC,
                decoration: const InputDecoration(
                  labelText: 'سور محدّدة (افصل بينها بفاصلة)',
                  prefixIcon: Icon(Icons.menu_book_outlined),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      icon: const Icon(Icons.event, size: 18),
                      label: Text('من: ${_fmt(_start)}'),
                      onPressed: () => _pick(true),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton.icon(
                      icon: const Icon(Icons.event_available, size: 18),
                      label: Text('إلى: ${_fmt(_end)}'),
                      onPressed: () => _pick(false),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _notesC,
                maxLines: 3,
                decoration: const InputDecoration(
                    labelText: 'ملاحظات', alignLabelWithHint: true),
              ),
              const SizedBox(height: 16),
              ElevatedButton(
                onPressed: _saving ? null : _save,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: _saving
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(strokeWidth: 2))
                      : const Text('حفظ الخطة الفردية',
                          style: TextStyle(fontSize: 16)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
