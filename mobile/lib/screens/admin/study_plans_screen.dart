import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/plan_schedule.dart';
import '../../models/term_plan.dart';
import '../../providers/auth_provider.dart';
import '../../providers/member_provider.dart';
import '../../providers/study_plan_provider.dart';
import '../../utils/arabic_plural.dart';
import '../../utils/constants.dart';
import '../../utils/meeting_days.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// إدارة الخطط الدراسية العامة للدار (المدير/المشرف).
///
/// وخطةُ الدار فصليّةٌ لا غير: **متى يبدأ الفصلُ ومتى ينتهي، وكم نريد
/// فيه** — تُعمَّم حسب نوع فصل الطالب. ولا يُسأل فيها عن عدد اللقاءات
/// ولا عن جدول المسارات: ذانك سؤالا الحلقة والطالب، ولكلّ طبقةٍ سؤالُها.
class StudyPlansScreen extends StatefulWidget {
  /// عند تمريره تُعرض خطط هذه الحلقة بدل خطط الدار العامة
  final String? groupId;
  final String? groupName;

  const StudyPlansScreen({super.key, this.groupId, this.groupName});

  @override
  State<StudyPlansScreen> createState() => _StudyPlansScreenState();
}

class _StudyPlansScreenState extends State<StudyPlansScreen> {
  /// هل يملك القارئُ هذه الخطط إنشاءً وتعديلاً وحذفاً؟
  ///
  ///   خطط الدار   — مالكُها ومشرفُها
  ///   خطط الحلقة  — هما وشيخُ الحلقة التي فُتحت خططُها
  ///
  /// والشاشةُ تُفتح للشيخ من إعدادات حلقته وحدها، فوجودُه هنا مع
  /// `groupId` كافٍ — وحارسُ الخادم هو الفيصل على كل حال.
  bool get _canManage {
    final user = context.read<AuthProvider>().user;
    if (user == null) return false;
    if (user.canManage) return true;
    return user.isTeacher && widget.groupId != null;
  }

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
    final created = await showAppSheet<bool>(
      context,
      scrollable: false,
      builder: (_) => PlanForm(groupId: widget.groupId),
    );
    if (created == true && mounted) {
      showAppSnackBar(context, 'تم إنشاء الخطة');
    }
  }

  Future<void> _editPlan(Map<String, dynamic> plan) async {
    final saved = await showAppSheet<bool>(
      context,
      scrollable: false,
      builder: (_) => PlanForm(groupId: widget.groupId, existing: plan),
    );
    if (saved == true && mounted) {
      showAppSnackBar(context, 'تم حفظ الخطة');
    }
  }

  /// مؤشرات إنجاز أهداف الخطة — «هل نحن على الخطة أم تأخّرنا؟»
  Future<void> _showKpis(Map<String, dynamic> plan) async {
    final provider = context.read<StudyPlanProvider>();
    final kpis = await provider.fetchKpis('${plan['_id']}');
    if (!mounted) return;
    if (kpis == null) {
      showAppSnackBar(context, provider.error ?? 'تعذّر حساب المؤشرات',
          isError: true);
      return;
    }
    await showAppSheet<void>(
      context,
      scrollable: false,
      builder: (_) => _KpisSheet(kpis: kpis),
    );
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
      if (ok && provider.lastAssignNotices.isNotEmpty) {
        await _showAssignNotices(provider.lastAssignNotices);
        return;
      }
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
    final go = await showAppSheet<bool>(
      context,
      scrollable: false,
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
    if (ok && provider.lastAssignNotices.isNotEmpty) {
      await _showAssignNotices(provider.lastAssignNotices);
      return;
    }
    showAppSnackBar(context,
        ok ? 'أُسند الجدول لـ${picked.length}' : provider.error ?? 'تعذّر الإسناد',
        isError: !ok);
  }

  /// **ما وقع في الإسناد ويُخبَر به** — ورقةٌ لا شريطٌ يمرّ.
  ///
  /// فالشريطُ يزول في ثانيتين، وهذا خبرٌ يُبنى عليه قرار: أن يُسجَّل
  /// محفوظُ الطالب ثمّ يُعاد التوليد، أو أن يُترك جدولُه من أوّل المصحف
  /// عن عِلم. فيبقى حتى يُغلقه صاحبُه.
  Future<void> _showAssignNotices(List<String> notices) async {
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: const Text('أُسند الجدول — وفيه ما يُنظر فيه'),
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
      floatingActionButton: _canManage
          ? FloatingActionButton.extended(
              onPressed: _createPlan,
              icon: const Icon(Icons.add),
              label: const Text('خطة جديدة'),
            )
          : null,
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
                    onEdit: _editPlan,
                    onKpis: _showKpis,
                    canManage: _canManage,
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
  final Future<void> Function(Map<String, dynamic>) onEdit;
  final Future<void> Function(Map<String, dynamic>) onKpis;

  /// هل يملك القارئُ هذه الخطة؟ خطةُ الدار لمالكها ومشرفها، وخطةُ
  /// الحلقة لهما ولشيخها — والأزرارُ تتبع ذلك، فلا يُعرَض زرٌّ يردّه
  /// الخادمُ بـ«غير مصرح لك» كلّما كُبس
  final bool canManage;

  const _PlanCard({
    required this.plan,
    required this.onDelete,
    required this.onAssign,
    required this.onEdit,
    required this.onKpis,
    required this.canManage,
  });

  /// «١ أيلول ← ٢٢ كانون الأول» — مدّة الفصل كما تُقرأ
  static String _span(dynamic from, dynamic to) {
    final a = from == null ? null : DateTime.tryParse('$from');
    final b = to == null ? null : DateTime.tryParse('$to');
    if (a == null || b == null) return '';
    return '${a.day}/${a.month}/${a.year} — ${b.day}/${b.month}/${b.year}';
  }

  @override
  Widget build(BuildContext context) {
    final targets = (plan['targets'] ?? const {}) as Map;
    final surahs = List<String>.from(targets['surahs'] ?? const []);
    final active = plan['isActive'] != false;
    final term = TermInfo.fromJson(plan['term'] is Map
        ? Map<String, dynamic>.from(plan['term'] as Map)
        : null);
    final span = _span(plan['startDate'], plan['endDate']);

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
                if (canManage && _hasSchedule(plan))
                  IconButton(
                    icon: const Icon(Icons.person_add_alt,
                        color: AppTheme.primaryColor),
                    tooltip: 'إسناد الجدول للطلاب',
                    onPressed: () => onAssign(plan),
                  ),
                // مؤشرات الإنجاز — تُقرأ في مكان الخطة لا في شاشةٍ بعيدة
                IconButton(
                  icon: const Icon(Icons.insights_outlined,
                      color: AppTheme.accentColor),
                  tooltip: 'مؤشرات الإنجاز',
                  onPressed: () => onKpis(plan),
                ),
                if (canManage) ...[
                  IconButton(
                    icon: const Icon(Icons.edit_outlined),
                    tooltip: 'تعديل',
                    onPressed: () => onEdit(plan),
                  ),
                  IconButton(
                    icon: const Icon(Icons.delete_outline, color: Colors.red),
                    tooltip: 'حذف',
                    onPressed: () => onDelete(plan),
                  ),
                ],
              ],
            ),
            if (span.isNotEmpty) ...[
              const SizedBox(height: 4),
              Row(
                children: [
                  Icon(Icons.date_range_outlined,
                      size: 14, color: Colors.grey[600]),
                  const SizedBox(width: 4),
                  Text(span,
                      style: TextStyle(fontSize: 12, color: Colors.grey[700])),
                ],
              ),
            ],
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
                if (term.totalMeetings != null)
                  Chip(
                    avatar: const Icon(Icons.event_repeat, size: 16),
                    label: Text('${term.totalMeetings} لقاءً'
                        '${term.meetingsPerWeek != null ? ' • ${term.meetingsPerWeek} أسبوعياً' : ''}'),
                    backgroundColor:
                        AppTheme.accentColor.withValues(alpha: 0.14),
                  ),
                if (plan['parent'] != null)
                  Chip(
                    avatar: const Icon(Icons.link, size: 16),
                    label: const Text('مشتقّة من خطة الدار'),
                    backgroundColor:
                        AppTheme.secondaryColor.withValues(alpha: 0.14),
                  ),
                if (!active)
                  const Chip(
                      label: Text('غير مُفعّلة'),
                      backgroundColor: Color(0xFFEEEEEE)),
              ],
            ),
            if (term.goalNote.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('الهدف العام: ${term.goalNote}',
                  style: const TextStyle(fontSize: 12)),
            ],
            if (term.memorizeParts != null || term.reviewParts != null) ...[
              const SizedBox(height: 4),
              Text(
                [
                  if (term.memorizeParts != null)
                    'حفظ ${term.memorizeParts} جزء',
                  if (term.reviewParts != null)
                    'مراجعة ${term.reviewParts} جزء',
                ].join('  •  '),
                style: const TextStyle(fontSize: 12),
              ),
            ],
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

/// نموذج إنشاء خطة أو تعديلها
/// نموذجُ الخطة الدراسية — للدار وللحلقة **وللطالب الواحد.**
///
/// وكان خاصّاً بهذا الملفّ، فبقيت الخطةُ الفردية بنموذجٍ آخرَ مبتورٍ
/// يضبط الأهدافَ ولا يضبط المسارات. ومن المسارات وحدها يُولَّد جدولُ
/// اللقاءات — فكانت الخطة الفردية تُكتب ولا تُنتج جدولاً، ويردّ
/// إسنادُها «لا مسار مُفعَّل في هذه الخطة».
///
/// فصار واحداً: من يضع مدىً لحلقته يضعه لطالبٍ منها بالأداة نفسِها.
class PlanForm extends StatefulWidget {
  /// عند تمريره تُنشأ الخطة لهذه الحلقة بدل الدار كلها
  final String? groupId;

  /// وعند تمريره تُنشأ لهذا الطالب وحده — وهي أعلى الثلاث أولويةً
  final String? studentId;

  /// خطةٌ قائمة تُعدَّل بدل أن تُنشأ
  final Map<String, dynamic>? existing;

  /// خططٌ تصلح أمّاً لهذه — تُورَث منها تواريخُ الفصل وعددُ لقاءاته.
  ///
  /// وخطةُ الحلقة تجلب خططَ الدار بنفسها، أمّا الفرديّة فتُمرَّر إليها
  /// خططُ حلقة الطالب من الشاشة التي فتحتها: هي محمَّلةٌ عندها أصلاً،
  /// فلا تُطلَب من الخادم مرّةً ثانية.
  final List<Map<String, dynamic>>? parentPlans;

  /// **حلقاتُ الطالب** — تُسأل عنها الخطةُ الفردية.
  ///
  /// فالفرديةُ خاصّةٌ بحلقةٍ بعينها: تُوضَع لعلاجٍ في موضع، فتُطبَّق
  /// هناك وتبقى حلقتُه الأخرى على خطّتها. **ولا يُسأل إلّا من كان في
  /// أكثر من واحدة**: صاحبُ الحلقة الواحدة تُؤخَذ حلقتُه بلا سؤال —
  /// وهم الأكثر، فلا يُثقَل عليهم بسؤالٍ جوابُه معروف.
  final List<Map<String, dynamic>>? studentGroups;

  const PlanForm({
    super.key,
    this.groupId,
    this.studentId,
    this.existing,
    this.parentPlans,
    this.studentGroups,
  });

  @override
  State<PlanForm> createState() => _PlanFormState();
}

