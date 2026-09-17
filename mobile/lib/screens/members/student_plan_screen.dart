import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
// نموذجُ الخطة نفسُه الذي تُكتب به خطةُ الحلقة — بمساراته وجدوله.
// وكان هنا نموذجٌ مبتورٌ لا يضبط المسارات، فلا يُولَّد منه جدول.
import '../admin/study_plans_screen.dart' show PlanForm;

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

  /// إنشاءُ خطةٍ فردية أو تعديلُ قائمة — بالنموذج الكامل بمساراته.
  ///
  /// و[existing] تصل كاملةً من `getStudentPlan` (بلا `select`)، فتُفتح
  /// في المحرّر كما تُفتح خطةُ الحلقة تماماً.
  Future<void> _editIndividualPlan([Map<String, dynamic>? existing]) async {
    final saved = await showAppSheet<bool>(
      context,
      scrollable: false,
      builder: (_) => PlanForm(
        studentId: widget.studentId,
        existing: existing,
        // خططُ حلقته: منها تُورَث تواريخُ الفصل وعددُ لقاءاته، فلا
        // تفترق خطةُ الطالب عن حلقته بلا أن ينتبه أحد
        parentPlans:
            List<Map<String, dynamic>>.from(_data?['groupPlans'] ?? const []),
        // وحلقاتُه: تُسأل عنها الفرديةُ إن كان في أكثر من واحدة
        studentGroups:
            List<Map<String, dynamic>>.from(_data?['groups'] ?? const []),
      ),
    );
    if (saved == true) {
      final provider = context.read<StudyPlanProvider>();
      // **وما وقع في توليد الجدول يُقال** — فالخطةُ ليست هي الجدول،
      // والكشفُ يقرأ الجدول. ولو سُكت لَظُنّ أنّها طُبّقت وهي لا جدولَ لها
      final notices = provider.lastAssignNotices;
      final made = provider.lastScheduled;
      await _load();
      if (!mounted) return;
      if (notices.isNotEmpty) {
        await _showScheduleNotices(notices);
        return;
      }
      showAppSnackBar(
        context,
        made > 0
            ? 'حُفظت الخطة ووُلِّد جدولُها'
            : (existing == null ? 'تم إنشاء الخطة الفردية' : 'تم حفظ الخطة'),
      );
    }
  }

  /// **ويُخبَر بما وقع على غير ما ظنّ صاحبُ الخطة** — في ورقةٍ تبقى حتى
  /// يُغلقها لا شريطٍ يمرّ في ثانيتين، فهذا خبرٌ يُبنى عليه قرار.
  Future<void> _showScheduleNotices(List<String> notices) async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: const Text('حُفظت الخطة ووُلِّد جدولُها — وفيه ما يُنظر فيه'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final n in notices)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text('• $n', style: const TextStyle(fontSize: 13)),
              ),
            const SizedBox(height: 8),
            const Text(
              'ويُعرَف موضعُ الطالب من محفوظه المسجَّل: ما تُسجّله الإدارة '
              'عند ضمّه، أو ما أتمّه في التطبيق. فإن سجّلتَه ثمّ أعدتَ '
              'توليد الجدول بدأ من موضعه.',
              style: TextStyle(fontSize: 12, color: Colors.grey),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('حسناً'),
          ),
        ],
      ),
    );
  }

  /// **وزرُّ التوليد يبقى** لمن بدّل المقادير أو سجّل محفوظَ الطالب بعد
  /// إنشاء الخطة، فيريد جدولاً على قدره. ولا يدهس جدولاً جارياً: من له
  /// جدولٌ في مسارٍ يُترَك، وإعادةُ توليده من شاشة الجدول نفسِها.
  Future<void> _scheduleIndividualPlan(Map<String, dynamic> plan) async {
    final provider = context.read<StudyPlanProvider>();
    final ok = await provider.assignPlan('${plan['_id']}',
        studentIds: [widget.studentId]);
    if (!mounted) return;
    if (!ok) {
      showAppSnackBar(context, provider.error ?? 'تعذّر توليد الجدول',
          isError: true);
      return;
    }
    await _load();
    if (!mounted) return;
    if (provider.lastAssignNotices.isNotEmpty) {
      await _showScheduleNotices(provider.lastAssignNotices);
      return;
    }
    showAppSnackBar(context, 'وُلِّد الجدول');
  }

  /// حذفُ خطةٍ فردية — **ولم يكن لها بابٌ هنا.**
  ///
  /// وتُنشأ من هذه الشاشة ولا تُحذف منها، وشاشةُ «الخطط الدراسية» تعرض
  /// خطط الدار والحلقات لا الفرديةَ لطالبٍ بعينه — فمن أخطأ في خطةٍ
  /// فردية لم يجد إلى إزالتها سبيلاً، وبقيت تتقدّم على خطة حلقته.
  ///
  /// وجداولُ الطالب المبنيّة عليها تُطفَأ في الخادم ولا تُمحى: فيها ما
  /// جرى من تسميعٍ وعلامات، وحذفُ ورقةٍ لا يمحو تاريخاً.
  Future<void> _deleteIndividualPlan(Map<String, dynamic> plan) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'حذف الخطة الفردية',
      message: 'هل تريد حذف "${plan['title']}"؟ '
          'وتُطفَأ الجداول المبنيّة عليها، ويعود الطالب إلى خطة حلقته.',
      confirmText: 'حذف',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    final provider = context.read<StudyPlanProvider>();
    final ok = await provider.deletePlan('${plan['_id']}');
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم الحذف' : provider.error ?? 'تعذّر الحذف',
        isError: !ok);
    if (ok) await _load();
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
              onPressed: () => _editIndividualPlan(),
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
    final user = context.read<AuthProvider>().user;
    final canEdit = user?.canManage == true || user?.isTeacher == true;
    final individual =
        List<Map<String, dynamic>>.from(d['individualPlans'] ?? const []);
    // خططُ حلقته — **كانت تصل من الخادم وتُرمى هنا.**
    //
    // فيرى الشيخُ سجلَّ طالبٍ في حلقةٍ لها خطة، فلا يجد لها ذكراً،
    // ويقرأ فوقها «يتبع خطة الدار العامة» — وهو خبرٌ كاذب.
    final group =
        List<Map<String, dynamic>>.from(d['groupPlans'] ?? const []);
    final general =
        List<Map<String, dynamic>>.from(d['generalPlans'] ?? const []);
    final effective = '${d['effective']}';
    final groups = List<Map<String, dynamic>>.from(d['groups'] ?? const []);
    final groupIds = groups.map((g) => '${g['id']}').toSet();

    /// اسمُ حلقة الخطة — **ولا يُعرَض إلّا حيث يُفيد.**
    ///
    /// فصاحبُ الحلقة الواحدة لا يزيده شيئاً، ومن هو في أكثر من واحدةٍ
    /// هو الفارقُ كلُّه: كان يرى خطّتين تحت عنوانٍ واحدٍ لا يدري أيُّهما
    /// لأيّ حلقة. ويُعرَض كذلك لحلقةٍ فارقها، فهو خبرُ أنّ الخطة لم تعد
    /// تنطبق عليه.
    String? groupOf(Map<String, dynamic> p) {
      final g = p['group'];
      if (g is! Map) return null;
      final name = '${g['name'] ?? ''}';
      if (name.isEmpty) return null;
      final gone = !groupIds.contains('${g['_id'] ?? g['id'] ?? ''}');
      if (groups.length <= 1 && !gone) return null;
      return gone ? '$name — ليست من حلقاته' : name;
    }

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
                    // والشارةُ تسمّي الثلاثةَ لا اثنين: من يتبع حلقتَه
                    // كان يُقال له إنه يتبع الدار
                    // ومن كان في حلقتين وله فرديةٌ في إحداهما: كان
                    // يُقال له «يتبع خطة فردية» وهو في الأخرى على خطة
                    // حلقته. فيُقال إنّه يختلف، ولا يُختار له أحدُ
                    // الوجهين فيُسكَت عن الآخر
                    Chip(
                      avatar: Icon(
                        switch (effective) {
                          'individual' => Icons.star,
                          'group' => Icons.groups,
                          'mixed' => Icons.alt_route,
                          _ => Icons.public,
                        },
                        size: 16,
                      ),
                      label: Text(switch (effective) {
                        'individual' => 'يتبع خطة فردية',
                        'group' => 'يتبع خطة حلقته',
                        'mixed' => 'يختلف باختلاف حلقته',
                        _ => 'يتبع خطة الدار العامة',
                      }),
                      backgroundColor:
                          AppTheme.primaryColor.withValues(alpha: 0.12),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),

        // الخطط الفردية — وهي أعلى الثلاث أولويةً، فتُعرَض أولاً
        if (individual.isNotEmpty) ...[
          const _SectionHeader(
              icon: Icons.star_outline, title: 'الخطة الفردية'),
          ...individual.map((p) => _PlanTile(
                plan: p,
                highlight: true,
                groupName: groupOf(p),
                // الضغطُ يفتحها في المحرّر نفسِه الذي أنشأها
                onTap: canEdit ? () => _editIndividualPlan(p) : null,
                onDelete: canEdit ? () => _deleteIndividualPlan(p) : null,
                onSchedule:
                    canEdit ? () => _scheduleIndividualPlan(p) : null,
              )),
        ],

        // خطط حلقته — الوسطى في الأولوية: تتجاوز خطةَ الدار وتُتجاوَز
        // بالفردية
        if (group.isNotEmpty) ...[
          const _SectionHeader(
              icon: Icons.groups_outlined, title: 'خطة حلقته'),
          ...group.map((p) => _PlanTile(
                plan: p,
                highlight: effective == 'group',
                groupName: groupOf(p),
              )),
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

  /// للخطط الفردية وحدها: تُفتح في المحرّر. وخطةُ الحلقة والدار تُعدَّل
  /// من شاشتها هي، فلا يُفتح لها بابٌ ثانٍ هنا
  final VoidCallback? onTap;

  /// وللفردية وحدها أيضاً: تُحذف من حيث أُنشئت
  final VoidCallback? onDelete;

  /// **وتوليدُ جدولها**: الخطةُ ليست هي الجدول، والكشفُ يقرأ الجدول.
  /// ويُولَّد عند الحفظ، ويبقى الزرُّ لمن بدّل المقادير أو سجّل محفوظَ
  /// الطالب بعدها — ولخططٍ كُتبت قبل أن يُولَّد لها جدولٌ أصلاً
  final VoidCallback? onSchedule;

  /// حلقتُها، إن كان في ذكرها فائدة — ومن هو في حلقتين لا يُفرّق بين
  /// خطّتيهما بغيره
  final String? groupName;
  const _PlanTile({
    required this.plan,
    required this.highlight,
    this.onTap,
    this.onDelete,
    this.onSchedule,
    this.groupName,
  });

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
        onTap: onTap,
        trailing: (onTap == null && onDelete == null && onSchedule == null)
            ? null
            : Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (onSchedule != null)
                    IconButton(
                      icon: const Icon(Icons.event_repeat_outlined, size: 20),
                      color: AppTheme.primaryColor,
                      tooltip: 'توليد جدول اللقاءات',
                      onPressed: onSchedule,
                    ),
                  if (onTap != null)
                    const Icon(Icons.edit_outlined, size: 20),
                  if (onDelete != null)
                    IconButton(
                      icon: const Icon(Icons.delete_outline, size: 20),
                      color: Colors.red[700],
                      tooltip: 'حذف الخطة',
                      onPressed: onDelete,
                    ),
                ],
              ),
        leading: Icon(
          highlight ? Icons.star : Icons.assignment_outlined,
          color: highlight ? AppTheme.secondaryColor : AppTheme.primaryColor,
        ),
        title: Text('${plan['title']}',
            style: const TextStyle(fontWeight: FontWeight.w600)),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if ((groupName ?? '').isNotEmpty)
              Text(
                'حلقة: $groupName',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: AppTheme.primaryColor,
                ),
              ),
            // **وبها يُقاس ترتيبُه**: تُعرَف من السجلّ بلا فتح كلّ خطة،
            // فمن رأى ترتيبَه على غير ما ظنّ عرف أين يُصلحه
            if (plan['isPrimary'] == true)
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.emoji_events_outlined,
                      size: 12, color: AppTheme.secondaryColor),
                  const SizedBox(width: 4),
                  const Text(
                    'بها يُقاس الترتيب الشهريّ',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: AppTheme.secondaryColor,
                    ),
                  ),
                ],
              ),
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
