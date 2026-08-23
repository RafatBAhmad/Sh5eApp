import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/recitation_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/recitation_provider.dart';
import '../../services/api_service.dart';
import '../../utils/time_format.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تفاصيل تسميع + تسجيل النتيجة (للشيخ المكلف والمشرفين)
class RecitationDetailsScreen extends StatefulWidget {
  final String recitationId;

  const RecitationDetailsScreen({super.key, required this.recitationId});

  @override
  State<RecitationDetailsScreen> createState() =>
      _RecitationDetailsScreenState();
}

class _RecitationDetailsScreenState extends State<RecitationDetailsScreen> {
  Recitation? _recitation;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final response = await ApiService().get(
        '/recitations/${widget.recitationId}',
        requiresAuth: true,
      );
      if (response['success'] == true) {
        _recitation = Recitation.fromJson(response['data']);
      }
    } catch (e) {
      _error = e.toString();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  bool get _canAct {
    final user = context.read<AuthProvider>().user;
    if (user == null || _recitation == null) return false;
    final isActive = _recitation!.status == 'scheduled' ||
        _recitation!.status == 'rescheduled';
    if (!isActive) return false;
    if (user.canManage) return true;
    // من استمع يسجّل، أياً كان دوره: التسميع صار بين أي عضوين، فاشتراط
    // دور «شيخ» كان يمنع الطالب من تسجيل ما استمع إليه من زميله
    return _recitation!.teacherId == user.id;
  }

  /// من يملك تصحيح نتيجة مسجَّلة: نفس من يملك تسجيلها (مستمع الجلسة أو الإدارة)
  bool get _canAmend {
    final user = context.read<AuthProvider>().user;
    if (user == null || _recitation == null) return false;
    final hasResult = _recitation!.status == 'completed' ||
        _recitation!.status == 'failed';
    if (!hasResult) return false;
    if (user.canManage) return true;
    return _recitation!.teacherId == user.id;
  }

  /// تعديل نتيجة سُجّلت بالخطأ (تُزامَن الشهادة مع النتيجة الجديدة)
  Future<void> _amendResult() async {
    final r = _recitation!;
    final edited = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (context) => _ResultSheet(
        initialPassed: r.result?.passed ?? true,
        initialGrade: r.result?.grade,
        initialScore: r.result?.score?.toDouble(),
        initialNotes: r.result?.notes,
        title: 'تعديل النتيجة',
        submitLabel: 'حفظ التعديل',
      ),
    );
    if (edited == null || !mounted) return;

    final provider = context.read<RecitationProvider>();
    final ok = await provider.amendRecitationResult(
      recitationId: widget.recitationId,
      passed: edited['passed'],
      grade: edited['grade'],
      score: edited['score'],
      notes: edited['notes'],
    );

    if (!mounted) return;
    if (ok) {
      showAppSnackBar(context, 'تم تعديل النتيجة');
      _load();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  /// التراجع الكامل: تُلغى النتيجة وتُحذف الشهادة ويعود الموعد «مجدولاً»
  Future<void> _clearResult() async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'إلغاء النتيجة',
      message: 'ستُحذف النتيجة والشهادة المرتبطة بها إن وُجدت، ويعود الموعد '
          'إلى «مجدول» لتسجيل النتيجة من جديد. متابعة؟',
      confirmText: 'إلغاء النتيجة',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;

    final provider = context.read<RecitationProvider>();
    final ok = await provider.clearRecitationResult(widget.recitationId);

    if (!mounted) return;
    if (ok) {
      showAppSnackBar(context, 'أُلغيت النتيجة — الموعد صار مجدولاً');
      _load();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  Future<void> _cancel() async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'إلغاء الموعد',
      message: 'هل أنت متأكد من إلغاء موعد التسميع؟',
      confirmText: 'إلغاء الموعد',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;

    final provider = context.read<RecitationProvider>();
    final success = await provider.updateRecitation(
      recitationId: widget.recitationId,
      status: 'cancelled',
    );

    if (!mounted) return;
    if (success) {
      showAppSnackBar(context, 'تم إلغاء الموعد');
      context.pop();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  Future<void> _reschedule() async {
    final date = await showDatePicker(
      context: context,
      initialDate: _recitation!.scheduledDate.isAfter(DateTime.now())
          ? _recitation!.scheduledDate
          : DateTime.now(),
      firstDate: DateTime.now(),
      lastDate: DateTime.now().add(const Duration(days: 365)),
    );
    if (date == null || !mounted) return;

    final time = await showTimePicker(
      context: context,
      initialTime: const TimeOfDay(hour: 10, minute: 0),
      builder: (ctx, child) => MediaQuery(
        data: MediaQuery.of(ctx).copyWith(alwaysUse24HourFormat: false),
        child: child!,
      ),
    );
    if (time == null || !mounted) return;

    final timeStr =
        '${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';

    final provider = context.read<RecitationProvider>();
    final success = await provider.updateRecitation(
      recitationId: widget.recitationId,
      scheduledDate: date,
      scheduledTime: timeStr,
    );

    if (!mounted) return;
    if (success) {
      showAppSnackBar(context, 'تم تعديل الموعد');
      _load();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  Future<void> _recordResult() async {
    final result = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      builder: (context) => const _ResultSheet(),
    );
    if (result == null || !mounted) return;

    final provider = context.read<RecitationProvider>();
    final success = await provider.updateRecitationResult(
      recitationId: widget.recitationId,
      passed: result['passed'],
      grade: result['grade'],
      score: result['score'],
      notes: result['notes'],
    );

    if (!mounted) return;
    if (success) {
      showAppSnackBar(
        context,
        result['passed']
            ? 'تم تسجيل النتيجة — وتم طلب الشهادة تلقائياً 🎉'
            : 'تم تسجيل النتيجة',
      );
      _load();
    } else {
      showAppSnackBar(context, provider.error ?? 'حدث خطأ', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('تفاصيل التسميع')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? ErrorRetry(message: _error!, onRetry: _load)
              : _buildDetails(),
      bottomNavigationBar: _canAmend
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _amendResult,
                        icon: const Icon(Icons.edit_note),
                        label: const Text('تعديل النتيجة'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.red),
                        onPressed: _clearResult,
                        icon: const Icon(Icons.undo),
                        label: const Text('تراجع'),
                      ),
                    ),
                  ],
                ),
              ),
            )
          : _canAct
          ? SafeArea(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Row(
                  children: [
                    Expanded(
                      flex: 2,
                      child: ElevatedButton.icon(
                        onPressed: _recordResult,
                        icon: const Icon(Icons.grading),
                        label: const Text('تسجيل النتيجة'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.outlined(
                      tooltip: 'إعادة جدولة',
                      onPressed: _reschedule,
                      icon: const Icon(Icons.edit_calendar_outlined),
                    ),
                    IconButton.outlined(
                      tooltip: 'إلغاء الموعد',
                      onPressed: _cancel,
                      icon: const Icon(Icons.cancel_outlined,
                          color: Colors.red),
                    ),
                  ],
                ),
              ),
            )
          : null,
    );
  }

  Widget _buildDetails() {
    final r = _recitation!;
    final dateStr = intl.DateFormat('yyyy/MM/dd').format(r.scheduledDate);

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  _InfoRow(
                      icon: Icons.school_outlined,
                      label: 'الطالب',
                      value: r.studentName),
                  _InfoRow(
                      icon: Icons.person_outline,
                      label: 'الشيخ',
                      value: r.teacherName),
                  _InfoRow(
                      icon: Icons.calendar_today_outlined,
                      label: 'التاريخ',
                      value: '$dateStr — ${formatTime12(r.scheduledTime)}'),
                  _InfoRow(
                    icon: Icons.flag_outlined,
                    label: 'الحالة',
                    value: AppConstants.recitationStatusName(r.status),
                  ),
                  if (r.notes != null && r.notes!.isNotEmpty)
                    _InfoRow(
                        icon: Icons.notes_outlined,
                        label: 'ملاحظات',
                        value: r.notes!),
                ],
              ),
            ),
          ),

          // محتوى التسميع (أجزاء أو مقاطع سورة/آيات)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    r.isReview ? 'محتوى الجلسة (${r.kindLabel})' : 'محتوى التسميع',
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      if (r.isReview && r.reviewFrom != null && r.reviewTo != null)
                        Chip(
                          avatar: const Icon(Icons.route_outlined, size: 16),
                          label: Text(r.reviewFrom == r.reviewTo
                              ? 'سرد الجزء ${r.reviewFrom}'
                              : 'سرد الأجزاء ${r.reviewFrom}–${r.reviewTo}'),
                          backgroundColor: Colors.orange.withOpacity(0.12),
                          side: BorderSide.none,
                        ),
                      ...r.parts.map((p) => Chip(
                            label: Text(p.partName.isNotEmpty
                                ? p.partName
                                : 'الجزء ${p.partNumber}'),
                            backgroundColor:
                                AppTheme.primaryColor.withOpacity(0.08),
                            side: BorderSide.none,
                          )),
                      ...r.passages.map((p) => Chip(
                            label: Text(p.label),
                            backgroundColor:
                                AppTheme.accentColor.withOpacity(0.10),
                            side: BorderSide.none,
                          )),
                    ],
                  ),
                ],
              ),
            ),
          ),

          // النتيجة
          if (r.result != null && (r.status == 'completed' || r.status == 'failed'))
            Card(
              // لونٌ فاتح ثابت في الوضع الليلي يُخفي النصّ الفاتح فوقه:
              // نُلوّن الأرضية بشفافيةٍ من لون النتيجة فتصلح للوضعين
              color: (r.result!.passed ? Colors.green : Colors.red)
                  .withValues(
                      alpha: Theme.of(context).brightness == Brightness.dark
                          ? 0.16
                          : 0.10),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          r.result!.passed
                              ? Icons.check_circle
                              : Icons.cancel,
                          color: r.result!.passed
                              ? (Theme.of(context).brightness == Brightness.dark
                                  ? Colors.green.shade300
                                  : Colors.green.shade700)
                              : (Theme.of(context).brightness == Brightness.dark
                                  ? Colors.red.shade300
                                  : Colors.red.shade700),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          r.result!.passed ? 'ناجح' : 'راسب',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.bold,
                            color: r.result!.passed
                                ? (Theme.of(context).brightness ==
                                        Brightness.dark
                                    ? Colors.green.shade300
                                    : Colors.green.shade700)
                                : (Theme.of(context).brightness ==
                                        Brightness.dark
                                    ? Colors.red.shade300
                                    : Colors.red.shade700),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    if (r.result!.grade.isNotEmpty)
                      Text('التقدير: ${r.result!.gradeArabic}'),
                    if (r.result!.score != null)
                      Text('الدرجة: ${r.result!.score!.toInt()} / 100'),
                    if (r.result!.notes != null &&
                        r.result!.notes!.isNotEmpty)
                      Text('ملاحظات الشيخ: ${r.result!.notes}'),
                    if (r.certificateStatus != null &&
                        r.certificateStatus != 'not_requested') ...[
                      const Divider(),
                      Row(
                        children: [
                          const Icon(Icons.workspace_premium,
                              color: AppTheme.secondaryColor, size: 20),
                          const SizedBox(width: 8),
                          Text(
                              'الشهادة: ${AppConstants.certificateStatusName(r.certificateStatus == 'printing' ? 'in_printing' : r.certificateStatus!)}'),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  final IconData icon;
  final String label;
  final String value;

  const _InfoRow(
      {required this.icon, required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 20, color: Colors.grey[600]),
          const SizedBox(width: 12),
          Text('$label: ', style: TextStyle(color: Colors.grey[700])),
          Expanded(
            child: Text(
              value,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}

/// نموذج تسجيل النتيجة (bottom sheet).
/// يُستخدم لتسجيل نتيجة جديدة، ولتعديل نتيجة مسجَّلة عبر القيم المبدئية.
class _ResultSheet extends StatefulWidget {
  final bool initialPassed;
  final String? initialGrade;
  final double? initialScore;
  final String? initialNotes;
  final String title;
  final String submitLabel;

  const _ResultSheet({
    this.initialPassed = true,
    this.initialGrade,
    this.initialScore,
    this.initialNotes,
    this.title = 'تسجيل نتيجة التسميع',
    this.submitLabel = 'حفظ النتيجة',
  });

  @override
  State<_ResultSheet> createState() => _ResultSheetState();
}

class _ResultSheetState extends State<_ResultSheet> {
  late bool _passed = widget.initialPassed;
  late String _grade = (widget.initialGrade?.isNotEmpty ?? false)
      ? widget.initialGrade!
      : 'excellent';
  late double _score = widget.initialScore ?? 90;
  late final _notesController =
      TextEditingController(text: widget.initialNotes ?? '');

  @override
  void dispose() {
    _notesController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              widget.title,
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.bold,
                  ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 16),

            // ناجح / راسب
            SegmentedButton<bool>(
              segments: const [
                ButtonSegment(
                    value: true,
                    label: Text('ناجح'),
                    icon: Icon(Icons.check_circle_outline)),
                ButtonSegment(
                    value: false,
                    label: Text('راسب'),
                    icon: Icon(Icons.cancel_outlined)),
              ],
              selected: {_passed},
              onSelectionChanged: (selection) {
                setState(() {
                  _passed = selection.first;
                  if (!_passed) _grade = 'fail';
                  if (_passed && _grade == 'fail') _grade = 'good';
                });
              },
            ),
            const SizedBox(height: 16),

            // التقدير
            DropdownButtonFormField<String>(
              value: _grade,
              decoration: const InputDecoration(labelText: 'التقدير'),
              items: AppConstants.gradeNames.entries
                  .map((e) => DropdownMenuItem(
                        value: e.key,
                        child: Text(e.value),
                      ))
                  .toList(),
              onChanged: (value) => setState(() => _grade = value!),
            ),
            const SizedBox(height: 16),

            // الدرجة
            Text('الدرجة: ${_score.toInt()} / 100'),
            Slider(
              value: _score,
              min: 0,
              max: 100,
              divisions: 100,
              label: '${_score.toInt()}',
              onChanged: (value) => setState(() => _score = value),
            ),

            TextFormField(
              controller: _notesController,
              decoration: const InputDecoration(
                labelText: 'ملاحظات (اختياري)',
              ),
              maxLines: 2,
              maxLength: 500,
            ),
            const SizedBox(height: 8),

            ElevatedButton(
              onPressed: () {
                Navigator.pop(context, {
                  'passed': _passed,
                  'grade': _grade,
                  'score': _score.toInt(),
                  'notes': _notesController.text.trim(),
                });
              },
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Text(widget.submitLabel,
                    style: const TextStyle(fontSize: 16)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
