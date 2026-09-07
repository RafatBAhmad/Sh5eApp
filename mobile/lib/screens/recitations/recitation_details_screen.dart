import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/grading_rules.dart';
import '../../models/recitation_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/recitation_provider.dart';
import '../../services/api_service.dart';
import '../../utils/time_format.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
import '../../widgets/nudge_button.dart';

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

  // قاعدة العلامات في الدار — بها تُحتسب الدرجة من عدد الأخطاء
  GradingRules _rules = const GradingRules();

  @override
  void initState() {
    super.initState();
    _loadRules();
    _load();
  }

  Future<void> _loadRules() async {
    try {
      final res = await ApiService().get('/institutes/me', requiresAuth: true);
      if (res['success'] == true && mounted) {
        setState(() => _rules = GradingRules.fromJson(
            (res['data']?['gradingRules'] as Map?)?.cast<String, dynamic>()));
      }
    } catch (_) {
      // الافتراضي يكفي — والمستمع يضبط الدرجة بيده إن لزم
    }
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
      useSafeArea: true,
      builder: (context) => _ResultSheet(
        initialPassed: r.result?.passed ?? true,
        initialGrade: r.result?.grade,
        initialScore: r.result?.score?.toDouble(),
        initialNotes: r.result?.notes,
        initialErrors: r.result?.errors,
        rules: _rules,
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
      errors: edited['errors'],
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

  /// تعديل معلومات التسميع — مادّته وشيخه وبديله.
  ///
  /// كان أيّ خطأ في المعلومات يوجب إلغاء الموعد وحجز غيره: يضيع سجلّ
  /// الجلسة ويصل الطرفين إشعارُ إلغاءٍ ثم إشعارُ حجز.
  Future<void> _editDetails() async {
    final r = _recitation!;
    final parts = {...r.parts.map((p) => p.partNumber)};
    var teacherId = r.teacherId;
    var substituteId = r.substituteId;
    var reviewFrom = r.reviewFrom ?? 1;
    var reviewTo = r.reviewTo ?? 1;

    // دليل من يجوز الحجز معهم — منه يُختار الشيخ والبديل
    final res = await ApiService().get('/recitations/partners', requiresAuth: true);
    if (!mounted) return;
    final partners = (res['data'] as List? ?? const [])
        .map((e) => Map<String, dynamic>.from(e as Map))
        .where((u) => '${u['_id']}' != r.studentId)
        .toList();

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => StatefulBuilder(
        builder: (c, setSheet) => SafeArea(
          child: SingleChildScrollView(
            padding: EdgeInsets.only(
              left: 16,
              right: 16,
              top: 16,
              bottom: MediaQuery.of(c).viewInsets.bottom + 16,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('تعديل معلومات التسميع',
                    textAlign: TextAlign.center,
                    style:
                        TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                const SizedBox(height: 16),
                const Align(
                  alignment: Alignment.centerRight,
                  child: Text('من يستمع:',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                ),
                const SizedBox(height: 6),
                DropdownButtonFormField<String>(
                  value: partners.any((u) => '${u['_id']}' == teacherId)
                      ? teacherId
                      : null,
                  decoration: const InputDecoration(isDense: true),
                  items: partners
                      .map((u) => DropdownMenuItem(
                          value: '${u['_id']}',
                          child: Text('${u['name'] ?? 'عضو'}')))
                      .toList(),
                  onChanged: (v) => setSheet(() => teacherId = v ?? teacherId),
                ),
                const SizedBox(height: 12),
                const Align(
                  alignment: Alignment.centerRight,
                  child: Text('شيخ بديل (اختياري):',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                ),
                const Align(
                  alignment: Alignment.centerRight,
                  child: Text('يصله إشعار الموعد كالأصيل',
                      style: TextStyle(fontSize: 12)),
                ),
                const SizedBox(height: 6),
                DropdownButtonFormField<String>(
                  value: partners.any((u) => '${u['_id']}' == substituteId)
                      ? substituteId
                      : null,
                  decoration: const InputDecoration(
                      isDense: true, hintText: 'بلا بديل'),
                  items: [
                    const DropdownMenuItem(value: '', child: Text('بلا بديل')),
                    ...partners
                        .where((u) => '${u['_id']}' != teacherId)
                        .map((u) => DropdownMenuItem(
                            value: '${u['_id']}',
                            child: Text('${u['name'] ?? 'عضو'}'))),
                  ],
                  onChanged: (v) =>
                      setSheet(() => substituteId = (v ?? '').isEmpty ? null : v),
                ),
                const Divider(height: 28),
                if (r.isReview) ...[
                  const Align(
                    alignment: Alignment.centerRight,
                    child: Text('نطاق السرد (بالأجزاء):',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<int>(
                          value: reviewFrom,
                          decoration: const InputDecoration(
                              labelText: 'من', isDense: true),
                          items: List.generate(30, (i) => i + 1)
                              .map((n) => DropdownMenuItem(
                                  value: n, child: Text('$n')))
                              .toList(),
                          onChanged: (v) =>
                              setSheet(() => reviewFrom = v ?? reviewFrom),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: DropdownButtonFormField<int>(
                          value: reviewTo,
                          decoration: const InputDecoration(
                              labelText: 'إلى', isDense: true),
                          items: List.generate(30, (i) => i + 1)
                              .map((n) => DropdownMenuItem(
                                  value: n, child: Text('$n')))
                              .toList(),
                          onChanged: (v) =>
                              setSheet(() => reviewTo = v ?? reviewTo),
                        ),
                      ),
                    ],
                  ),
                ] else ...[
                  const Align(
                    alignment: Alignment.centerRight,
                    child: Text('الأجزاء:',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: List.generate(30, (i) => i + 1)
                        .map((n) => FilterChip(
                              label: Text('$n'),
                              selected: parts.contains(n),
                              onSelected: (on) => setSheet(() =>
                                  on ? parts.add(n) : parts.remove(n)),
                            ))
                        .toList(),
                  ),
                ],
                const SizedBox(height: 20),
                ElevatedButton(
                  onPressed: () => Navigator.pop(c, true),
                  child: const Padding(
                    padding: EdgeInsets.all(10),
                    child: Text('حفظ التعديل'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (saved != true || !mounted) return;
    if (!r.isReview && parts.isEmpty) {
      showAppSnackBar(context, 'اختر جزءاً واحداً على الأقل', isError: true);
      return;
    }
    if (r.isReview && reviewTo < reviewFrom) {
      showAppSnackBar(context, 'نطاق السرد مقلوب', isError: true);
      return;
    }

    final provider = context.read<RecitationProvider>();
    final ok = await provider.updateRecitation(
      recitationId: widget.recitationId,
      teacherId: teacherId != r.teacherId ? teacherId : null,
      substituteId: substituteId,
      clearSubstitute: substituteId == null && r.substituteId != null,
      partNumbers: r.isReview ? null : (parts.toList()..sort()),
      reviewFrom: r.isReview ? reviewFrom : null,
      reviewTo: r.isReview ? reviewTo : null,
    );

    if (!mounted) return;
    if (ok) {
      showAppSnackBar(context, 'تم حفظ التعديل');
      _load();
    } else {
      showAppSnackBar(context, provider.error ?? 'تعذّر التعديل', isError: true);
    }
  }

  Future<void> _recordResult() async {
    final result = await showModalBottomSheet<Map<String, dynamic>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (context) => _ResultSheet(rules: _rules),
    );
    if (result == null || !mounted) return;

    final provider = context.read<RecitationProvider>();
    final success = await provider.updateRecitationResult(
      recitationId: widget.recitationId,
      passed: result['passed'],
      grade: result['grade'],
      score: result['score'],
      notes: result['notes'],
      errors: result['errors'],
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
      appBar: AppBar(
        title: const Text('تفاصيل التسميع'),
        actions: [
          // تنبيهٌ يدويّ بالموعد — يُكبَس متى شاء صاحبه: الإشعار التلقائي
          // يقع عند الحجز ثم ينقضي، وقد يمرّ أسبوع قبل الموعد
          if (_recitation != null && _canAct)
            NudgeButton(
              subject: NudgeSubject.recitation,
              id: _recitation!.id,
            ),
        ],
      ),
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
                      tooltip: 'تعديل المعلومات',
                      onPressed: _editDetails,
                      icon: const Icon(Icons.edit_note_outlined),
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
                  // البديل لا يُعرض إن لم يُعيَّن: صفٌّ يقول «لا أحد»
                  // يشغل مكاناً ولا يفيد
                  if ((r.substituteName ?? '').isNotEmpty)
                    _InfoRow(
                        icon: Icons.person_add_alt_outlined,
                        label: 'الشيخ البديل',
                        value: r.substituteName!),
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
                      // fmt لا toInt: أوزانٌ عشرية تُخرج ٩٦٫٢٥،
                      // وtoInt كانت تعرضها ٩٦ فتضيع رُبع درجة
                      Text('الدرجة: ${GradingRules.fmt(r.result!.score!)}'
                          ' / 100'),
                    // بيان الدرجة: ممّ خُصمت — فلا تبقى رقماً بلا سند
                    if (r.result!.errorsSummary != null)
                      Text('ما وقع: ${r.result!.errorsSummary}',
                          style: TextStyle(
                              fontSize: 12, color: Colors.grey[600])),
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
  final Map<String, dynamic>? initialErrors;
  final GradingRules rules;
  final String title;
  final String submitLabel;

  const _ResultSheet({
    this.initialPassed = true,
    this.initialGrade,
    this.initialScore,
    this.initialNotes,
    this.initialErrors,
    this.rules = const GradingRules(),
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

  // ما وقع في التسميع — منه تُحتسب الدرجة بأوزان الدار
  late final Map<String, int> _errors = {
    'open': _initial('open'),
    'hesitation': _initial('hesitation'),
    'prompt': _initial('prompt'),
  };
  late bool _counted = widget.initialErrors != null &&
      ['open', 'hesitation', 'prompt']
          .any((k) => widget.initialErrors![k] != null);

  int _initial(String key) {
    final v = widget.initialErrors?[key];
    if (v is num) return v.toInt();
    return int.tryParse('${v ?? 0}') ?? 0;
  }

  /// عدّ الأخطاء يُعيد حساب الدرجة والنجاح والتقدير أمام المستمع
  void _bump(String key, int delta) {
    setState(() {
      _errors[key] = (_errors[key]! + delta).clamp(0, 99);
      _counted = true;
      final score = widget.rules.score(
        open: _errors['open']!,
        hesitation: _errors['hesitation']!,
        prompt: _errors['prompt']!,
      );
      _score = score;
      _passed = widget.rules.passes(score);
      _grade = _gradeFor(score);
    });
  }

  /// تقديرٌ يوافق الدرجة — فلا يتناقض «ممتاز» مع خمسين
  String _gradeFor(num score) {
    if (!widget.rules.passes(score)) return 'fail';
    if (score >= 95) return 'excellent';
    if (score >= 85) return 'very_good';
    if (score >= 75) return 'good';
    return 'acceptable';
  }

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

            // عدّ الأخطاء — الشيخ يعدّ ما وقع والتطبيق يحسب الدرجة
            if (widget.rules.enabled) ...[
              Align(
                alignment: Alignment.centerRight,
                child: Text('ما وقع في التسميع',
                    style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.bold,
                        color: Colors.grey[700])),
              ),
              const SizedBox(height: 6),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                // ما وزنُه صفرٌ لا يُعدّ في هذه الدار، فلا يُعرض عدّاده
                children: [
                  if (widget.rules.countsOpen())
                    _errorCounter('فتح', 'open'),
                  if (widget.rules.countsHesitation())
                    _errorCounter('تعتّة', 'hesitation'),
                  if (widget.rules.countsPrompt())
                    _errorCounter('تنبيه', 'prompt'),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                _counted
                    ? 'الدرجة محسوبة: ${GradingRules.fmt(_score)} من 100 — '
                        '${_passed ? 'ناجح' : 'راسب'}'
                    : 'عُدَّ الأخطاء لتُحسب الدرجة، أو اضبطها بيدك أدناه',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
              const SizedBox(height: 12),
            ],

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

            // الدرجة — تُعرض كما هي: المحسوبة قد تكون ٩٩٫٢٥
            Text('الدرجة: ${GradingRules.fmt(_score)} / 100'),
            Slider(
              value: _score,
              min: 0,
              max: 100,
              // أرباعٌ لا آحاد: وزنٌ كسريّ يُخرج ٩٩٫٢٥، وسلّمٌ بالآحاد
              // يقفز بها إلى ٩٩ بمجرّد لمس الشريط
              divisions: 400,
              label: GradingRules.fmt(_score),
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
                  // لا toInt: هي التي كانت تُسقط الكسر بعد حسابه —
                  // فتُحسب ٩٩٫٢٥ ثم تُرسل ٩٩
                  'score': _score,
                  'notes': _notesController.text.trim(),
                  if (_counted) 'errors': Map<String, int>.from(_errors),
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

  Widget _errorCounter(String label, String key) {
    final n = _errors[key]!;
    return Expanded(
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 3),
        padding: const EdgeInsets.symmetric(vertical: 4),
        decoration: BoxDecoration(
          color: AppTheme.primaryColor.withValues(alpha: n > 0 ? 0.14 : 0.05),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Column(
          children: [
            Text(label, style: const TextStyle(fontSize: 11)),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                IconButton(
                  visualDensity: VisualDensity.compact,
                  constraints:
                      const BoxConstraints(minWidth: 30, minHeight: 30),
                  padding: EdgeInsets.zero,
                  icon: const Icon(Icons.remove, size: 16),
                  onPressed: n > 0 ? () => _bump(key, -1) : null,
                ),
                Text('$n',
                    style: const TextStyle(
                        fontSize: 15, fontWeight: FontWeight.bold)),
                IconButton(
                  visualDensity: VisualDensity.compact,
                  constraints:
                      const BoxConstraints(minWidth: 30, minHeight: 30),
                  padding: EdgeInsets.zero,
                  icon: const Icon(Icons.add, size: 16),
                  onPressed: () => _bump(key, 1),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