class _PlanFormState extends State<PlanForm> {
  final _titleC = TextEditingController();
  final _pagesC = TextEditingController();
  final _partsC = TextEditingController();
  final _sessionsC = TextEditingController();
  final _surahsC = TextEditingController();
  final _notesC = TextEditingController();

  // الإطار الزمني والأهداف الكليّة
  final _meetingsC = TextEditingController();
  final _goalC = TextEditingController();
  final _memPartsC = TextEditingController();
  final _revPartsC = TextEditingController();
  DateTime? _startDate;
  DateTime? _endDate;

  /// **أيامُ لقاءات هذه الخطة** — وفارغةً تُقرأ أيامُ الحلقة.
  ///
  /// وكانت الأيامُ للحلقة وحدَها، والخطةُ لا تملك إلّا عدداً مجرّداً.
  /// فحلقةٌ دوامُها السبت وطالبٌ له خطّةٌ فردية ثلاثاءَ وخميساً: لا
  /// سبيلَ إلى كتابتها، وبطاقاتُ لقاءاته تُؤرَّخ بالسبوت وهو لا يحضر
  /// فيها.
  Set<String> _days = {};

  /// أيامُ الحلقة كما هي في إعداداتها — تُملأ بها الأيامُ ابتداءً،
  /// ويُقال لصاحب الخطة إنّها منها
  List<String> _groupDays = const [];

  /// **أمفتوحٌ قسمُ جدول اللقاءات؟** — لخطة الحلقة وحدها.
  ///
  /// فأكثرُ ما يُسأل عنه الشيخُ في خطة حلقته: متى الفصل، وكم لقاءً،
  /// وكم جزءاً يُراد فيه. وأمّا ضبطُ المدى والكمية والاختبارات فبابٌ
  /// يُفتَح عند الحاجة لا يُزاحم ما قبله في كلّ مرّة.
  ///
  /// **ولا يُطوى على جدولٍ قائم**: من ضبطَه ثمّ فتح خطّتَه فلم يرَ له
  /// أثراً ظنّه ذهب. فيُفتَح إن كان أحدُ المسارَين مُفعَّلاً.
  ///
  /// والفرديّةُ لا تُطوى أصلاً: المسارُ فيها هو الخطةُ لا زيادةٌ عليها.
  bool _tracksOpen = false;

  /// خطة الدار التي تُشتقّ منها هذه — لخطط الحلقات
  String? _parentId;
  List<Map<String, dynamic>> _termPlans = const [];

  /// حلقةُ الخطة الفردية — تُخصِّصها بحلقةٍ من حلقات الطالب
  String? _studentGroupId;
  bool _isPrimary = false;

  /// **من يضع علامةَ «بها يُقاس ترتيبُه»؟**
  ///
  /// المديرُ والمشرفُ وحدَهما — والخادمُ يردّ غيرَهما بـ٤٠٣. وهي حكمٌ
  /// على الترتيب كلِّه لا على حلقةٍ بعينها، فليست للشيخ.
  ///
  /// وللشهريّة وحدها: الترتيبُ لا يقرأ من الخطط سواها، فعَرْضُها على
  /// الأسبوعية والفصلية وعدٌ بما لا يقع.
  bool get _canMarkPrimary =>
      context.read<AuthProvider>().user?.canManage == true &&
      _period == 'monthly';

  String _period = 'weekly';
  String _kind = 'any';
  bool _saving = false;

  // مسارا الجدول — منهما يُولَّد جدول لقاءات كل طالب
  PlanTrack _memorize = const PlanTrack();
  PlanTrack _review = const PlanTrack(unit: 'part');

  bool get _isEdit => widget.existing != null;
  bool get _isGroupPlan => widget.groupId != null;
  bool get _isStudentPlan => widget.studentId != null;

  /// خطةُ الدار — **وهي فصليّةٌ بطبعها لا غير.**
  ///
  /// وكانت تُعرَض لها دوريّةٌ تُختار (أسبوعية/شهرية/فصلية) وعددُ لقاءاتٍ
  /// وجدولُ مسارات. وذاك خلطٌ بين ثلاث طبقاتٍ لكلٍّ سؤالُها:
  ///
  ///   الدار    — متى يبدأ الفصلُ ومتى ينتهي، وكم نريد فيه
  ///   الحلقة   — كم لقاءً لها فيه (٢٠ عند شيخٍ و٣٠ عند آخر)
  ///   الطالب   — من أيّ صفحةٍ إلى أيّ صفحة، وكيف تُقسَّم
  ///
  /// فسؤالُ عدد اللقاءات في خطة الدار لا جوابَ له: الدارُ لا تعرفه،
  /// وكلُّ حلقةٍ تعرف نفسَها. وجدولُ المسارات كذلك: مادّةُ الطالب تُحسب
  /// من موضعه هو.
  bool get _isInstitutePlan => !_isGroupPlan && !_isStudentPlan;

