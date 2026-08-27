import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/plan_schedule.dart';
import '../../providers/member_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// إدارة الخطط الدراسية العامة للدار (المدير/المشرف):
/// إنشاء خطط أسبوعية/شهرية/فصلية وتعميمها حسب نوع فصل الطالب.
class StudyPlansScreen extends StatefulWidget {
  /// عند تمريره تُعرض خطط هذه الحلقة بدل خطط الدار العامة
  final String? groupId;
  final String? groupName;

  const StudyPlansScreen({super.key, this.groupId, this.groupName});

  @override
  State<StudyPlansScreen> createState() => _StudyPlansScreenState();
}

class _StudyPlansScreenState extends State<StudyPlansScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final provider = context.read<StudyPlanProvider>();
      provider.setGroup(widget.groupId);
      provider.fetchPlans();
    });
  }

  Future<void> _createPlan() async {
    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _PlanForm(groupId: widget.groupId),
    );
    if (created == true && mounted) {
      showAppSnackBar(context, 'تم إنشاء الخطة');
    }
  }

  /// إسناد جدول الخطة: لحلقةٍ كاملة إن كانت خطّة حلقة، وإلا لمن يُختار
  /// من الطلاب. وبه وحده يصير للخطة أثرٌ في شاشة التسميع.
  Future<void> _assign(Map<String, dynamic> plan) async {
    final provider = context.read<StudyPlanProvider>();

    if (widget.groupId != null) {
      final confirmed = await showConfirmDialog(
        context,
        title: 'إسناد الجدول',
        message: 'سيُولَّد جدول لقاءاتٍ لكل طالب في '
            '«${widget.groupName ?? 'الحلقة'}». ومن له جدولٌ من هذه الخطة '
            'يُترك كما هو.',
        confirmText: 'إسناد',
      );
      if (!confirmed || !mounted) return;
      final ok = await provider.assignPlan('${plan['_id']}',
          groupId: widget.groupId);
      if (!mounted) return;
      showAppSnackBar(context,
          ok ? 'أُسند الجدول' : provider.error ?? 'تعذّر الإسناد',
          isError: !ok);
      return;
    }

    // خطّة الدار: تُسنَد لمن يُختار — إسنادُها للجميع دفعةً واحدة يُنشئ
    // جداول لمن لا تنطبق عليه الخطة أصلاً
    final members = context.read<MemberProvider>();
    if (members.members.isEmpty) await members.fetchMembers();
    if (!mounted) return;
    final students =
        members.members.where((m) => m.role == 'student').toList();
    if (students.isEmpty) {
      showAppSnackBar(context, 'لا طلاب في الدار بعد', isError: true);
      return;
    }

    final picked = <String>{};
    final go = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (c, setSheet) => SafeArea(
          child: SizedBox(
            height: MediaQuery.of(c).size.height * 0.75,
            child: Column(
              children: [
                const Padding(
                  padding: EdgeInsets.all(12),
                  child: Text('إسناد الجدول إلى',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                ),
                const Divider(height: 1),
                Expanded(
                  child: ListView.builder(
                    itemCount: students.length,
                    itemBuilder: (_, i) {
                      final st = students[i];
                      return CheckboxListTile(
                        value: picked.contains(st.id),
                        title: Text(st.name),
                        onChanged: (on) => setSheet(() =>
                            on == true ? picked.add(st.id) : picked.remove(st.id)),
                      );
                    },
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      onPressed: picked.isEmpty
                          ? null
                          : () => Navigator.pop(c, true),
                      child: Text('إسناد (${picked.length})'),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
    if (go != true || picked.isEmpty || !mounted) return;
    final ok = await provider.assignPlan('${plan['_id']}',
        studentIds: picked.toList());
    if (!mounted) return;
    showAppSnackBar(context,
        ok ? 'أُسند الجدول لـ${picked.length}' : provider.error ?? 'تعذّر الإسناد',
        isError: !ok);
  }

  Future<void> _delete(Map<String, dynamic> plan) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'حذف الخطة',
      message: 'هل تريد حذف "${plan['title']}"؟',
      confirmText: 'حذف',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    final provider = context.read<StudyPlanProvider>();
    final ok = await provider.deletePlan('${plan['_id']}');
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم الحذف' : provider.error ?? 'تعذّر الحذف',
        isError: !ok);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Text(widget.groupId == null
            ? 'الخطط الدراسية'
            : 'خطة ${widget.groupName ?? 'الحلقة'}'),
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _createPlan,
        icon: const Icon(Icons.add),
        label: const Text('خطة جديدة'),
      ),
      body: Consumer<StudyPlanProvider>(
        builder: (context, provider, _) {
          if (provider.isLoading && provider.plans.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          if (provider.plans.isEmpty) {
            return const EmptyState(
              icon: Icons.assignment_outlined,
              message: 'لا خطط بعد.\nأنشئ خطة أسبوعية أو شهرية أو فصلية '
                  'تُطبَّق على الطلاب.',
            );
          }
          return RefreshIndicator(
            onRefresh: provider.fetchPlans,
            child: ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 88),
              itemCount: provider.plans.length,
              itemBuilder: (context, i) =>
                  _PlanCard(
                    plan: provider.plans[i],
                    onDelete: _delete,
                    onAssign: _assign,
                  ),
            ),
          );
        },
      ),
    );
  }
}

/// هل في الخطة مسارٌ مُفعَّل يُولَّد منه جدول؟
bool _hasSchedule(Map<String, dynamic> plan) {
  final t = plan['tracks'];
  if (t is! Map) return false;
  for (final k in const ['memorize', 'review']) {
    if (t[k] is Map && t[k]['enabled'] == true) return true;
  }
  return false;
}

class _PlanCard extends StatelessWidget {
  final Map<String, dynamic> plan;
  final Future<void> Function(Map<String, dynamic>) onDelete;
  final Future<void> Function(Map<String, dynamic>) onAssign;
  const _PlanCard({
    required this.plan,
    required this.onDelete,
    required this.onAssign,
  });

  @override
  Widget build(BuildContext context) {
    final targets = (plan['targets'] ?? const {}) as Map;
    final surahs = List<String>.from(targets['surahs'] ?? const []);
    final active = plan['isActive'] != false;

    final chips = <String>[
      if (targets['pages'] != null) '${targets['pages']} صفحة',
      if (targets['parts'] != null) '${targets['parts']} جزء',
      if (targets['sessions'] != null) '${targets['sessions']} لقاء',
      if (surahs.isNotEmpty) 'سور: ${surahs.join('، ')}',
    ];

    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.assignment_outlined,
                    color: active ? AppTheme.primaryColor : Colors.grey),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('${plan['title']}',
                      style: const TextStyle(
                          fontWeight: FontWeight.bold, fontSize: 15)),
                ),
                // الإسناد هو ما يُنشئ جدول كل طالب — وبلا زرّه تبقى
                // الخطة ورقةً لا أثر لها في شاشة التسميع
                if (_hasSchedule(plan))
                  IconButton(
                    icon: const Icon(Icons.person_add_alt,
                        color: AppTheme.primaryColor),
                    tooltip: 'إسناد الجدول للطلاب',
                    onPressed: () => onAssign(plan),
                  ),
                IconButton(
                  icon: const Icon(Icons.delete_outline, color: Colors.red),
                  tooltip: 'حذف',
                  onPressed: () => onDelete(plan),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                Chip(
                  label: Text(
                      StudyPlanProvider.periodNames['${plan['period']}'] ??
                          '${plan['period']}'),
                  backgroundColor:
                      AppTheme.primaryColor.withValues(alpha: 0.12),
                ),
                Chip(
                  label: Text(StudyPlanProvider
                          .semesterKindNames['${plan['semesterKind']}'] ??
                      'كل الطلاب'),
                  backgroundColor:
                      AppTheme.secondaryColor.withValues(alpha: 0.15),
                ),
                if (_hasSchedule(plan))
                  Chip(
                    avatar: const Icon(Icons.checklist_rtl, size: 16),
                    label: const Text('فيها جدول لقاءات'),
                    backgroundColor:
                        AppTheme.successColor.withValues(alpha: 0.14),
                  ),
                if (!active)
                  const Chip(
                      label: Text('غير مُفعّلة'),
                      backgroundColor: Color(0xFFEEEEEE)),
              ],
            ),
            if (chips.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('الأهداف: ${chips.join('  •  ')}',
                  style: const TextStyle(fontSize: 12)),
            ],
            if ('${plan['notes'] ?? ''}'.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text('${plan['notes']}',
                  style: TextStyle(fontSize: 12, color: Colors.grey[700])),
            ],
          ],
        ),
      ),
    );
  }
}

