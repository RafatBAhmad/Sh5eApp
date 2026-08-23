import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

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
                  _PlanCard(plan: provider.plans[i], onDelete: _delete),
            ),
          );
        },
      ),
    );
  }
}

class _PlanCard extends StatelessWidget {
  final Map<String, dynamic> plan;
  final Future<void> Function(Map<String, dynamic>) onDelete;
  const _PlanCard({required this.plan, required this.onDelete});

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