  @override
  void initState() {
    super.initState();
    final groups = widget.studentGroups ?? const [];
    final plan = widget.existing;
    // حلقتُها المحفوظة، وإلّا حلقتُه الوحيدة — ولا يبقى السؤالُ إلّا
    // لمن كان في أكثر من واحدة
    final saved = plan == null ? null : plan['group'];
    _studentGroupId = saved is Map
        ? '${saved['_id'] ?? saved['id'] ?? ''}'
        : (saved == null ? null : '$saved');
    if ((_studentGroupId ?? '').isEmpty) _studentGroupId = null;
    /**
     * **ولا يُعرَض اختيارٌ ليس في القائمة.**
     *
     * فقد تتبدّل حلقاتُ الطالب بعد وضع خطته، فتبقى في الخطة حلقةٌ لم
     * يعد فيها. و`DropdownButtonFormField` يشترط أن تُطابق قيمتُه عنصراً
     * واحداً من عناصره **فيرمي** إن لم تُطابق — فتنكسر الورقةُ في وجه
     * الشيخ ولا يُفتَح له المحرّر أصلاً.
     *
     * فيُخلى الاختيارُ فيختار من جديد. ولا يُمحى المحفوظُ بذلك: لا
     * يُرسَل حقلُ الحلقة إلّا إن اختار.
     */
    if (_studentGroupId != null &&
        !groups.any((g) => '${g['id']}' == _studentGroupId)) {
      _studentGroupId = null;
    }
    if (_studentGroupId == null && groups.length == 1) {
      _studentGroupId = '${groups.first['id']}';
    }
    _readGroupDays();
    _isPrimary = plan != null && plan['isPrimary'] == true;
    if (plan != null) {
      _titleC.text = '${plan['title'] ?? ''}';
      _notesC.text = '${plan['notes'] ?? ''}';
      _period = const ['weekly', 'monthly', 'term'].contains(plan['period'])
          ? '${plan['period']}'
          : 'term';
      _kind = '${plan['semesterKind'] ?? 'any'}';
      _startDate = plan['startDate'] == null
          ? null
          : DateTime.tryParse('${plan['startDate']}');
      _endDate = plan['endDate'] == null
          ? null
          : DateTime.tryParse('${plan['endDate']}');
      final term = TermInfo.fromJson(plan['term'] is Map
          ? Map<String, dynamic>.from(plan['term'] as Map)
          : null);
      _meetingsC.text = term.totalMeetings?.toString() ?? '';
      _days = term.days.toSet();
      _goalC.text = term.goalNote;
      _memPartsC.text = term.memorizeParts?.toString() ?? '';
      _revPartsC.text = term.reviewParts?.toString() ?? '';
      final tracks = plan['tracks'];
      if (tracks is Map) {
        _memorize = PlanTrack.fromJson(tracks['memorize'] is Map
            ? Map<String, dynamic>.from(tracks['memorize'] as Map)
            : null);
        _review = PlanTrack.fromJson(tracks['review'] is Map
            ? Map<String, dynamic>.from(tracks['review'] as Map)
            : null);
      }
      _tracksOpen = _memorize.enabled || _review.enabled;
    } else if (!_isStudentPlan) {
      // خطّتا الدار والحلقة فصليّتان بطبعهما — ولا يُسأل عنه صاحبُهما.
      // والفرديّةُ وحدها تحتمل ورداً أسبوعياً أو شهرياً
      _period = 'term';
    }
    // بعد أول إطار: قراءة المزوّد داخل initState تجري قبل اكتمال الشجرة
    if (_isGroupPlan && !_isEdit) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _loadTermPlans());
    }
    if (_isStudentPlan) {
      _termPlans = (widget.parentPlans ?? const [])
          .where((p) => p['period'] == 'term')
          .toList();
      // **وتُقرأ في التعديل كما تُقرأ في الإنشاء.**
      //
      // وكانت لا تُقرأ إلّا عند الإنشاء، فيبقى في الخطة ما نُسخ يومَ
      // كُتبت. فلو بدّلت الحلقةُ لقاءاتِها بعدها ثمّ فُتحت الخطةُ
      // لتعديل عنوانٍ لا غير، أُعيد حفظُ العدد القديم **وأُعيد توليدُ
      // الجدول عليه** — واللوحُ المقفل يقول فوقَه «من خطة حلقته» وهو
      // ليس منها. وذاك أسوأُ من حقلٍ يُكتَب: من رأى حقلاً يُكتَب علم
      // أنّه رقمُه هو، ومن رأى قفلاً صدَّقه.
      WidgetsBinding.instance.addPostFrameCallback((_) => _syncFromGroup());
    }
  }

  /// **ردُّ حدودِ الفصل إلى خطة الحلقة التي تخصّها هذه الفردية.**
  ///
  /// فتُلتمَس خطةُ الحلقة المختارة، وإن لم تُعرَف الحلقةُ بعدُ ولم يكن
  /// إلّا خطةٌ فصليّةٌ واحدة فهي — وحلقةٌ واحدةٌ للطالب في الغالب.
  ///
  /// و[clearIfMissing] لمن بدّل حلقتَه بيده: إن لم يكن للجديدة خطةٌ
  /// فصليّة **مُحيت حدودُ القديمة**، ولو تُركت لبقيت معروضةً تحت قفلٍ
  /// يقول «من خطة حلقته» وهي من حلقةٍ فارقها. ولا تُمحى عند أوّل فتحٍ:
  /// ثَمَّ لم يُبدّل أحدٌ شيئاً، ومحوُ ما في خطّةٍ قائمةٍ عند فتحها
  /// للنظر عدوانٌ عليها.
  void _syncFromGroup({bool clearIfMissing = false}) {
    if (!_isStudentPlan) return;
    void clear() {
      if (!clearIfMissing) return;
      setState(() {
        _startDate = null;
        _endDate = null;
        _meetingsC.text = '';
      });
    }

    if (_termPlans.isEmpty) return clear();
    String idOf(dynamic g) {
      if (g is Map) return '${g['_id'] ?? g['id'] ?? ''}';
      return g == null ? '' : '$g';
    }

    Map<String, dynamic>? parent;
    if (_studentGroupId != null) {
      for (final p in _termPlans) {
        if (idOf(p['group']) == _studentGroupId) {
          parent = p;
          break;
        }
      }
    }
    // **ولا يُلتمَس البديلُ إلّا إن لم تُعرَف الحلقة.** فإن عُرفت ولم
    // توجد لها خطةٌ فصليّة فلا حدودَ تُؤخَذ — وأخذُها من حلقةٍ أخرى
    // يملأ اللوحَ المقفل بفصلِ غيرِها وهو يقول «من خطة حلقته».
    if (_studentGroupId == null && _termPlans.length == 1) {
      parent = _termPlans.first;
    }
    if (parent == null) return clear();
    _adoptParent('${parent['_id']}');
  }

  Future<void> _loadTermPlans() async {
    final plans = await context.read<StudyPlanProvider>().fetchTermPlans();
    if (!mounted) return;
    setState(() => _termPlans = plans);
  }

  /// استيراد حدود الفصل من خطة الدار — مرّةً عند الاختيار، ثم تُعدَّل
  void _adoptParent(String? id) {
    // ويُنادى من `addPostFrameCallback`، فقد تُغلَق الورقةُ قبل أوّل
    // إطار — و`setState` بعد التخلّص ترمي
    if (!mounted) return;
    setState(() {
      _parentId = id;
      final parent = _termPlans.firstWhere(
        (p) => '${p['_id']}' == id,
        orElse: () => const <String, dynamic>{},
      );
      if (parent.isEmpty) return;
      _startDate = parent['startDate'] == null
          ? _startDate
          : DateTime.tryParse('${parent['startDate']}');
      _endDate = parent['endDate'] == null
          ? _endDate
          : DateTime.tryParse('${parent['endDate']}');
      final term = TermInfo.fromJson(parent['term'] is Map
          ? Map<String, dynamic>.from(parent['term'] as Map)
          : null);
      // **وفي الفرديّة يغلب ما في الأمّ ما في الحقل.** فحدودُها تُعرَض
      // مقفلةً، فلو حُفظ فيها عددٌ قديمٌ ثمّ بدّلت الحلقةُ لقاءاتِها
      // لَبقي القديمُ معروضاً «من خطة حلقته» وهو ليس منها
      if (_isStudentPlan || _meetingsC.text.trim().isEmpty) {
        _meetingsC.text = term.totalMeetings?.toString() ?? '';
      }
    });
  }

  /// عدد لقاءات الفصل كما هو في الحقل الآن
  int? get _totalMeetings => int.tryParse(_meetingsC.text.trim());

  /// **العددُ المعمولُ به: المحسوبُ في الفرديّة، والمكتوبُ في غيرها.**
  ///
  /// فالفرديّةُ لا حقلَ فيها يُكتب: حدودُ فصلها من حلقتها وأيامُها
  /// أمام صاحبها، فعددُها ما تسعه مدّتُها على أيامها. وما يُورَث من
  /// الأمّ عددٌ مجرّدٌ لا يعرف هذه الأيام — وهو أصلُ العطب.
  int? get _effectiveMeetings =>
      _isStudentPlan && _fits > 0 ? _fits : _totalMeetings;

  /// نصيبُ الأسبوع الذي يُريه للشيخ فور كتابة العدد الكلي.
  ///
  /// يُحسب في الخادم أيضاً وهو المرجع، ويُحسب هنا ليُرى قبل الحفظ —
  /// وإلا اختار الشيخ أيامَه ثم اكتشف أن العدد لا يسعها.
  int? get _perWeek {
    final total = _effectiveMeetings;
    if (total == null || total < 1) return null;
    if (_startDate == null || _endDate == null) return null;
    final days = _endDate!.difference(_startDate!).inDays + 1;
    if (days < 1) return null;
    final weeks = days / 7;
    final n = (total / (weeks < 1 ? 1 : weeks)).ceil();
    return n < 1 ? 1 : (n > 7 ? 7 : n);
  }

  @override
  void dispose() {
    for (final c in [
      _titleC, _pagesC, _partsC, _sessionsC, _surahsC, _notesC,
      _meetingsC, _goalC, _memPartsC, _revPartsC
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickDate({required bool start}) async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: (start ? _startDate : _endDate) ?? now,
      firstDate: DateTime(now.year - 2),
      lastDate: DateTime(now.year + 3),
    );
    if (picked == null) return;
    setState(() {
      if (start) {
        _startDate = picked;
      } else {
        _endDate = picked;
      }
    });
  }

  TermInfo get _term => TermInfo(
        totalMeetings: _effectiveMeetings,
        // والترتيبُ ترتيبُ الأسبوع لا ترتيبُ الكبس — والخادمُ يُرتّبها
        // أيضاً، وإنّما يُرسَل مرتَّباً ليُقرأ في الطلب كما يُعرَض
        days: kWeekDayKeys.where(_days.contains).toList(),
        goalNote: _goalC.text.trim(),
        memorizeParts: int.tryParse(_memPartsC.text.trim()),
        reviewParts: int.tryParse(_revPartsC.text.trim()),
      );

  /// الأيامُ المعمولُ بها: أيامُ الخطة، وفارغةً أيامُ الحلقة
  List<String> get _effectiveDays => _days.isNotEmpty
      ? kWeekDayKeys.where(_days.contains).toList()
      : _groupDays;

  /// كم لقاءً يسعه الفصلُ على هذه الأيام — صفرٌ لما لا يُحسَب
  int get _fits => meetingsFitting(
        start: _startDate,
        end: _endDate,
        days: _effectiveDays,
      );

  /// أوّلُ لقاءٍ وآخرُه — يُعرضان ليرى صاحبُ الخطة جدولَه قبل أن يحفظ
  List<DateTime> get _bounds {
    final all = meetingDatesIn(
        start: _startDate, end: _endDate, days: _effectiveDays);
    return all.isEmpty ? const [] : [all.first, all.last];
  }

  Future<void> _save() async {
    if (_titleC.text.trim().isEmpty) {
      showAppSnackBar(context, 'أدخل عنوان الخطة', isError: true);
      return;
    }
    if (_startDate != null && _endDate != null &&
        !_endDate!.isAfter(_startDate!)) {
      showAppSnackBar(context, 'تاريخ النهاية يجب أن يكون بعد البداية',
          isError: true);
      return;
    }
    setState(() => _saving = true);
    final provider = context.read<StudyPlanProvider>();
    final ok = _isEdit
        ? await provider.updatePlan(
            '${widget.existing!['_id']}',
            title: _titleC.text.trim(),
            notes: _notesC.text.trim(),
            startDate: _startDate,
            endDate: _endDate,
            term: _term,
            memorize: _memorize,
            review: _review,
            // وحلقتُها إن كانت فرديةً وبُدِّلت
            studentGroupId: _isStudentPlan ? _studentGroupId : null,
            isPrimary: _canMarkPrimary ? _isPrimary : null,
          )
        : await provider.createPlan(
            title: _titleC.text.trim(),
            period: _period,
            scope: _isStudentPlan
                ? 'student'
                : (_isGroupPlan ? 'group' : 'institute'),
            studentId: widget.studentId,
            studentGroupId: _studentGroupId,
            isPrimary: _canMarkPrimary ? _isPrimary : null,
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
            startDate: _startDate,
            endDate: _endDate,
            term: _term,
            parentId: _parentId,
            memorize: _memorize,
            review: _review,
          );
    if (!mounted) return;
    setState(() => _saving = false);
    if (ok) {
      Navigator.pop(context, true);
    } else {
      showAppSnackBar(context,
          provider.error ?? (_isEdit ? 'تعذّر الحفظ' : 'تعذّر الإنشاء'),
          isError: true);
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
              Text(
                  _isEdit
                      ? 'تعديل الخطة'
                      : (_isStudentPlan
                          ? 'خطة فردية لطالب'
                          : 'خطة دراسية جديدة'),
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                      fontSize: 17, fontWeight: FontWeight.bold)),
              const SizedBox(height: 16),
              TextField(
                controller: _titleC,
                decoration: const InputDecoration(
                    labelText: 'عنوان الخطة',
                    prefixIcon: Icon(Icons.title)),
              ),
              // **وحلقةُ الخطة الفردية** — لمن كان في أكثر من واحدة.
              //
              // فالفرديةُ تُوضَع لعلاجٍ في موضع: «هذا متقدّمٌ على حلقته»
              // — وحلقةٌ بعينها هي التي رُئي فيها التفاوت. فتُطبَّق
              // هناك، وتبقى حلقتُه الأخرى على خطّتها.
              if (_isStudentPlan && (widget.studentGroups ?? const []).length > 1) ...[
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  value: _studentGroupId,
                  decoration: const InputDecoration(
                    labelText: 'تخصّ حلقة',
                    prefixIcon: Icon(Icons.groups_outlined),
                    helperText: 'الطالب في أكثر من حلقة — تُطبَّق هذه '
                        'الخطة في الحلقة المختارة وحدها',
                    helperMaxLines: 3,
                  ),
                  items: [
                    for (final g in widget.studentGroups!)
                      DropdownMenuItem(
                        value: '${g['id']}',
                        child: Text('${g['name']}'),
                      ),
                  ],
                  onChanged: (v) {
                    // وحدودُ الفصل تتبع الحلقةَ المختارة: لكلِّ حلقةٍ
                    // فصلُها ولقاءاتُها، فلا تبقى حدودُ الأولى على الثانية
                    setState(() {
                      _studentGroupId = v;
                      // وأيامُ الحلقة تتبع الحلقةَ المختارة: من بدّلها
                      // ولم تُقرأ أيامُها بقي يرى أيامَ الأولى
                      _readGroupDays();
                    });
                    _syncFromGroup(clearIfMissing: true);
                  },
                ),
              ],
              // الدوريّةُ تُختار للخطة الفردية وحدها — قد يضع الشيخ
              // لطالبٍ وردَ أسبوعٍ أو شهر. وخطّتا الدار والحلقة فصليّتان
              // بطبعهما: فصلٌ يبدأ في يومٍ وينتهي في يوم
              if (!_isEdit && _isStudentPlan) ...[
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
              ],
              /**
               * **«بها يُقاس ترتيبُه الشهريّ».**
               *
               * فللطالب في الترتيب سطرٌ واحدٌ ونسبةٌ واحدة، وقد تكون له
               * خططٌ شهريةٌ عدّة: في حلقته الأساسية، وفي حلقة مسابقةٍ
               * ضُمّ إليها. فمن كان في الأحقاف وضُمّ إلى مسابقةٍ في
               * الأنعام لم يستقم أن يُقاس شهرُه بالأنعام.
               *
               * ولا تمسّ كشفَ الحضور: كشفُ كلّ حلقةٍ يُملي خطّتَها هي.
               */
              if (_canMarkPrimary) ...[
                const SizedBox(height: 12),
                SwitchListTile(
                  value: _isPrimary,
                  onChanged: (v) => setState(() => _isPrimary = v),
                  contentPadding: EdgeInsets.zero,
                  title: const Text('بها يُقاس ترتيبُه الشهريّ'),
                  subtitle: const Text(
                    'إن كانت له خططٌ شهريةٌ عدّة. ولا تمسّ كشفَ الحضور — '
                    'كشفُ كلّ حلقةٍ يُملي خطّتَها هي.',
                    style: TextStyle(fontSize: 12),
                  ),
                  secondary: const Icon(Icons.emoji_events_outlined),
                ),
              ],
              // «تنطبق على» تخصّ خطط الدار وحدها: الحلقةُ تنطبق على
              // طلابها، والفرديةُ على صاحبها — والخادم يفرض `any` فيهما
              if (!_isEdit && !_isGroupPlan && !_isStudentPlan) ...[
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
              ],

              // ===== الإطار الزمني للفصل =====
              const Divider(height: 28),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('الإطار الزمني:',
                    style: TextStyle(fontWeight: FontWeight.bold)),
              ),
              // ولا تُكتب الحدودُ مرّتين: خطةُ الحلقة تشتقّها من الدار،
              // والفرديّةُ من حلقة صاحبها
              // **ولا يُعرَض للفردية**: حدودُها تتبع حلقتَها المختارة
              // في «تخصّ حلقة» أعلاه (`_syncFromGroup`)، فمنتقٍ ثانٍ
              // يُخالفه يجعل للحدود بابين يفترقان
              if (!_isEdit && !_isStudentPlan && _termPlans.isNotEmpty) ...[
                const SizedBox(height: 6),
                DropdownButtonFormField<String>(
                  value: _parentId,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: _isStudentPlan
                        ? 'تُشتقّ من خطة حلقته'
                        : 'تُشتقّ من خطة الدار الفصلية',
                    isDense: true,
                  ),
                  items: _termPlans
                      .map((p) => DropdownMenuItem(
                            value: '${p['_id']}',
                            child: Text('${p['title']}',
                                overflow: TextOverflow.ellipsis),
                          ))
                      .toList(),
                  onChanged: _adoptParent,
                ),
                Align(
                  alignment: Alignment.centerRight,
                  child: Text(
                    _isStudentPlan
                        ? 'تُؤخَذ تواريخُ الفصل وعددُ لقاءاته منها.'
                        : 'تُستورَد تواريخُ الفصل وعددُ لقاءاته، '
                            'ثم تُعدَّل كما تشاء.',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              ],
              const SizedBox(height: 8),

              /**
               * **حدودُ الفصل ولقاءاتُه في الخطة الفردية تُقرأ ولا تُكتَب.**
               *
               * فالطالبُ يلقى شيخَه في لقاءات حلقته لا في لقاءاتٍ له
               * وحدَه: إن كتبتَ له أربعين وحلقتُه ثلاثون قُسّمت مادّتُه
               * على أربعين لقاءً لن تنعقد، فيخرج من الفصل وقد بقي عليه
               * رُبعُه — **ولا يُدرى لِمَ**، إذ الخطةُ صحيحةٌ في ذاتها
               * والحلقةُ صحيحةٌ في ذاتها، وإنّما افترقا.
               *
               * فتُعرَض هنا مقروءةً ليراها الشيخُ ويطمئنّ، ويُغيّرها من
               * خطة الحلقة إن أراد — هناك موضعُها، وهناك تُغيَّر لطلابها
               * جميعاً معاً.
               */
              if (_isStudentPlan)
                _adoptedFrame()
              else ...[
                Row(
                  children: [
                    Expanded(
                      child: _dateField('بداية الفصل', _startDate,
                          () => _pickDate(start: true)),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: _dateField('نهاية الفصل', _endDate,
                          () => _pickDate(start: false)),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                // عددُ اللقاءات ليس سؤالاً للدار: حلقةٌ تلقى طلابَها ثلاثين
                // مرّةً في الفصل وأخرى عشرين، وكلُّ شيخٍ أدرى بحلقته. فيُسأل
                // عنه هناك ويُقسَّم عليه هناك
                if (!_isInstitutePlan) ...[
                  _daysPicker(),
                  const SizedBox(height: 10),
                  TextField(
                    controller: _meetingsC,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    decoration: InputDecoration(
                      labelText: 'العدد الإجمالي للقاءات الفصل',
                      // **ومحسوبٌ لا مفروض**: يُملأ من الأيام والمدى،
                      // ويبقى لصاحب الخطة أن يُبدّله
                      helperText: _fits > 0
                          ? 'محسوبٌ من الأيام والمدّة — ولك تعديله'
                          : null,
                      prefixIcon: const Icon(Icons.event_repeat),
                      isDense: true,
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  _fitNote(),
                ],
              ],
              if (_perWeek != null) ...[
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: AppTheme.accentColor.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    'يلزمك $_perWeek لقاءً في الأسبوع لتُتمّ '
                    '$_totalMeetings لقاءً في مدّة الفصل — اختر أيامها '
                    'وأوقاتها في إعدادات الحلقة.',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              ],
              const SizedBox(height: 10),
              TextField(
                controller: _goalC,
                decoration: const InputDecoration(
                  labelText: 'الهدف العام (نصّاً)',
                  hintText: 'مثال: تخريج دفعة جديدة من الحفظة',
                  prefixIcon: Icon(Icons.flag_outlined),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 10),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('أهداف الفصل بالأجزاء:',
                    style: TextStyle(fontSize: 13)),
              ),
              const SizedBox(height: 6),
              Row(
                children: [
                  Expanded(child: _numField('حفظ (جزء)', _memPartsC)),
                  const SizedBox(width: 8),
                  Expanded(child: _numField('مراجعة (جزء)', _revPartsC)),
                ],
              ),
              // أهدافٌ وصفيّة قديمة تبقى للخطط الأسبوعية والشهرية.
              // ولا تُعرَض في التعديل: الخادم لا يستبدلها ما لم تُرسَل،
              // فعرضُها فارغةً يوهم أنها مُحيت.
              if (!_isEdit) ...[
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
                    // و«لقاءات» هنا سؤالُ العدد نفسُه بثوبٍ آخر — تُسأله
                    // الحلقةُ لا الدار
                    if (!_isInstitutePlan) ...[
                      const SizedBox(width: 8),
                      Expanded(child: _numField('لقاءات', _sessionsC)),
                    ],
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
              ],
              // جدولُ المسارات ليس سؤالاً للدار كذلك: مادّةُ الطالب
              // تُحسَب من موضعه هو وعلى لقاءات حلقته. والدارُ تضع الغاية
              // لا الطريق
              if (!_isInstitutePlan) ...[
                const Divider(height: 28),
                // **ويُطوى في خطة الحلقة دون الفردية.**
                //
                // فأكثرُ ما يُسأل عنه الشيخُ في خطة حلقته: متى الفصل،
                // وكم لقاءً، وكم جزءاً يُراد فيه. وأمّا ضبطُ المدى
                // والكمية والاختبارات فبابٌ يُفتَح عند الحاجة.
                // والفرديّةُ بخلافه: المسارُ فيها هو الخطةُ لا زيادةٌ
                // عليها، فلا معنى لطيِّ ما جاء صاحبُها لأجله.
                if (_isStudentPlan)
                  const Align(
                    alignment: Alignment.centerRight,
                    child: Text('جدول اللقاءات:',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                  )
                else
                  _tracksHeader(),
                if (_isStudentPlan || _tracksOpen)
                  const Align(
                    alignment: Alignment.centerRight,
                    child: Text(
                      'يُقسّم المادّة على اللقاءات ويضع الاختبارات، فيجد '
                      'الشيخ مادّة اليوم جاهزةً ويضع العلامة فقط.',
                      style: TextStyle(fontSize: 12),
                    ),
                  ),
                const SizedBox(height: 8),
                if (_isStudentPlan || _tracksOpen) ...[
                  _TrackEditor(
                    label: 'الحفظ',
                    icon: Icons.menu_book_outlined,
                    value: _memorize,
                    termMeetings: _totalMeetings,
                    onChanged: (t) => setState(() => _memorize = t),
                  ),
                  const SizedBox(height: 8),
                  _TrackEditor(
                    label: 'المراجعة',
                    icon: Icons.replay_outlined,
                    isReview: true,
                    value: _review,
                    termMeetings: _totalMeetings,
                    onChanged: (t) => setState(() => _review = t),
                  ),
                ],
              ],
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
                      : Text(_isEdit ? 'حفظ التعديل' : 'حفظ الخطة',
                          style: const TextStyle(fontSize: 16)),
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

  /// **إطارُ الفصل في الخطة الفردية — مقروءاً من خطة الحلقة.**
  ///
  /// ثلاثةٌ تُعرَض ولا تُكتَب: متى يبدأ، ومتى ينتهي، وكم لقاءً. وليست
  /// حجباً عن الشيخ بل صوناً من تناقضٍ لا يظهر إلّا بعد فوات الفصل —
  /// فمادّةُ الطالب تُقسَم على لقاءاتٍ يلقى شيخَه فيها، وهي لقاءاتُ
  /// حلقته لا لقاءاتٌ له وحدَه.
  Widget _adoptedFrame() {
    final has = _startDate != null && _endDate != null;
    final meetings = _totalMeetings;
    String at(DateTime d) => '${d.day}/${d.month}/${d.year}';

    if (!has && meetings == null) {
      // ولا يُقال «ثلاثةٌ من حلقته» ولا حدودَ وصلت.
      //
      // **ويُفرَّق بين عُذرَين**: أن تكون لحلقته خطةٌ فصليّةٌ ولم
      // تُختَر حلقتُها بعد، وأن لا تكون له خطةٌ أصلاً. ولو قيل
      // «اختر أعلاه» لمن لا خطةَ لحلقته لَبحث عمّا ليس هناك.
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: AppTheme.secondaryColor.withValues(alpha: 0.12),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          _termPlans.isEmpty
              ? 'ليس لحلقته خطةٌ فصليّة، ومنها تُؤخَذ حدودُ الفصل وعددُ '
                  'لقاءاته. ضَعْها في خطة الحلقة أوّلاً.'
              : 'اختر حلقتَها في «تخصّ حلقة» أعلاه لتُؤخَذ منها حدودُ '
                  'الفصل وعددُ لقاءاته.',
          style: const TextStyle(fontSize: 12),
        ),
      );
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppTheme.primaryColor.withValues(alpha: 0.07),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: AppTheme.primaryColor.withValues(alpha: 0.2),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              const Icon(Icons.lock_outline,
                  size: 15, color: AppTheme.primaryColor),
              const SizedBox(width: 6),
              Text(
                'من خطة حلقته',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.bold,
                  color: AppTheme.primaryColor,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (has)
            _frameLine(Icons.calendar_today,
                'الفصل: ${at(_startDate!)} — ${at(_endDate!)}'),
          // **وعددُ اللقاءات يُشتقّ من أيامه ومدّته، لا يُورَّث مجرّداً.**
          //
          // فلو وُرّث عدداً لا تعرف مدّةُ الفصل أيامَه لَوقع أحدُ أمرين:
          // جدولٌ يتجاوز نهايةَ الفصل بأسابيع، أو ينتهي قبلها فيبقى
          // الطالبُ بلا مقرَّر. وكلاهما يُقرأ «خطةً سبقت صاحبَها أو
          // تأخّرت عنه».
          //
          // وهو محسوبٌ لا مكتوب: حدودُ الفصل من حلقته، والأيامُ أمامه.
          if (_fits > 0) ...[
            const SizedBox(height: 4),
            _frameLine(Icons.event_repeat, 'لقاءات الفصل: $_fits'),
            const SizedBox(height: 4),
            _frameLine(Icons.calculate_outlined,
                'وعليها تُقسَم مادّتُه المطلوبة.'),
          ] else if (meetings != null) ...[
            const SizedBox(height: 4),
            _frameLine(Icons.event_repeat, 'لقاءات الفصل: $meetings'),
          ],
          const SizedBox(height: 6),
          Text(
            'حدودُ الفصل تُغيَّر من خطة الحلقة — هناك موضعُها، وهناك '
            'تُغيَّر لطلابها جميعاً معاً.',
            style: TextStyle(fontSize: 11, color: Colors.grey[600]),
          ),
          const Divider(height: 18),
          // **وأيامُه وحدَها تُخَصّ به**: قد تكون حلقتُه يومَ السبت
          // ويُراد لهذا الطالب ثلاثاءُ وخميس
          _daysPicker(),
          _fitNote(),
        ],
      ),
    );
  }

  Widget _frameLine(IconData icon, String text) => Row(
        children: [
          Icon(icon, size: 14, color: Colors.grey[600]),
          const SizedBox(width: 6),
          Expanded(
            child: Text(text, style: const TextStyle(fontSize: 12.5)),
          ),
        ],
      );

  /// **رأسُ «جدول اللقاءات» يُكبَس فيُفتَح** — في خطة الحلقة وحدها.
  ///
  /// ويحمل خلاصةَ ما تحته وهو مطويّ، فلا يُطوى على مجهول: من رأى
  /// «مضبوط» علم أنّ ثَمَّ ما يُنظَر فيه، ومن رأى «بلا جدول» علم أنّ
  /// شيخَ الحلقة يكتب الواجبَ بيده في الكشف — وكلاهما حالٌ صحيحة.
  Widget _tracksHeader() {
    final on = _memorize.enabled || _review.enabled;
    return InkWell(
      onTap: () => setState(() => _tracksOpen = !_tracksOpen),
      borderRadius: BorderRadius.circular(8),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            Icon(_tracksOpen ? Icons.expand_less : Icons.expand_more,
                size: 20, color: AppTheme.primaryColor),
            const SizedBox(width: 6),
            const Text('جدول اللقاءات',
                style: TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(width: 8),
            Text('(إعدادات متقدّمة)',
                style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            const Spacer(),
            if (!_tracksOpen)
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: (on ? AppTheme.successColor : Colors.grey)
                      .withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  on ? 'مضبوط' : 'بلا جدول',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.bold,
                    color: on ? AppTheme.successColor : Colors.grey[700],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  /// **أيامُ الحلقة المختارة** — تُقرأ من قائمة حلقاته.
  ///
  /// ولا تُكتَب في الخطة: هي الافتراضُ الذي يُعرَض ما لم يُخصّ صاحبُ
  /// الخطة طالبَه بأيامٍ غيرِها. وتتبدّل بتبدّل الحلقة المختارة.
  void _readGroupDays() {
    final groups = widget.studentGroups ?? const [];
    final g = groups.firstWhere(
      (x) => '${x['id']}' == _studentGroupId,
      orElse: () =>
          groups.length == 1 ? groups.first : const <String, dynamic>{},
    );
    _groupDays = kWeekDayKeys
        .where(normaliseDays(g['days'] is List ? g['days'] as List : const [])
            .contains)
        .toList();
  }

  /// **اختيارُ أيام اللقاءات** — وفارغةً تُقرأ أيامُ الحلقة.
  ///
  /// وكان التطبيقُ يقول لصاحب الخطة: «اختر أيامها وأوقاتها في إعدادات
  /// الحلقة»، فلا سبيلَ لطالبٍ أن تكون خطّتُه على غير أيام حلقته.
  Widget _daysPicker() {
    // **وخلوُّها يعني «أيامَ حلقتي» لا «لا أيامَ لي»** — ويُقال صريحاً،
    // وإلّا قرأ صاحبُ الخطة شاراتٍ كلَّها مُطفأةً فظنّ جدولَه بلا أيام
    final inherited = _days.isEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(Icons.today_outlined,
                size: 18, color: Theme.of(context).hintColor),
            const SizedBox(width: 8),
            const Text('أيام اللقاءات',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
            const Spacer(),
            // ومن بدّلها ثمّ أراد أيامَ حلقته يرجع إليها بكبسة
            if (_days.isNotEmpty && _groupDays.isNotEmpty)
              TextButton(
                onPressed: () => setState(() => _days = {}),
                child: const Text('أيام الحلقة', style: TextStyle(fontSize: 12)),
              ),
          ],
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final key in kWeekDayKeys)
              FilterChip(
                label: Text(AppConstants.dayNames[key] ?? key,
                    style: const TextStyle(fontSize: 12)),
                selected: _effectiveDays.contains(key),
                onSelected: (on) => setState(() {
                  // أوّلُ كبسةٍ تُثبّت أيامَ الحلقة ثمّ تُعدّلها: ولولا
                  // ذلك لَبدأ الاختيارُ من فراغٍ فذهبت أيامُه كلُّها
                  if (_days.isEmpty) _days = _groupDays.toSet();
                  if (on) {
                    _days.add(key);
                  } else {
                    _days.remove(key);
                  }
                }),
              ),
          ],
        ),
        if (inherited)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              _groupDays.isNotEmpty
                  ? 'هذه أيامُ الحلقة — اكبس يوماً لتُخصّ هذه الخطةَ بأيامها'
                  : 'تتبع أيامَ الحلقة من إعداداتها — اكبس يوماً لتُخصّها '
                      'بأيامٍ غيرها',
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
            ),
          ),
      ],
    );
  }

  /// **ما يسعه الفصلُ، ومتى أوّلُ لقاءٍ وآخرُه** — يُرى قبل الحفظ.
  ///
  /// فعددُ اللقاءات كان يُورَّث مجرّداً لا يعرف مدّةَ الفصل ولا أيامَه،
  /// فيقع أحدُ أمرين: جدولٌ يتجاوز نهايةَ الفصل بأسابيع، أو ينتهي قبلها
  /// فيبقى الطالبُ بلا مقرَّر. وكلاهما يُقرأ «خطةً سبقت صاحبَها أو
  /// تأخّرت عنه».
  Widget _fitNote() {
    final fits = _fits;
    if (fits == 0) return const SizedBox.shrink();
    final at = _bounds;
    final asked = _totalMeetings;
    // **ولا يُنبَّه على عددٍ لا يُرسَل.** فالفرديّةُ تُرسل المحسوبَ لا
    // المكتوب، فلو نُبِّه على ما وُرِث من الأمّ لَقيل لصاحبها «زاد ما
    // كتبتَ» وهو لم يكتب شيئاً، وما وُرِث غيرُ مُرسَل أصلاً
    final over = !_isStudentPlan && asked != null && asked > fits;
    String day(DateTime d) => AppConstants.dayNames[weekDayKey(d)] ?? '';
    String ymd(DateTime d) => '${d.day}/${d.month}';
    final fitsLabel = arabicCount(
      fits,
      one: 'لقاءً واحداً',
      two: 'لقاءين',
      few: 'لقاءات',
      many: 'لقاءً',
    );
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: (over ? Colors.orange : AppTheme.accentColor)
              .withValues(alpha: 0.12),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (at.length == 2)
              Text(
                'يسع الفصلُ $fitsLabel — '
                'أوّلُها ${day(at.first)} ${ymd(at.first)} '
                'وآخرُها ${day(at.last)} ${ymd(at.last)}',
                style: const TextStyle(fontSize: 12),
              ),
            if (over) ...[
              const SizedBox(height: 4),
              Text(
                'وكتبتَ $asked — فما زاد لا موضعَ له في التقويم',
                style: const TextStyle(
                    fontSize: 12, fontWeight: FontWeight.bold),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _dateField(String label, DateTime? value, VoidCallback onTap) =>
      InkWell(
        onTap: onTap,
        child: InputDecorator(
          decoration: InputDecoration(
            labelText: label,
            isDense: true,
            prefixIcon: const Icon(Icons.calendar_today, size: 18),
          ),
          child: Text(
            value == null
                ? 'اختر'
                : '${value.day}/${value.month}/${value.year}',
            style: const TextStyle(fontSize: 13),
          ),
        ),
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

  /// عدد لقاءات الفصل من الإطار الزمني — عليه تُقسَم الكمية في النمط
  /// الكمّي، فيُمرَّر إلى المعاينة لتُري ما سيقع فعلاً
  final int? termMeetings;

  /// أمسارُ مراجعةٍ هو؟ — للمراجعة وحدها سؤالُ الدوران على المحفوظ
  final bool isReview;

  const _TrackEditor({
    required this.label,
    required this.icon,
    required this.value,
    required this.onChanged,
    this.isReview = false,
    this.termMeetings,
  });

  @override
  State<_TrackEditor> createState() => _TrackEditorState();
}

class _TrackEditorState extends State<_TrackEditor> {
  final _fromC = TextEditingController();
  final _toC = TextEditingController();
  final _meetingsC = TextEditingController();
  final _amountC = TextEditingController();
  List<PlanItem>? _preview;
  bool _previewing = false;

  /// أسماءُ السور — تُجلَب عند الحاجة إليها لا عند فتح كلّ استمارة
  List<Map<String, dynamic>> _surahs = const [];

  /// **سُلَّمُ الكميات المعروضة** — والسقفُ يُشتقّ منه لا يُكتَب.
  ///
  /// فالمراجعُ يسرد الجزءَ في لقاء، والحافظُ لا يحفظ خمساً فما فوق.
  ///
  /// **ومنه يُؤخَذ السقفُ الذي يُرسَل إلى الخادم** ليبحث تحته: ولو
  /// كُتب السقفُ في موضعٍ والقائمةُ في آخر لَافترقا يوماً، فاقتُرحت
  /// كميةٌ لا يُعرَض لها خيار — فتُكتَب في الخطة **ولا يرى الشيخُ
  /// شيئاً مختاراً ولا يدري لِمَ**.
  List<double> get _ladder => widget.isReview
      ? const [
          0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5,
          5.0, 6.0, 8.0, 10.0, 15.0, 20.0
        ]
      : const [0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5, 5.0];

  /// **الكميةُ المحسوبة** — من المدى ولقاءاتِ الفصل والاختبارات.
  ///
  /// وتُملأ في الحقل ما لم يختر الشيخُ غيرَها. فإن اختار، بقي اختيارُه
  /// ولم تُزحزحه: هو أدرى بحلقته، والحسابُ اقتراحٌ لا إلزام.
  /// **ويُحفَظ معها عددُ اللقاءات الذي حُسبت عليه.**
  ///
  /// فلو قُرئ العددُ الحاضرُ عند العرض لَاجتمع في السطر الواحد رقمان
  /// من عهدين: «يلزمه كذا» من الردّ القديم، و«أي كذا فوق الفصل»
  /// مطروحاً من العدد الجديد — في الذبذبة التي بين تبدُّل العدد
  /// ووصولِ الردّ.
  ({double pace, int meetingsNeeded, bool fits, int term})? _computed;

  /// أمسَّ الشيخُ الكميةَ بيده؟ — فلا تُملأ عليه بعدها
  bool _paceTouched = false;

  /// مؤقّتُ الحساب: الحقولُ نصٌّ يُكتَب حرفاً حرفاً، فلا يُسأل الخادمُ
  /// مع كلِّ حرف
  Timer? _paceDebounce;

  /// **رقمُ الطلب** — وإلغاءُ المؤقّت لا يُلغي طلباً انطلق.
  ///
  /// فمن بدّل المدى ثمّ بدّل الاختبارات انطلق طلبان، وقد يسبق الأوّلُ
  /// الثاني في العودة لتعثّرِ شبكة — **فيغلب الأقدمُ الأحدثَ** ويُكتب
  /// في الخطة حسابٌ لمدىً لم يعد قائماً. فلا يُقبَل إلّا ردُّ آخرِ
  /// طلبٍ أُرسل.
  int _paceSeq = 0;

  @override
  void initState() {
    super.initState();
    _fromC.text = widget.value.from?.toString() ?? '';
    _toC.text = widget.value.to?.toString() ?? '';
    _meetingsC.text = widget.value.meetings?.toString() ?? '';
    _amountC.text = widget.value.amount?.toString() ?? '';
    if (widget.value.unit == 'surah') {
      WidgetsBinding.instance.addPostFrameCallback((_) => _loadSurahs());
    }
    // وخطّةٌ محفوظةٌ كميتُها مكتوبة: لا تُزحزَح، وإنّما يُعرَض الحسابُ
    // إلى جانبها ليرى الشيخُ أَيسعُ فصلَه أم لا
    _paceTouched = widget.value.from != null && widget.value.to != null;
    WidgetsBinding.instance.addPostFrameCallback((_) => _recomputePace());
  }

  /// **ولقاءاتُ الفصل تأتي من فوق، فلا يُنبّه إليها حقلٌ ههنا.**
  ///
  /// وهي أحدُ ثلاثةٍ يقوم عليها الحساب. وكان لا يُعاد إلّا من حقول هذا
  /// المحرِّر، فمن كتب المدى والاختبارات ثمّ عاد إلى عدد لقاءات الفصل
  /// — **وهو ترتيبٌ طبيعيّ** — بقي الحسابُ و«يسع/لا يسع» على العدد
  /// القديم. وهو العددُ الذي قام هذا الحسابُ كلُّه ليقيس عليه.
  @override
  void didUpdateWidget(covariant _TrackEditor old) {
    super.didUpdateWidget(old);
    if (old.termMeetings != widget.termMeetings) _recomputePace();
  }

  /// والمزوّدُ يحفظها بعد أوّل طلب، فلا تُسأل الشبكةُ مرّتين
  Future<void> _loadSurahs() async {
    if (_surahs.isNotEmpty) return;
    final list = await context.read<StudyPlanProvider>().fetchSurahs();
    if (!mounted || list.isEmpty) return;
    setState(() => _surahs = list);
  }

  @override
  void dispose() {
    _paceDebounce?.cancel();
    for (final c in [_fromC, _toC, _meetingsC, _amountC]) {
      c.dispose();
    }
    super.dispose();
  }

  /// يُعاد الحسابُ كلّما تبدّل ما يقوم عليه: المدى، أو الاختبارات، أو
  /// لقاءاتُ الفصل.
  void _recomputePace() {
    final t = _current;
    if (t.isQuantity || !t.enabled) return;
    final from = t.from;
    final to = t.to;
    final meetings = widget.termMeetings ?? t.meetings;
    if (from == null || to == null || meetings == null || meetings < 1) {
      if (_computed != null) setState(() => _computed = null);
      return;
    }
    _paceDebounce?.cancel();
    final seq = ++_paceSeq;
    _paceDebounce = Timer(const Duration(milliseconds: 450), () async {
      if (!mounted) return;
      final got = await context.read<StudyPlanProvider>().suggestPace(
            unit: t.unit,
            from: from,
            to: to,
            testsPerPart: t.testsPerPart,
            meetings: meetings,
            allowed: _ladder,
          );
      // ردٌّ سبقه ما هو أحدثُ منه يُطرَح
      if (!mounted || got == null || seq != _paceSeq) return;
      setState(() => _computed = (
            pace: got.pace,
            meetingsNeeded: got.meetingsNeeded,
            fits: got.fits,
            term: meetings,
          ));
      // ولا يُملأ على الشيخ ما مسّه بيده.
      //
      // **ويُبَثُّ بـ`_emit` لا بـ`onChanged` رأساً**: فيها تُمحى
      // المعاينةُ المعروضة. وكانت تُبَثّ رأساً فتبقى معاينةٌ محسوبةٌ
      // على كميةٍ سالفة إلى جانب كميةٍ تبدّلت — فيرى الشيخُ جدولاً
      // ليس جدولَ ما بين يديه.
      if (!_paceTouched && got.pace != _current.pagesPerMeeting) {
        _emit(_current.copyWith(pagesPerMeeting: got.pace));
      }
    });
  }

  /// **النزولُ بالأجزاء — خانةٌ تُعلَّم، لا حكمٌ يُستنبَط.**
  ///
  /// كان الاتجاهُ يُقاس من محفوظ الطالب: فمن حفظ ٣٠ و٢٩ يُعَدّ نازلاً،
  /// فتُقلَب خطّتُه [٥٢٢-٥٦١] إلى ٥٤٢→٥٦١ ثمّ ٥٢٢→٥٤١ **شاء الشيخُ أم
  /// أبى**. وقال صاحبُ الدار: «أحياناً حتى لو كان الطالبُ تنازليّاً
  /// يريد منه الشيخُ أن يحفظ جزء ٢٧ ثمّ ٢٨ وليس العكس».
  ///
  /// **والمدى يُكتَب صاعداً في الحالين** — من الأدنى إلى الأعلى — ولا
  /// يُكلَّف الشيخُ أن يعكسه. وإنّما تُبدّل هذه الخانةُ ترتيبَ الزيارة.
  Widget _descendBox(PlanTrack t) {
    final desc = t.direction == 'desc';
    final color = desc ? AppTheme.primaryColor : Colors.grey;
    return Container(
      decoration: BoxDecoration(
        color: color.withValues(alpha: desc ? 0.07 : 0.04),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withValues(alpha: 0.25)),
      ),
      child: CheckboxListTile(
        value: desc,
        dense: true,
        controlAffinity: ListTileControlAffinity.leading,
        contentPadding: const EdgeInsets.symmetric(horizontal: 8),
        onChanged: (v) => _emit(
          _current.copyWith(direction: v == true ? 'desc' : 'asc'),
        ),
        title: const Text('النزول بالأجزاء',
            style: TextStyle(fontSize: 13, fontWeight: FontWeight.bold)),
        subtitle: Text(
          desc
              ? 'يبدأ بأعلى الأجزاء فيُتِمُّه، ثمّ ينزل إلى ما دونه — '
                  'وداخلَ كلِّ جزءٍ يصعد. والمدى يبقى مكتوباً كما هو.'
              : 'يُسمَّع المدى صاعداً من أوّله إلى آخره.',
          style: TextStyle(fontSize: 11, color: Colors.grey[700], height: 1.5),
        ),
      ),
    );
  }

  /// نجمع ما في الحقول مع ما في الحالة — الحقول نصٌّ حرّ لا يمرّ بـsetState.
  ///
  /// **ولا يُبنى `PlanTrack` ههنا حقلاً حقلاً.** كان يُبنى فنُسيت فيه
  /// ثلاثة — الاتجاهُ والدورانُ ومكيالُ القسمة — وهو يُبنى مع كلِّ حرفٍ
  /// يُكتَب في أيّ رقم، فكانت تسقط إلى أصلها كلّما لمسَ الشيخُ رقماً.
  /// فصار في `PlanTrack.withNumbers`: موضعٌ واحدٌ مُختبَر، ومن زاد
  /// حقلاً زاده فيه مرّةً لا في كلِّ شاشة.
  PlanTrack get _current => widget.value.withNumbers(
        from: int.tryParse(_fromC.text.trim()),
        to: int.tryParse(_toC.text.trim()),
        meetings: int.tryParse(_meetingsC.text.trim()),
        amount: int.tryParse(_amountC.text.trim()),
      );

  void _emit(PlanTrack t) {
    setState(() => _preview = null);
    widget.onChanged(t);
  }

  Future<void> _showPreview() async {
    final t = _current;
    if (t.isQuantity) {
      // و«كلُّ محفوظه» لا كميةَ لها تُكتب — تُحسَب لكل طالبٍ عند الإسناد
      if (!t.followsStudent && (t.amount == null || t.amount! < 1)) {
        showAppSnackBar(context, 'حدّد كمية الفصل', isError: true);
        return;
      }
      if ((widget.termMeetings ?? t.meetings ?? 0) < 1) {
        showAppSnackBar(context, 'حدّد عدد لقاءات الفصل أولاً', isError: true);
        return;
      }
    } else if (t.from == null || t.to == null) {
      showAppSnackBar(context, 'حدّد المادّة من وإلى', isError: true);
      return;
    }
    setState(() => _previewing = true);
    final provider = context.read<StudyPlanProvider>();
    final items = await provider.previewSchedule(t,
        meetings: widget.termMeetings ?? t.meetings);
    if (!mounted) return;
    setState(() {
      _previewing = false;
      _preview = items;
    });
    if (items == null) {
      showAppSnackBar(context, provider.error ?? 'تعذّر التوليد', isError: true);
    }
  }

  /// **منتقي السورة باسمها** — «من الملك» لا «من ٦٧».
  ///
  /// والأسماءُ من الخادم (`fetchSurahs`) لا تُكتَب في التطبيق: جدولٌ من
  /// مئةٍ وأربع عشرة يُكتب مرّتين يفترقان يوماً ولا يُدرى أيُّهما
  /// الصواب.
  ///
  /// **وإن تعذّر جلبُها رجع الحقلُ رقماً يُكتَب**: من لا شبكةَ عنده
  /// يكتب «٦٧» ويمضي — والخادمُ يفهمها — ولا يُحبَس عن وضع خطةٍ
  /// لأنّ قائمةَ أسماءٍ لم تصل.
  /// **بيانُ الكمية المحسوبة** — ولِمَ هي كذلك.
  ///
  /// ولا يُكتفى برقمٍ يُملأ في الحقل صامتاً: الشيخُ يرى «صفحة» فلا
  /// يدري أهي اختيارُه أم حسابُ الآلة، ولا يدري أتسع فصلَه أم تفيض.
  /// فيُقال له الأمران: كم يلزم من لقاء، وأيسعُه فصلُه.
  Widget _paceNote(
      ({double pace, int meetingsNeeded, bool fits, int term}) c, PlanTrack t) {
    // والفرقُ يُطرَح من العدد الذي حُسب عليه، لا من العدد الحاضر
    final over = c.fits ? null : (c.meetingsNeeded - c.term);
    final color = c.fits ? AppTheme.primaryColor : AppTheme.errorColor;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.09),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withValues(alpha: 0.25)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(c.fits ? Icons.calculate_outlined : Icons.warning_amber,
                  size: 15, color: color),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  c.fits
                      ? 'يُتِمُّ الطالبُ المدى في ${c.meetingsNeeded} لقاءً '
                          'بـ${planAmountLabel(c.pace)} في اللقاء'
                      : 'لا يسع الفصلَ: يلزمه ${c.meetingsNeeded} لقاءً '
                          'بأوسع كميةٍ — أي $over فوق لقاءات الفصل',
                  style: TextStyle(
                      fontSize: 12, fontWeight: FontWeight.bold, color: color),
                ),
              ),
            ],
          ),
          if (!c.fits) ...[
            const SizedBox(height: 4),
            Text(
              'قصِّر المدى، أو زِد لقاءات الفصل في خطة الحلقة، أو '
              'أَنقِص الاختبارات — فهي لقاءاتٌ أيضاً.',
              style: TextStyle(fontSize: 11, color: Colors.grey[700]),
            ),
          ] else if (_paceTouched && t.pagesPerMeeting != c.pace) ...[
            const SizedBox(height: 4),
            Text(
              'والمختارُ الآن ${planAmountLabel(t.pagesPerMeeting)} — '
              'وهو اختيارُك، لا يُبدَّل.',
              style: TextStyle(fontSize: 11, color: Colors.grey[700]),
            ),
          ],
        ],
      ),
    );
  }

  Widget _surahField(String label, TextEditingController c) {
    if (_surahs.isEmpty) {
      return _num('$label (رقمها)', c);
    }
    final now = int.tryParse(c.text.trim());
    int numOf(Map<String, dynamic> x) => (x['number'] as num).toInt();
    final known = now != null && _surahs.any((x) => numOf(x) == now);
    return DropdownButtonFormField<int>(
      value: known ? now : null,
      isExpanded: true,
      decoration: InputDecoration(labelText: label, isDense: true),
      items: _surahs
          .map((x) => DropdownMenuItem(
                value: numOf(x),
                child: Text('${numOf(x)}. ${x['name']}',
                    overflow: TextOverflow.ellipsis),
              ))
          .toList(),
      onChanged: (v) {
        c.text = v == null ? '' : '$v';
        _emit(_current);
        _recomputePace();
      },
    );
  }

  Widget _num(String label, TextEditingController c) => TextField(
        controller: c,
        keyboardType: TextInputType.number,
        textAlign: TextAlign.center,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        decoration: InputDecoration(labelText: label, isDense: true),
        onChanged: (_) {
          _emit(_current);
          _recomputePace();
        },
      );

  @override
  Widget build(BuildContext context) {
    final t = widget.value;
    /// «من موضعه»: نقطةُ البداية تختلف باختلاف الطلاب، فلا تُكتب هنا.
    ///
    /// وكان حقلُ «يبدأ من» يبقى ظاهراً في هذه الحال كأنّه مطلوب،
    /// **والخادمُ لا يقرؤه البتّة** (`firstPageFor` تعود من موضع الطالب
    /// قبل أن تنظر إليه). فيملؤه الشيخ ويظنّ أنه فعل شيئاً.
    final fromStudent = t.startFrom == 'student';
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
              /**
               * **ولا يُسأل عن النمط.**
               *
               * كان يُبدَّل بين «بالمدى» و«بالكمية»، وهو سؤالٌ عن
               * **آليّةٍ** لا عن **مقصد**: الشيخُ يعرف ما يريد أن
               * يحفظ حلقتُه، ولا يعنيه أيُّهما يتكيّف. فصار المدى هو
               * الأصل، والكميةُ في اللقاء تُحسَب من المدى ولقاءاتِ
               * الفصل فتُملأ له.
               *
               * **ويبقى الكمّيُّ لمن حُفظ عليه** ولا يُقلَب قسراً:
               * الكمّيّةُ لا مدى `to` لها يُقرأ، فقلبُها إلى المدى
               * يُفرغ جدولَ خطّةٍ قائمة.
               */
              if (t.isQuantity) ...[
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: AppTheme.secondaryColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: const Text(
                    'هذه خطةٌ كُتبت بالنمط الكمّيّ: الكميةُ تُقسَم على '
                    'لقاءات الفصل، ولا اختباراتِ فيها. وتبقى كما هي — '
                    'والخططُ الجديدة تُكتب بالمدى.',
                    style: TextStyle(fontSize: 12),
                  ),
                ),
                const SizedBox(height: 10),
              ],

              /**
               * نقطةُ البداية — **فوق الطيّ لا تحته.**
               *
               * وكانت في آخر البطاقة بعد الحقول كلِّها، فلا يبلغها من لم
               * يُمرّر إليها. والسؤالُ الذي تجيب عنه أوّلُ ما يسأله شيخٌ
               * عن حلقةٍ فيها متقدّمٌ ومبتدئ: «ليس كلُّ الطلاب من صفحةٍ
               * واحدة». فصارت قبلَ الحقول التي يُغيّر معناها.
               */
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
                onSelectionChanged: (s) {
                  final perStudent = s.first == 'student';
                  // **ويُمحى الرقمُ لا يُخفى وحده.**
                  //
                  // أخفيتُ الحقلَ أمس وأبقيتُ قيمتَه، فبقي رقمٌ كُتب في
                  // جلسةٍ سابقة يُبنى عليه الجدولُ والمعاينة — لا يراه
                  // صاحبُه ولا يستطيع تغييره. وحقلٌ مخفيٌّ عاملٌ أسوأُ
                  // من حقلٍ ظاهرٍ مُهمَل.
                  if (perStudent) _fromC.clear();
                  _emit(_current.copyWith(startFrom: s.first));
                  // و`clear` لا تُوقظ `onChanged`، فيبقى بيانُ الكمية
                  // محسوباً على مدىً مُحي من الحقول
                  _recomputePace();
                },
              ),
              const SizedBox(height: 6),
              Align(
                alignment: Alignment.centerRight,
                child: Text(
                  fromStudent
                      ? 'يستأنف كلُّ طالبٍ من موضعه هو — فلا نقطةَ بدايةٍ '
                          'واحدة تُكتب هنا.'
                      : 'يبدأ الطلاب كلُّهم من النقطة المكتوبة أدناه.',
                  style: const TextStyle(fontSize: 12),
                ),
              ),
              // ودورانُ المراجعة: للمراجعة وحدها، وحين تبدأ من موضع
              // الطالب — فوعاؤها حينئذٍ محفوظُه، وقد ينفد قبل آخر الفصل
              if (widget.isReview && fromStudent) ...[
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  title: const Text('تدور المراجعة على محفوظه',
                      style: TextStyle(fontSize: 13)),
                  subtitle: Text(
                    t.cycle
                        ? 'إن أتمّ محفوظَه قبل آخر الفصل استأنفه من أوّله.'
                        : 'يقف عند آخر محفوظه ثم لا مقرَّر — ولمن أراد '
                            'صفحاتٍ بعينها قصّر فيها: اختر «من نقطة الخطة» '
                            'واكتب مداها.',
                    style: const TextStyle(fontSize: 11),
                  ),
                  value: t.cycle,
                  onChanged: (v) => _emit(_current.copyWith(cycle: v)),
                ),
                const SizedBox(height: 4),
              ],
              const SizedBox(height: 10),

              _descendBox(t),
              const SizedBox(height: 10),
              if (t.isQuantity) ...[
                if (t.followsStudent)
                  // «كلُّ محفوظه»: لا كميةَ تُكتب — تُحسَب لكلٍّ من محفوظه
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppTheme.primaryColor.withValues(alpha: 0.07),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: const Text(
                      'تُقسَم أجزاؤه المحفوظة كلُّها على لقاءات الفصل. '
                      'فمن حفظ عشرة راجع عشرة، ومن صار له اثنا عشر راجع '
                      'اثني عشر — بلا أن تُعدّل الخطة في كل فصل.',
                      style: TextStyle(fontSize: 12),
                    ),
                  )
                else if (fromStudent)
                  _num('كمية الفصل', _amountC)
                else ...[
                  // وحدةُ نقطة البداية — بها يُفهم «يبدأ من ٢»: أهو الجزء
                  // الثاني أم الصفحة الثانية؟
                  //
                  // **والسورةُ فيها كالمدى سواء.** وكانت ناقصةً منها،
                  // والوحدةُ والنمطُ حقلان مستقلّان: فمن اختار السورةَ
                  // في نمط المدى ثمّ قلَب النمطَ إلى الكمية وجدَ
                  // مُبدِّلاً لا يُظهر المختارَ فيه — إذ ليس من خياراته
                  // — فأيَّ الزرّين كبسَ ذهبت سورتُه إلى صفحةٍ أو جزء
                  // **بلا أن يُقال له إنّ اختيارَه طُرح**.
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'page', label: Text('يبدأ بصفحة')),
                      ButtonSegment(value: 'part', label: Text('يبدأ بجزء')),
                      ButtonSegment(value: 'surah', label: Text('يبدأ بسورة')),
                    ],
                    selected: {t.unit},
                    onSelectionChanged: (s) {
                      _fromC.clear();
                      _emit(_current.copyWith(unit: s.first));
                      if (s.first == 'surah') _loadSurahs();
                    },
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: t.unit == 'surah'
                            ? _surahField('يبدأ من سورة', _fromC)
                            : _num('يبدأ من ${t.unitLabel}', _fromC),
                      ),
                      const SizedBox(width: 8),
                      Expanded(child: _num('كمية الفصل', _amountC)),
                    ],
                  ),
                ],
                const SizedBox(height: 8),
                SegmentedButton<String>(
                  segments: [
                    const ButtonSegment(value: 'part', label: Text('أجزاء')),
                    const ButtonSegment(value: 'page', label: Text('صفحات')),
                    // وللمراجعة وحدها: «كلُّ محفوظه» — والحفظُ فيما لم
                    // يحفظ، فلا معنى لها فيه
                    if (widget.isReview)
                      const ButtonSegment(
                          value: 'memorized', label: Text('كل محفوظه')),
                  ],
                  selected: {t.amountUnit},
                  onSelectionChanged: (s) =>
                      _emit(_current.copyWith(amountUnit: s.first)),
                ),
                if (widget.termMeetings != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text(
                      'تُقسَم على ${widget.termMeetings} لقاءً من الإطار '
                      'الزمني أعلاه.',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),

                const SizedBox(height: 12),
                // مكيالُ القسمة حين تفيض اللقاءاتُ عن المادّة.
                //
                // فخمسون لقاءً لأربعين صفحةً: إمّا عشرةُ لقاءاتٍ بلا
                // مقرَّر، وإمّا تُفتَّت الصفحاتُ آياتٍ فلا يبقى لقاءٌ
                // فارغ. والاختيارُ للشيخ: حلقةُ الصغار تُقسَّم بالآيات،
                // وحلقةُ الكبار تُترك بالصفحات.
                const Align(
                  alignment: Alignment.centerRight,
                  child: Text('إن زادت اللقاءات على المادّة:',
                      style: TextStyle(
                          fontSize: 12, fontWeight: FontWeight.bold)),
                ),
                const SizedBox(height: 6),
                // والنصفُ وسطٌ بين طرفين: الصفحةُ تُخلي اللقاءات،
                // والآيةُ مكيالٌ لا يراه الطالبُ في مصحفه بحدٍّ ظاهر
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(
                        value: 'page', label: Text('لقاءات بلا مقرَّر')),
                    ButtonSegment(value: 'half', label: Text('نصفُ صفحة')),
                    ButtonSegment(value: 'ayah', label: Text('تُقسَم آيات')),
                  ],
                  selected: {t.splitBy},
                  onSelectionChanged: (s) =>
                      _emit(_current.copyWith(splitBy: s.first)),
                ),
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerRight,
                  child: Text(
                    switch (t.splitBy) {
                      'ayah' => 'تُفتَّت الصفحةُ آياتٍ فيكون لكل لقاءٍ '
                          'مقرَّر — «ص٥٤٢ المجادلة ١–٦».',
                      'half' => 'تُقسَم الصفحةُ نصفين بأسطرها هي — «نصف '
                          'صفحة ٣٤٢ (الأعلى)». وهو أقلُّ ما يُطلَب من '
                          'مبتدئ، ويراه في مصحفه.',
                      _ => 'الصفحةُ أصغرُ ما يُقسَم، فما فاض من اللقاءات '
                          'يبقى بلا مقرَّر — مبثوثاً بينها لا في آخرها.',
                    },
                    style: const TextStyle(fontSize: 12),
                  ),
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
                  label: const Text('معاينة التوزيع'),
                ),
                if (_preview != null) _previewBox(_preview!),
              ] else ...[
              // **والسورةُ لسانُ أهل الدار**: «من الملك إلى الناس» يقولها
              // الشيخُ ويفهمها الطالب، و«من ٥٦٢ إلى ٦٠٤» لا يقولها أحد.
              // والخادمُ يُترجمها إلى صفحاتٍ في موضعٍ واحد
              SegmentedButton<String>(
                segments: const [
                  ButtonSegment(value: 'page', label: Text('بالصفحة')),
                  ButtonSegment(value: 'part', label: Text('بالجزء')),
                  ButtonSegment(value: 'surah', label: Text('بالسورة')),
                ],
                selected: {t.unit},
                onSelectionChanged: (s) {
                  // تبديل الوحدة يُفرغ المدى: «٢١» جزءاً غير «٢١» صفحة،
                  // وتركُه يُنشئ مدىً لا يقصده أحد
                  _fromC.clear();
                  _toC.clear();
                  // ويُمحى المدى وحدَه: كان ههنا بناءٌ صريحٌ يُسقط معه
                  // مكيالَ القسمة والكميةَ ووحدتَها إلى أصلها. و`withNumbers`
                  // تمحو الأرقامَ وتحفظ ما سواها بحكم الموضع
                  _emit(t
                      .withNumbers(
                        from: null,
                        to: null,
                        meetings: t.meetings,
                        amount: t.amount,
                      )
                      .copyWith(unit: s.first));
                  // و`clear` لا تُوقظ `onChanged`، فيبقى بيانُ الكمية
                  // محسوباً على مدىً مُحي من الحقول — وبمكيالٍ غيرِ
                  // مكياله
                  _recomputePace();
                  if (s.first == 'surah') _loadSurahs();
                },
              ),
              const SizedBox(height: 10),
              // ونهايةُ المدى تبقى في الحالين: «من موضعه» تُبدّل نقطةَ
              // البداية وحدها، وسقفُ الخطة سقفٌ للجميع
              if (fromStudent)
                (t.unit == 'surah'
                    ? _surahField('إلى سورة', _toC)
                    : _num('إلى ${t.unitLabel}', _toC))
              else
                Row(
                  children: [
                    Expanded(
                      child: t.unit == 'surah'
                          ? _surahField('من سورة', _fromC)
                          : _num('من ${t.unitLabel}', _fromC),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: t.unit == 'surah'
                          ? _surahField('إلى سورة', _toC)
                          : _num('إلى ${t.unitLabel}', _toC),
                    ),
                  ],
                ),
              const SizedBox(height: 12),
              const Align(
                alignment: Alignment.centerRight,
                child: Text('الجديد في كل لقاء (صفحات):',
                    style: TextStyle(fontSize: 13)),
              ),
              const SizedBox(height: 4),
              if (_computed != null) ...[
                _paceNote(_computed!, t),
                const SizedBox(height: 6),
              ],
              // النصفُ أوّلُ الخيارات: أقلُّ ما يُطلَب من مبتدئ، ودونَه
              // ثلثُ صفحةٍ لا يراه الطالبُ في مصحفه ولا يُقال في الدرس.
              //
              // **وسُلَّمُ المراجعةِ يبلغ العشرين، والحفظُ يقف عند
              // الخمس**: المراجعُ يسرد الجزءَ في لقاء، والحافظُ لا
              // يحفظ خمساً فما فوق. وكان السُّلَّمان واحداً يقف عند
              // الخمس — وسقفُ الخادم عشرون منذ أوّل يوم، فكان الشيخُ
              // لا يبلغ ما يقبله.
              Wrap(
                spacing: 8,
                children: _ladder
                    .map((n) => ChoiceChip(
                          label: Text(planAmountLabel(n)),
                          selected: t.pagesPerMeeting == n,
                          onSelected: (_) {
                            // مسَّها بيده، فلا تُملأ عليه بعدها.
                            // وفي `setState` صريحاً: كانت تتّكل على أنّ
                            // الأبَ يُعيد البناءَ من `_emit` — وهو
                            // اتّكالٌ مستورٌ يسقط إن تبدّل الأب
                            setState(() => _paceTouched = true);
                            _emit(t.copyWith(pagesPerMeeting: n));
                          },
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
                        // **يُسأل بلسان الشيخ لا بلسان المخزون.** فهو
                        // يقول «اختبارٌ كلَّ خمس صفحات»، والمخزونُ عددُ
                        // الاختبارات في الجزء — والجزءُ عشرون صفحة،
                        // فأربعةٌ هي كلَّ خمس. وكان يُعرَض «٢» و«٤»
                        // مجرَّدَين لا يُدرى ممّاذا هما.
                        const Text('الاختبارات',
                            style: TextStyle(fontSize: 13)),
                        Wrap(
                          spacing: 6,
                          children: const [
                            (0, 'بلا'),
                            (4, 'كل ٥ صفحات'),
                            (2, 'كل ١٠'),
                            (1, 'كل جزء'),
                          ]
                              .map((o) => ChoiceChip(
                                    label: Text(o.$2),
                                    selected: t.testsPerPart == o.$1,
                                    onSelected: (_) {
                                      _emit(t.copyWith(testsPerPart: o.$1));
                                      _recomputePace();
                                    },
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
          ],
        ),
      ),
    );
  }

  /// معاينةُ التوزيع.
  ///
  /// و**«من موضعه» لا صفحاتٍ لها هنا**: هذه معاينةُ الخطة لا جدولُ فلان،
  /// وكلُّ طالبٍ يبدأ من موضعه هو. وكان الخادمُ يُوزّع من الصفحة الأولى
  /// ليُري الأحجامَ وحدها، وتعرضها الشاشةُ أرقامَ صفحاتٍ — «الصفحة ١،
  /// الصفحة ٢» — فتُقرأ وعداً بأن الطالب سيبدأ من الفاتحة. فتُعرَض
  /// الأحجامُ مجرّدةً، ويُقال صراحةً إنّ البدايةَ تختلف.
  Widget _previewBox(List<PlanItem> items) {
    final tests = items.where((i) => i.isTest).length;
    final perStudent = _current.startFrom == 'student';
    final byAyah = items.any((i) => i.byAyah);
    final trackName = widget.isReview ? 'مراجعة' : 'حفظ';
    String line(PlanItem i) {
      final head = '${i.index}. '
          '${i.isTest ? 'اختبار ${i.testNumber}' : trackName}';
      if (i.byAyah) {
        // العددُ على مذاهب العربية الأربعة — لا «٢ آية» ولا «٥ آية»
        final size = ayahCount(i.toAyah! - i.fromAyah! + 1);
        return perStudent
            ? '$head — $size'
            : '$head — ${i.rangeWithSurah} ($size)';
      }
      if (i.pages == 0) return '$head — لا مقرّر';
      final size = pageCount(i.pages);
      return perStudent ? '$head — $size' : '$head — ${i.rangeLabel} ($size)';
    }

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
          Text(
              tests > 0
                  ? '${items.length} لقاءً، منها $tests اختباراً'
                  : '${items.length} لقاءً',
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
          if (perStudent)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(
                'الأحجامُ وحدها — أمّا الصفحاتُ فتختلف باختلاف موضع كل طالب.',
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
            ),
          if (_current.followsStudent)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(
                'ومعاينةُ «كل محفوظه» على جزأين مثالاً — والكميةُ الحقيقية '
                'محفوظُ كل طالب.',
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
            ),
          if (byAyah)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(
                'قُسّمت آياتٍ لأن اللقاءات أكثرُ من الصفحات.',
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
            ),
          const SizedBox(height: 6),
          // أوّل ثمانيةٍ تكفي لفهم النمط: التراكم ثم الاختبار
          ...items.take(8).map((i) => Padding(
                padding: const EdgeInsets.symmetric(vertical: 1),
                child: Text(
                  line(i),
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

/// مؤشرات إنجاز أهداف الخطة.
///
/// لا رقمٌ واحد بل ثلاثة أسئلة: كم من المقرّر غُطّي؟ وكم من اللقاءات
/// عُقد؟ وأين موضعُنا من الزمن؟ — فالحلقة التي غطّت نصف مقرّرها وقد مضى
/// ثلاثةُ أرباع فصلها متأخّرةٌ وإن بدا نصفُها حسناً. ولذلك يُعرَض ما مضى
/// من الفصل خطّاً على شريط الإنجاز نفسه.
class _KpisSheet extends StatelessWidget {
  final PlanKpis kpis;
  const _KpisSheet({required this.kpis});

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('مؤشرات ${kpis.title}',
                textAlign: TextAlign.center,
                style: const TextStyle(
                    fontSize: 17, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              alignment: WrapAlignment.center,
              children: [
                _stat('${kpis.students}', 'طالباً'),
                if (kpis.derivedPlans > 0)
                  _stat('${kpis.derivedPlans}', 'خطة حلقة'),
                if (kpis.elapsedPercent != null)
                  _stat('${kpis.elapsedPercent}%', 'مضى من الفصل'),
                if (kpis.onTrack != null)
                  _stat('${kpis.onTrack}', 'على الخطة'),
                if (kpis.offTrack != null && kpis.offTrack! > 0)
                  _stat('${kpis.offTrack}', 'متأخّر'),
              ],
            ),
            if (kpis.goalNote.isNotEmpty) ...[
              const SizedBox(height: 14),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppTheme.secondaryColor.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.flag_outlined, size: 18),
                    const SizedBox(width: 8),
                    Expanded(child: Text(kpis.goalNote)),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 14),
            _track('الحفظ', Icons.menu_book_outlined, kpis.memorize,
                kpis.term.memorizeParts, kpis.memorizePartsDone,
                kpis.memorizeGoalPercent),
            const SizedBox(height: 12),
            _track('المراجعة', Icons.replay_outlined, kpis.review,
                kpis.term.reviewParts, kpis.reviewPartsDone,
                kpis.reviewGoalPercent),
            const SizedBox(height: 8),
            Text(
              'الأجزاء تقديرية: الصفحاتُ مقسومةٌ على متوسّط طول الجزء.',
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
            ),
            const SizedBox(height: 12),
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('إغلاق'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _stat(String value, String label) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: AppTheme.primaryColor.withValues(alpha: 0.1),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(value,
                style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 16,
                    color: AppTheme.primaryColor)),
            Text(label, style: const TextStyle(fontSize: 11)),
          ],
        ),
      );

  /// نسبةٌ مئوية إلى قيمة شريطٍ بين صفرٍ وواحد
  static double _bar(num percent) {
    final value = percent / 100;
    if (value < 0) return 0;
    return value > 1 ? 1 : value;
  }

  Widget _track(String label, IconData icon, TrackKpi kpi, int? goalParts,
      num partsDone, num? goalPercent) {
    if (!kpi.enabled) return const SizedBox.shrink();
    return Card(
      margin: EdgeInsets.zero,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icon, size: 18, color: AppTheme.primaryColor),
                const SizedBox(width: 6),
                Text(label,
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                const Spacer(),
                Text('${kpi.coveredPercent}%',
                    style: const TextStyle(
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primaryColor)),
              ],
            ),
            const SizedBox(height: 8),
            ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: LinearProgressIndicator(
                // بيدٍ لا بـclamp: تلك تردّ `num` ولا تقبلها `double?`
                value: _bar(kpi.coveredPercent),
                minHeight: 8,
                backgroundColor: Colors.grey.withValues(alpha: 0.2),
                valueColor:
                    const AlwaysStoppedAnimation(AppTheme.primaryColor),
              ),
            ),
            const SizedBox(height: 8),
            Text(
              '${kpi.coveredPages} من ${kpi.targetPages} صفحة  •  '
              'اللقاءات ${kpi.meetingsDone}/${kpi.meetingsTotal}'
              '${kpi.meetingsAbsent > 0 ? '  •  ${kpi.meetingsAbsent} غياباً' : ''}',
              style: const TextStyle(fontSize: 12),
            ),
            if (goalParts != null) ...[
              const SizedBox(height: 4),
              Text(
                'من هدف الدار: $partsDone من $goalParts جزءاً'
                '${goalPercent != null ? ' ($goalPercent%)' : ''}',
                style: const TextStyle(fontSize: 12),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