/// نموذج إنشاء خطة عامة
class _PlanForm extends StatefulWidget {
  /// عند تمريره تُنشأ الخطة لهذه الحلقة بدل الدار كلها
  final String? groupId;
  const _PlanForm({this.groupId});

  @override
  State<_PlanForm> createState() => _PlanFormState();
}

class _PlanFormState extends State<_PlanForm> {
  final _titleC = TextEditingController();
  final _pagesC = TextEditingController();
  final _partsC = TextEditingController();
  final _sessionsC = TextEditingController();
  final _surahsC = TextEditingController();
  final _notesC = TextEditingController();
  String _period = 'weekly';
  String _kind = 'any';
  bool _saving = false;

  // مسارا الجدول — منهما يُولَّد جدول لقاءات كل طالب
  PlanTrack _memorize = const PlanTrack();
  PlanTrack _review = const PlanTrack(unit: 'part');

  @override
  void dispose() {
    for (final c in [
      _titleC, _pagesC, _partsC, _sessionsC, _surahsC, _notesC
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (_titleC.text.trim().isEmpty) {
      showAppSnackBar(context, 'أدخل عنوان الخطة', isError: true);
      return;
    }
    setState(() => _saving = true);
    final provider = context.read<StudyPlanProvider>();
    final ok = await provider.createPlan(
      title: _titleC.text.trim(),
      period: _period,
      scope: widget.groupId == null ? 'institute' : 'group',
      semesterKind: _kind,
      pages: int.tryParse(_pagesC.text.trim()),
      parts: int.tryParse(_partsC.text.trim()),
      sessions: int.tryParse(_sessionsC.text.trim()),
      surahs: _surahsC.text
          .split(RegExp(r'[،,]'))
          .map((s) => s.trim())
          .where((s) => s.isNotEmpty)
          .toList(),
      notes: _notesC.text.trim(),
      memorize: _memorize,
      review: _review,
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
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('خطة دراسية جديدة',
                  textAlign: TextAlign.center,
                  style:
                      TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
              const SizedBox(height: 16),
              TextField(
                controller: _titleC,
                decoration: const InputDecoration(
                    labelText: 'عنوان الخطة',
                    prefixIcon: Icon(Icons.title)),
              ),
              const SizedBox(height: 12),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('الدورية:',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              const SizedBox(height: 6),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'weekly', label: Text('أسبوعية')),
                  ButtonSegment(value: 'monthly', label: Text('شهرية')),
                  ButtonSegment(value: 'term', label: Text('فصلية')),
                ],
                selected: {_period},
                onSelectionChanged: (s) =>
                    setState(() => _period = s.first),
              ),
              const SizedBox(height: 12),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('تنطبق على:',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              const SizedBox(height: 6),
              DropdownButtonFormField<String>(
                value: _kind,
                decoration: const InputDecoration(isDense: true),
                items: StudyPlanProvider.semesterKindNames.entries
                    .map((e) => DropdownMenuItem(
                        value: e.key, child: Text(e.value)))
                    .toList(),
                onChanged: (v) => setState(() => _kind = v ?? 'any'),
              ),
              const Divider(height: 28),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('الأهداف (اتركها فارغة إن لم تلزم):',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(child: _numField('صفحات', _pagesC)),
                  const SizedBox(width: 8),
                  Expanded(child: _numField('أجزاء', _partsC)),
                  const SizedBox(width: 8),
                  Expanded(child: _numField('لقاءات', _sessionsC)),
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
              const Divider(height: 28),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('جدول اللقاءات:',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              const Align(
                alignment: Alignment.centerRight,
                child: Text(
                  'يُقسّم المادّة على اللقاءات ويضع الاختبارات، فيجد الشيخ '
                  'مادّة اليوم جاهزةً ويضع العلامة فقط.',
                  style: TextStyle(fontSize: 12),
                ),
              ),
              const SizedBox(height: 8),
              _TrackEditor(
                label: 'الحفظ',
                icon: Icons.menu_book_outlined,
                value: _memorize,
                onChanged: (t) => setState(() => _memorize = t),
              ),
              const SizedBox(height: 8),
              _TrackEditor(
                label: 'المراجعة',
                icon: Icons.replay_outlined,
                value: _review,
                onChanged: (t) => setState(() => _review = t),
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
                      : const Text('حفظ الخطة', style: TextStyle(fontSize: 16)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _numField(String label, TextEditingController c) => TextField(
        controller: c,
        keyboardType: TextInputType.number,
        textAlign: TextAlign.center,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        decoration: InputDecoration(labelText: label, isDense: true),
      );
}

/// محرّر مسارٍ واحد (حفظ أو مراجعة) مع معاينة الجدول قبل الحفظ.
///
/// المعاينة مقصودة: التقسيم يفاجئ من لم يره — «صفحة في اللقاء» تعني
/// خمسةً وعشرين لقاءً للجزء الأول لا واحداً وعشرين، لأن الاختبارات
/// الأربعة لقاءاتٌ أيضاً. فيراها الشيخ قبل أن يُلزم بها طلابه.
class _TrackEditor extends StatefulWidget {
  final String label;
  final IconData icon;
  final PlanTrack value;
  final ValueChanged<PlanTrack> onChanged;

  const _TrackEditor({
    required this.label,
    required this.icon,
    required this.value,
    required this.onChanged,
  });

  @override
  State<_TrackEditor> createState() => _TrackEditorState();
}

class _TrackEditorState extends State<_TrackEditor> {
  final _fromC = TextEditingController();
  final _toC = TextEditingController();
  final _meetingsC = TextEditingController();
  List<PlanItem>? _preview;
  bool _previewing = false;

  @override
  void initState() {
    super.initState();
    _fromC.text = widget.value.from?.toString() ?? '';
    _toC.text = widget.value.to?.toString() ?? '';
    _meetingsC.text = widget.value.meetings?.toString() ?? '';
  }

  @override
  void dispose() {
    for (final c in [_fromC, _toC, _meetingsC]) {
      c.dispose();
    }
    super.dispose();
  }

  /// نجمع ما في الحقول مع ما في الحالة — الحقول نصٌّ حرّ لا يمرّ بـsetState.
  ///
  /// وبناءٌ صريح لا copyWith: تلك تقرأ `from ?? this.from`، فمحوُ الحقل
  /// يُبقي القيمة القديمة — يمسح الشيخ «٢١» فتبقى ٢١ في الخطة.
  PlanTrack get _current => PlanTrack(
        enabled: widget.value.enabled,
        unit: widget.value.unit,
        from: int.tryParse(_fromC.text.trim()),
        to: int.tryParse(_toC.text.trim()),
        pagesPerMeeting: widget.value.pagesPerMeeting,
        testsPerPart: widget.value.testsPerPart,
        meetings: int.tryParse(_meetingsC.text.trim()),
        startFrom: widget.value.startFrom,
      );

  void _emit(PlanTrack t) {
    setState(() => _preview = null);
    widget.onChanged(t);
  }

  Future<void> _showPreview() async {
    final t = _current;
    if (t.from == null || t.to == null) {
      showAppSnackBar(context, 'حدّد المادّة من وإلى', isError: true);
      return;
    }
    setState(() => _previewing = true);
    final provider = context.read<StudyPlanProvider>();
    final items = await provider.previewSchedule(t);
    if (!mounted) return;
    setState(() {
      _previewing = false;
      _preview = items;
    });
    if (items == null) {
      showAppSnackBar(context, provider.error ?? 'تعذّر التوليد', isError: true);
    }
  }

  Widget _num(String label, TextEditingController c) => TextField(
        controller: c,
        keyboardType: TextInputType.number,
        textAlign: TextAlign.center,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        decoration: InputDecoration(labelText: label, isDense: true),
        onChanged: (_) => _emit(_current),
      );

  @override
  Widget build(BuildContext context) {
    final t = widget.value;
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              secondary: Icon(widget.icon, color: AppTheme.primaryColor),
              title: Text(widget.label,
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              value: t.enabled,
              onChanged: (v) => _emit(t.copyWith(enabled: v)),
            ),
            if (t.enabled) ...[
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'page', label: Text('بالصفحة')),
                  ButtonSegment(value: 'part', label: Text('بالجزء')),
                ],
                selected: {t.unit},
                onSelectionChanged: (s) {
                  // تبديل الوحدة يُفرغ المدى: «٢١» جزءاً غير «٢١» صفحة،
                  // وتركُه يُنشئ مدىً لا يقصده أحد
                  _fromC.clear();
                  _toC.clear();
                  // بناءٌ صريح: copyWith لا تُفرّغ حقلاً إلى null
                  _emit(PlanTrack(
                    enabled: t.enabled,
                    unit: s.first,
                    pagesPerMeeting: t.pagesPerMeeting,
                    testsPerPart: t.testsPerPart,
                    meetings: t.meetings,
                    startFrom: t.startFrom,
                  ));
                },
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(child: _num('من ${t.unitLabel}', _fromC)),
                  const SizedBox(width: 8),
                  Expanded(child: _num('إلى ${t.unitLabel}', _toC)),
                ],
              ),
              const SizedBox(height: 12),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('الجديد في كل لقاء (صفحات):',
                    style: TextStyle(fontSize: 13)),
              ),
              const SizedBox(height: 4),
              Wrap(
                spacing: 8,
                children: [1, 2, 3, 4, 5]
                    .map((n) => ChoiceChip(
                          label: Text('$n'),
                          selected: t.pagesPerMeeting == n,
                          onSelected: (_) =>
                              _emit(t.copyWith(pagesPerMeeting: n)),
                        ))
                    .toList(),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text('اختبارات كل جزء',
                            style: TextStyle(fontSize: 13)),
                        Wrap(
                          spacing: 6,
                          children: [0, 2, 4]
                              .map((n) => ChoiceChip(
                                    label: Text(n == 0 ? 'بلا' : '$n'),
                                    selected: t.testsPerPart == n,
                                    onSelected: (_) =>
                                        _emit(t.copyWith(testsPerPart: n)),
                                  ))
                              .toList(),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(child: _num('لقاءات الفصل', _meetingsC)),
                ],
              ),
              const SizedBox(height: 10),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('يبدأ جدول كل طالب:',
                    style: TextStyle(fontSize: 13)),
              ),
              const SizedBox(height: 4),
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'plan', label: Text('من نقطة الخطة')),
                  ButtonSegment(value: 'student', label: Text('من موضعه')),
                ],
                selected: {t.startFrom},
                onSelectionChanged: (s) =>
                    _emit(t.copyWith(startFrom: s.first)),
              ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _previewing ? null : _showPreview,
                icon: _previewing
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.visibility_outlined, size: 18),
                label: const Text('معاينة الجدول'),
              ),
              if (_preview != null) _previewBox(_preview!),
            ],
          ],
        ),
      ),
    );
  }

  Widget _previewBox(List<PlanItem> items) {
    final tests = items.where((i) => i.isTest).length;
    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppTheme.primaryColor.withValues(alpha: 0.07),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('${items.length} لقاءً، منها $tests اختباراً',
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
          const SizedBox(height: 6),
          // أوّل ثمانيةٍ تكفي لفهم النمط: التراكم ثم الاختبار
          ...items.take(8).map((i) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 1),
                child: Text(
                  '${i.index}. ${i.isTest ? 'اختبار ${i.testNumber}' : 'حفظ'}'
                  ' — ${i.rangeLabel} (${i.pages} ص)',
                  style: TextStyle(
                      fontSize: 12,
                      fontWeight:
                          i.isTest ? FontWeight.bold : FontWeight.normal),
                ),
              )),
          if (items.length > 8)
            Text('… و${items.length - 8} لقاءً بعدها',
                style: TextStyle(fontSize: 12, color: Colors.grey[600])),
        ],
      ),
    );
  }
}
