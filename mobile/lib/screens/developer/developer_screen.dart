import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../providers/developer_provider.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import 'ai_tab.dart';
import 'dhikr_tab.dart';
import 'storage_tab.dart';
import '../../widgets/common.dart';

/// لوحة تحكم مطوّر المنصة (تظهر فقط لأرقام PLATFORM_ADMIN_PHONES)
class DeveloperScreen extends StatefulWidget {
  const DeveloperScreen({super.key});

  @override
  State<DeveloperScreen> createState() => _DeveloperScreenState();
}

class _DeveloperScreenState extends State<DeveloperScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final provider = context.read<DeveloperProvider>();
      provider.fetchOverview();
      provider.fetchInstitutes();
    });
  }

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 10,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('لوحة المطوّر'),
          bottom: const TabBar(
            isScrollable: true,
            labelColor: Colors.white,
            indicatorColor: AppTheme.secondaryColor,
            tabs: [
              Tab(text: 'نظرة عامة', icon: Icon(Icons.dashboard_outlined, size: 20)),
              Tab(text: 'الطلبات', icon: Icon(Icons.approval_outlined, size: 20)),
              Tab(text: 'الدور والاشتراكات', icon: Icon(Icons.mosque_outlined, size: 20)),
              Tab(text: 'الأسعار', icon: Icon(Icons.price_change_outlined, size: 20)),
              Tab(text: 'شيخي AI', icon: Icon(Icons.auto_awesome_outlined, size: 20)),
              Tab(text: 'إنشاء حساب', icon: Icon(Icons.person_add_outlined, size: 20)),
              Tab(text: 'الحسابات', icon: Icon(Icons.manage_accounts_outlined, size: 20)),
              Tab(text: 'إشعار عام', icon: Icon(Icons.campaign_outlined, size: 20)),
              Tab(text: 'الأذكار', icon: Icon(Icons.menu_book_outlined, size: 20)),
              Tab(text: 'المساحة', icon: Icon(Icons.storage_outlined, size: 20)),
            ],
          ),
        ),
        body: const TabBarView(
          children: [
            _OverviewTab(),
            _PendingTab(),
            _InstitutesTab(),
            _PricingTab(),
            AiTab(),
            _CreateAccountTab(),
            _AccountsTab(),
            _BroadcastTab(),
            DhikrTab(),
            StorageTab(),
          ],
        ),
      ),
    );
  }
}

// ---------- نظرة عامة ----------
class _OverviewTab extends StatelessWidget {
  const _OverviewTab();

  @override
  Widget build(BuildContext context) {
    return Consumer<DeveloperProvider>(
      builder: (context, provider, child) {
        if (provider.isLoading && provider.overview == null) {
          return const Center(child: CircularProgressIndicator());
        }
        final o = provider.overview;
        if (o == null) {
          return ErrorRetry(
            message: provider.error ?? 'تعذر تحميل الإحصائيات',
            onRetry: provider.fetchOverview,
          );
        }

        return RefreshIndicator(
          onRefresh: provider.fetchOverview,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: padSafeBottom(context, const EdgeInsets.all(12)),
            children: [
              Row(children: [
                Expanded(child: StatCard(title: 'الدور', value: '${o['institutes'] ?? 0}', icon: Icons.mosque_outlined, color: AppTheme.primaryColor)),
                Expanded(child: StatCard(title: 'إجمالي المستخدمين', value: '${o['totalUsers'] ?? 0}', icon: Icons.people_outline, color: AppTheme.accentColor)),
              ]),
              Row(children: [
                Expanded(child: StatCard(title: 'الطلاب', value: '${o['students'] ?? 0}', icon: Icons.school_outlined, color: Colors.teal)),
                Expanded(child: StatCard(title: 'المشايخ', value: '${o['teachers'] ?? 0}', icon: Icons.person_outline, color: Colors.indigo)),
              ]),
              Row(children: [
                Expanded(child: StatCard(title: 'مستخدمون جدد (أسبوع)', value: '${o['newUsersThisWeek'] ?? 0}', icon: Icons.trending_up, color: Colors.green)),
                Expanded(child: StatCard(title: 'دور موقوفة', value: '${o['suspendedInstitutes'] ?? 0}', icon: Icons.block_outlined, color: Colors.red)),
              ]),
              Row(children: [
                Expanded(child: StatCard(title: 'تسميعات مكتملة', value: '${o['completedRecitations'] ?? 0}', icon: Icons.check_circle_outline, color: Colors.green)),
                Expanded(child: StatCard(title: 'تسميعات قادمة', value: '${o['scheduledRecitations'] ?? 0}', icon: Icons.event_outlined, color: Colors.orange)),
              ]),
              Row(children: [
                Expanded(child: StatCard(title: 'الشهادات', value: '${o['certificates'] ?? 0}', icon: Icons.workspace_premium_outlined, color: Colors.purple)),
                const Expanded(child: SizedBox()),
              ]),
            ],
          ),
        );
      },
    );
  }
}

// ---------- الدور والاشتراكات ----------
class _InstitutesTab extends StatelessWidget {
  const _InstitutesTab();

  /// شارة عدّاد صغيرة (عدد الطلاب / الأعضاء)
  Widget _countChip(IconData icon, String label, Color color) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 13, color: color),
            const SizedBox(width: 4),
            Text(label,
                style: TextStyle(
                    fontSize: 11,
                    color: color,
                    fontWeight: FontWeight.bold)),
          ],
        ),
      );

  Color _planColor(String plan) {
    switch (plan) {
      case 'yearly':
        return Colors.green;
      case 'semiannual':
        return Colors.teal;
      case 'lifetime':
        return Colors.deepPurple;
      case 'monthly':
        return Colors.blue;
      case 'paid':
        return Colors.green;
      case 'free':
        return AppTheme.accentColor;
      default:
        return Colors.orange; // trial
    }
  }

  String _planName(String plan) {
    switch (plan) {
      case 'yearly':
        return 'سنوية';
      case 'semiannual':
        return 'نصف سنوية';
      case 'lifetime':
        return 'مدى الحياة';
      case 'monthly':
        return 'شهرية';
      case 'paid':
        return 'مدفوع';
      case 'free':
        return 'مجاني';
      default:
        return 'تجريبي';
    }
  }

  @override
  Widget build(BuildContext context) {
    return Consumer<DeveloperProvider>(
      builder: (context, provider, child) {
        if (provider.institutes.isEmpty) {
          return const EmptyState(
            icon: Icons.mosque_outlined,
            message: 'لا توجد دور مسجلة بعد',
          );
        }

        return RefreshIndicator(
          onRefresh: provider.fetchInstitutes,
          child: ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(8),
            itemCount: provider.institutes.length,
            itemBuilder: (context, index) {
              final inst = provider.institutes[index];
              final sub = (inst['subscription'] as Map?) ?? {};
              final plan = sub['plan'] ?? 'trial';
              final suspended = sub['status'] == 'suspended';
              final expiresAt = sub['expiresAt'] != null
                  ? DateTime.tryParse(sub['expiresAt'])
                  : null;
              final owner = (inst['owner'] as Map?) ?? {};
              final deletion = (inst['deletion'] as Map?) ?? {};
              final pendingDeletion = deletion['scheduledFor'] != null;
              // **وحالُ الموافقة تُقرأ على البطاقة.** كانت لا تُعرَض هنا
              // ألبتّة، فتُقرأ الدارُ المردودةُ كالمقبولة: تُضبَط باقتُها
              // ويُظنّ أنّها فُتحت لصاحبها — وصاحبُها لا يزال يرى شاشةَ
              // الردّ ولا يُفهَم سببُ شكواه.
              final approval = '${inst['approvalStatus'] ?? 'approved'}';
              final notApproved = approval != 'approved';
              // عدّاد الأيام المتبقية (سالب = منتهٍ)
              final daysLeft = expiresAt == null
                  ? null
                  : expiresAt.difference(DateTime.now()).inDays;

              return Card(
                child: ListTile(
                  leading: CircleAvatar(
                    backgroundColor: (suspended || notApproved
                            ? Colors.red
                            : _planColor(plan))
                        .withValues(alpha: 0.12),
                    child: Icon(
                      approval == 'rejected'
                          ? Icons.cancel_outlined
                          : approval == 'pending'
                              ? Icons.hourglass_top_rounded
                              : suspended
                                  ? Icons.block
                                  : Icons.mosque,
                      color: suspended || notApproved
                          ? Colors.red
                          : _planColor(plan),
                    ),
                  ),
                  title: Text(inst['name'] ?? '',
                      style: const TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // منشئ الدار ورقم هاتفه (قابل للنسخ للتواصل السريع)
                      Row(
                        children: [
                          const Icon(Icons.person_outline,
                              size: 14, color: Colors.grey),
                          const SizedBox(width: 4),
                          Expanded(
                            child: Text(
                              'المنشئ: ${owner['name'] ?? '—'}',
                              style: const TextStyle(fontSize: 12),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                      if (owner['phoneNumber'] != null)
                        InkWell(
                          onTap: () {
                            Clipboard.setData(ClipboardData(
                                text: '${owner['phoneNumber']}'));
                            showAppSnackBar(context, 'تم نسخ رقم المنشئ');
                          },
                          child: Row(
                            children: [
                              const Icon(Icons.phone_outlined,
                                  size: 14, color: Colors.grey),
                              const SizedBox(width: 4),
                              Text(
                                '${owner['phoneNumber']}',
                                textDirection: TextDirection.ltr,
                                style: const TextStyle(fontSize: 12),
                              ),
                              const SizedBox(width: 4),
                              const Icon(Icons.copy,
                                  size: 12, color: Colors.grey),
                            ],
                          ),
                        ),
                      // عدد الطلاب (أساس الفوترة) وعدد الأعضاء الكلي
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Wrap(
                          spacing: 6,
                          children: [
                            _countChip(
                              Icons.school_outlined,
                              '${inst['studentsCount'] ?? 0} طالباً',
                              AppTheme.primaryColor,
                            ),
                            _countChip(
                              Icons.groups_outlined,
                              '${inst['membersCount'] ?? 0} عضواً',
                              Colors.blueGrey,
                            ),
                            if (notApproved)
                              _countChip(
                                approval == 'rejected'
                                    ? Icons.cancel_outlined
                                    : Icons.hourglass_top_rounded,
                                approval == 'rejected'
                                    ? 'مردودة — لا تُفتح لصاحبها'
                                    : 'قيد المراجعة',
                                Colors.red,
                              ),
                          ],
                        ),
                      ),
                      Text(
                        '${_planName(plan)}${suspended ? ' • مجمّدة ⛔' : ''}'
                        '${expiresAt != null ? ' • ينتهي ${intl.DateFormat('yyyy/MM/dd').format(expiresAt)}' : ''}'
                        '${daysLeft != null ? (daysLeft >= 0 ? ' ($daysLeft يوماً)' : ' (منتهٍ)') : ''}',
                        style: TextStyle(
                          fontSize: 12,
                          color: suspended ? Colors.red : Colors.grey[600],
                        ),
                      ),
                      if (pendingDeletion)
                        Text(
                          '⚠️ حذف نهائي بتاريخ '
                          '${intl.DateFormat('yyyy/MM/dd').format(DateTime.parse(deletion['scheduledFor']))}',
                          style: const TextStyle(
                              fontSize: 12,
                              color: Colors.red,
                              fontWeight: FontWeight.bold),
                        ),
                    ],
                  ),
                  isThreeLine: true,
                  trailing: PopupMenuButton<String>(
                    tooltip: 'إجراءات الدار',
                    icon: const Icon(Icons.more_vert),
                    onSelected: (v) =>
                        _handleInstituteAction(context, inst, v),
                    itemBuilder: (_) => [
                      const PopupMenuItem(
                        value: 'activate',
                        child: Row(children: [
                          Icon(Icons.workspace_premium_outlined, size: 20),
                          SizedBox(width: 8),
                          Text('تفعيل باقة'),
                        ]),
                      ),
                      PopupMenuItem(
                        value: suspended ? 'unfreeze' : 'freeze',
                        child: Row(children: [
                          Icon(suspended ? Icons.lock_open : Icons.lock_outline,
                              size: 20,
                              color: suspended ? Colors.green : Colors.orange),
                          const SizedBox(width: 8),
                          Text(suspended ? 'فك التجميد' : 'تجميد الدار'),
                        ]),
                      ),
                      PopupMenuItem(
                        value: pendingDeletion ? 'cancel-deletion' : 'delete',
                        child: Row(children: [
                          Icon(
                              pendingDeletion
                                  ? Icons.restore_from_trash
                                  : Icons.delete_outline,
                              size: 20,
                              color: pendingDeletion
                                  ? Colors.green
                                  : Colors.red),
                          const SizedBox(width: 8),
                          Text(pendingDeletion
                              ? 'إلغاء طلب الحذف'
                              : 'طلب حذف الدار'),
                        ]),
                      ),
                      // حذفٌ بلا مهلة: دارُ تجربةٍ أو دارٌ أُنشئت خطأً
                      // لا معنى لبقائها شهراً في القوائم
                      const PopupMenuItem(
                        value: 'delete-now',
                        child: Row(children: [
                          Icon(Icons.delete_forever, size: 20, color: Colors.red),
                          SizedBox(width: 8),
                          Text('حذف نهائي الآن',
                              style: TextStyle(color: Colors.red)),
                        ]),
                      ),
                      const PopupMenuItem(
                        value: 'settings',
                        child: Row(children: [
                          Icon(Icons.settings_outlined, size: 20),
                          SizedBox(width: 8),
                          Text('إعدادات الاشتراك'),
                        ]),
                      ),
                    ],
                  ),
                  onTap: () => _showSubscriptionSheet(context, inst),
                ),
              );
            },
          ),
        );
      },
    );
  }

  /// إجراءات الدار من لوحة المطوّر: تفعيل باقة، تجميد/فك، حذف مؤجَّل/إلغاؤه
  Future<void> _handleInstituteAction(
      BuildContext context, Map<String, dynamic> inst, String action) async {
    final provider = context.read<DeveloperProvider>();
    final id = '${inst['_id']}';
    final name = '${inst['name'] ?? ''}';
    String? err;

    switch (action) {
      case 'settings':
        await _showSubscriptionSheet(context, inst);
        return;

      case 'activate':
        final plan = await _pickPlan(context, inst);
        if (plan == null) return;
        err = await provider.activatePlan(instituteId: id, plan: plan);
        break;

      case 'freeze':
        if (!await _confirm(context, 'تجميد الدار',
            'ستتوقف دار «$name» عن العمل حتى تفكّ التجميد يدوياً.')) {
          return;
        }
        err = await provider.freezeInstitute(id);
        break;

      case 'unfreeze':
        err = await provider.unfreezeInstitute(id);
        break;

      case 'delete':
        if (!await _confirm(context, 'طلب حذف الدار',
            'ستُجمَّد دار «$name» فوراً وتُحذف نهائياً بعد 30 يوماً '
                'مع كل بياناتها. يمكنك إلغاء الطلب خلال المهلة.')) {
          return;
        }
        err = await provider.requestDeletion(id);
        break;

      case 'cancel-deletion':
        err = await provider.cancelDeletion(id);
        break;

      case 'delete-now':
        // كتابة الاسم لا زرّ تأكيدٍ وحده: الحذف لا يُستدرك، والقوائم
        // متجاورة فتُكبَس الدار الجارة
        final typed = await _confirmByName(context, name);
        if (typed == null) return;
        err = await provider.deleteInstituteNow(id, typed);
        break;

      default:
        return;
    }

    if (!context.mounted) return;
    showAppSnackBar(context, err ?? 'تم تنفيذ الإجراء', isError: err != null);
  }

  /// تأكيد الحذف النهائي بكتابة اسم الدار — يُعيد ما كُتب أو null
  Future<String?> _confirmByName(BuildContext context, String name) async {
    final controller = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          icon: const Icon(Icons.delete_forever, color: Colors.red, size: 32),
          title: const Text('حذف نهائي بلا مهلة'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'ستُحذف دار «$name» وكل بياناتها الآن: حلقاتها وتسميعاتها '
                'وحضورها وشهاداتها ومحادثاتها. ولا يُستدرك هذا.\n\n'
                'وحسابات أعضائها تبقى — تُنزع عضويتهم فيها فقط.\n\n'
                'اكتب اسم الدار للتأكيد:',
                style: const TextStyle(height: 1.6, fontSize: 13),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: controller,
                autofocus: true,
                onChanged: (_) => setInner(() {}),
                decoration: InputDecoration(
                  hintText: name,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('تراجع'),
            ),
            TextButton(
              style: TextButton.styleFrom(foregroundColor: Colors.red),
              onPressed: controller.text.trim() == name.trim()
                  ? () => Navigator.pop(ctx, true)
                  : null,
              child: const Text('حذف نهائياً'),
            ),
          ],
        ),
      ),
    );
    return ok == true ? controller.text.trim() : null;
  }

  Future<bool> _confirm(
      BuildContext context, String title, String message) async {
    return await showConfirmDialog(
      context,
      title: title,
      message: message,
      confirmText: 'تأكيد',
      isDestructive: true,
    );
  }

  /// اختيار الباقة المراد تفعيلها — مع فاتورة كل باقة محسوبة على عدد
  /// أعضاء هذه الدار (الأعضاء × سعر العضو شهرياً × أشهر الباقة).
  Future<String?> _pickPlan(
      BuildContext context, Map<String, dynamic> inst) async {
    final quotes = (inst['quotes'] as Map?) ?? const {};
    final members = inst['membersCount'] ?? 0;

    return showDialog<String>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('تفعيل باقة لـ «${inst['name'] ?? ''}»'),
            const SizedBox(height: 4),
            Text('$members عضواً في الدار — الفاتورة تُحسب عليهم جميعاً',
                style: TextStyle(fontSize: 13, color: Colors.grey[600])),
          ],
        ),
        children: [
          ...[
            ('monthly', 'شهرية (شهر)', Icons.calendar_view_month),
            ('semiannual', 'نصف سنوية (6 أشهر)', Icons.date_range),
            ('yearly', 'سنوية (12 شهراً)', Icons.calendar_today),
          ].map((e) => _PlanOption(
                value: e.$1,
                label: e.$2,
                icon: e.$3,
                quote: quotes[e.$1] as Map?,
              )),
          const _PlanOption(
            value: 'free',
            label: 'مجانية (منحة) — بلا تاريخ انتهاء',
            icon: Icons.card_giftcard,
          ),
        ],
      ),
    );
  }

  Future<void> _showSubscriptionSheet(
      BuildContext context, Map<String, dynamic> inst) async {
    final provider = context.read<DeveloperProvider>();
    final sub = (inst['subscription'] as Map?) ?? {};
    String plan = sub['plan'] ?? 'trial';
    bool suspended = sub['status'] == 'suspended';
    DateTime? expiresAt = sub['expiresAt'] != null
        ? DateTime.tryParse(sub['expiresAt'])
        : null;
    bool expiryChanged = false;
    final feeController =
        TextEditingController(text: '${sub['monthlyFee'] ?? 0}');

    final confirmed = await showAppSheet<bool>(
      context,
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, setSheetState) => Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.of(sheetContext).viewInsets.bottom,
          ),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('اشتراك ${inst['name']}',
                    style: Theme.of(context)
                        .textTheme
                        .titleLarge
                        ?.copyWith(fontWeight: FontWeight.bold),
                    textAlign: TextAlign.center),
                const SizedBox(height: 12),

                // ===== الفاتورة المحسوبة على طلاب هذه الدار =====
                _BillingBreakdown(
                  members: inst['membersCount'] ?? 0,
                  quotes: (inst['quotes'] as Map?) ?? const {},
                ),
                const SizedBox(height: 16),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'trial', label: Text('تجريبي')),
                    ButtonSegment(value: 'free', label: Text('مجاني')),
                    ButtonSegment(value: 'paid', label: Text('مدفوع')),
                  ],
                  selected: {plan},
                  onSelectionChanged: (s) => setSheetState(() => plan = s.first),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: feeController,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(
                    labelText: 'الرسوم الشهرية',
                    hintText: '0 = مجانية',
                    prefixIcon: Icon(Icons.payments_outlined),
                    helperText: 'المبلغ الذي يدفعه مدير الدار شهرياً (0 لجعلها مجانية)',
                  ),
                ),
                const SizedBox(height: 12),
                SwitchListTile(
                  title: const Text('إيقاف الدار'),
                  subtitle: const Text('يمنع كل نشاط الدار حتى إعادة التفعيل'),
                  value: suspended,
                  activeColor: Colors.red,
                  onChanged: (v) => setSheetState(() => suspended = v),
                ),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.event_outlined),
                  title: Text(expiresAt == null
                      ? 'بلا تاريخ انتهاء'
                      : 'ينتهي: ${intl.DateFormat('yyyy/MM/dd').format(expiresAt!)}'),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      TextButton(
                        onPressed: () async {
                          final picked = await showDatePicker(
                            context: context,
                            initialDate: expiresAt ??
                                DateTime.now().add(const Duration(days: 365)),
                            firstDate: DateTime.now(),
                            lastDate: DateTime.now()
                                .add(const Duration(days: 365 * 5)),
                          );
                          if (picked != null) {
                            setSheetState(() {
                              expiresAt = picked;
                              expiryChanged = true;
                            });
                          }
                        },
                        child: const Text('تحديد'),
                      ),
                      if (expiresAt != null)
                        IconButton(
                          icon: const Icon(Icons.clear, size: 20),
                          onPressed: () => setSheetState(() {
                            expiresAt = null;
                            expiryChanged = true;
                          }),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 8),
                ElevatedButton(
                  onPressed: () => Navigator.pop(sheetContext, true),
                  child: const Padding(
                    padding: EdgeInsets.all(12),
                    child: Text('حفظ'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (confirmed != true || !context.mounted) return;

    final error = await provider.setSubscription(
      instituteId: inst['_id'],
      plan: plan,
      status: suspended ? 'suspended' : 'active',
      expiresAt: expiryChanged ? expiresAt : null,
      clearExpiry: expiryChanged && expiresAt == null,
      monthlyFee: num.tryParse(feeController.text.trim()) ?? 0,
    );

    if (!context.mounted) return;
    showAppSnackBar(
      context,
      error ?? 'تم تحديث الاشتراك',
      isError: error != null,
    );
  }
}

// ---------- إنشاء حساب بدون كود ----------
class _CreateAccountTab extends StatefulWidget {
  const _CreateAccountTab();

  @override
  State<_CreateAccountTab> createState() => _CreateAccountTabState();
}

class _CreateAccountTabState extends State<_CreateAccountTab> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _passwordController = TextEditingController();
  String _countryCode = AppConstants.defaultCountryCode;
  String _role = 'student';
  String? _instituteId;
  bool _submitting = false;
  /// تعيين كلمة سر الآن بدل تركه يدخل برمز تحقق
  bool _setPassword = true;
  bool _obscure = true;

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _submitting = true);

    var number = _phoneController.text.trim();
    if (number.startsWith('0')) number = number.substring(1);
    final password = _setPassword ? _passwordController.text : null;

    final error = await context.read<DeveloperProvider>().createAccount(
          name: _nameController.text.trim(),
          phoneNumber: '$_countryCode$number',
          role: _role,
          instituteId: _instituteId,
          password: password,
        );

    if (!mounted) return;
    setState(() => _submitting = false);

    if (error == null) {
      final name = _nameController.text.trim();
      showAppSnackBar(
        context,
        _setPassword
            ? 'تم إنشاء حساب $name — يدخل برقمه وكلمة السر التي عيّنتها'
            : 'تم إنشاء حساب $name — يدخل برقمه ورمز التحقق',
      );
      _nameController.clear();
      _phoneController.clear();
      _passwordController.clear();
    } else {
      showAppSnackBar(context, error, isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final institutes = context.watch<DeveloperProvider>().institutes;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'إنشاء حساب مباشرة (بدون رمز تحقق)',
              style: Theme.of(context)
                  .textTheme
                  .titleMedium
                  ?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 16),
            TextFormField(
              controller: _nameController,
              decoration: const InputDecoration(
                labelText: 'الاسم',
                prefixIcon: Icon(Icons.person_outline),
              ),
              validator: (v) =>
                  (v == null || v.trim().isEmpty) ? 'الاسم مطلوب' : null,
            ),
            const SizedBox(height: 12),
            Row(
              textDirection: TextDirection.ltr,
              children: [
                SizedBox(
                  width: 100,
                  child: DropdownButtonFormField<String>(
                    value: _countryCode,
                    items: AppConstants.countryCodes
                        .map((c) => DropdownMenuItem(
                            value: c,
                            child:
                                Text(c, textDirection: TextDirection.ltr)))
                        .toList(),
                    onChanged: (v) => setState(() => _countryCode = v!),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextFormField(
                    controller: _phoneController,
                    decoration: const InputDecoration(
                      labelText: 'رقم الجوال',
                      hintText: '59xxxxxxx',
                    ),
                    keyboardType: TextInputType.phone,
                    textDirection: TextDirection.ltr,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    validator: (v) => (v == null || v.trim().length < 7)
                        ? 'رقم غير صحيح'
                        : null,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: _role,
              decoration: const InputDecoration(
                labelText: 'الدور',
                prefixIcon: Icon(Icons.badge_outlined),
              ),
              items: ['student', 'teacher', 'admin', 'parent', 'super_admin']
                  .map((r) => DropdownMenuItem(
                      value: r, child: Text(AppConstants.roleName(r))))
                  .toList(),
              onChanged: (v) => setState(() => _role = v!),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String?>(
              value: _instituteId,
              isExpanded: true,
              decoration: const InputDecoration(
                labelText: 'الدار (اختياري)',
                prefixIcon: Icon(Icons.mosque_outlined),
                helperText: 'اتركها «بدون دار» وينضم لاحقاً برمز الدعوة',
              ),
              items: [
                const DropdownMenuItem<String?>(
                    value: null, child: Text('بدون دار')),
                // اسم الدار ومالكها — الأسماء وحدها تتشابه بين الدور
                ...institutes.map((i) {
                  final owner = (i['owner'] as Map?) ?? const {};
                  final ownerName = '${owner['name'] ?? ''}';
                  return DropdownMenuItem<String?>(
                    value: i['_id'],
                    child: Text(
                      ownerName.isEmpty
                          ? '${i['name'] ?? ''}'
                          : '${i['name'] ?? ''} — $ownerName',
                      overflow: TextOverflow.ellipsis,
                    ),
                  );
                }),
              ],
              onChanged: (v) => setState(() => _instituteId = v),
            ),
            const SizedBox(height: 8),

            // ===== كلمة السر =====
            // بدونها لا يستطيع صاحب الحساب الدخول إلا برمز تحقق يصله
            // بالرسائل — فنجعل تعيينها الخيار الافتراضي.
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: _setPassword,
              title: const Text('تعيين كلمة سر الآن'),
              subtitle: Text(
                _setPassword
                    ? 'يدخل مباشرة برقمه وكلمة السر هذه'
                    : 'سيدخل برقمه ورمز تحقق يصله بالرسائل ثم يعيّن كلمة سره',
                style: const TextStyle(fontSize: 12),
              ),
              onChanged: (v) => setState(() => _setPassword = v),
            ),
            if (_setPassword)
              TextFormField(
                controller: _passwordController,
                obscureText: _obscure,
                decoration: InputDecoration(
                  labelText: 'كلمة السر',
                  helperText: 'سلّمها لصاحب الحساب ليغيّرها لاحقاً',
                  prefixIcon: const Icon(Icons.lock_outline),
                  suffixIcon: IconButton(
                    icon: Icon(_obscure
                        ? Icons.visibility_outlined
                        : Icons.visibility_off_outlined),
                    onPressed: () => setState(() => _obscure = !_obscure),
                  ),
                ),
                validator: (v) => (!_setPassword || (v ?? '').length >= 6)
                    ? null
                    : 'كلمة السر من 6 أحرف على الأقل',
              ),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: _submitting ? null : _submit,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: _submitting
                    ? const SizedBox(
                        height: 24,
                        width: 24,
                        child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            valueColor:
                                AlwaysStoppedAnimation<Color>(Colors.white)))
                    : const Text('إنشاء الحساب'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------- إشعار عام ----------
class _BroadcastTab extends StatefulWidget {
  const _BroadcastTab();

  @override
  State<_BroadcastTab> createState() => _BroadcastTabState();
}

class _BroadcastTabState extends State<_BroadcastTab> {
  final _formKey = GlobalKey<FormState>();
  final _titleController = TextEditingController();
  final _messageController = TextEditingController();
  String _target = 'all';
  String? _instituteId;
  String _role = 'student';
  bool _submitting = false;

  @override
  void dispose() {
    _titleController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (_target == 'institute' && _instituteId == null) {
      showAppSnackBar(context, 'اختر الدار المستهدفة', isError: true);
      return;
    }

    final confirmed = await showConfirmDialog(
      context,
      title: 'إرسال إشعار عام',
      message: _target == 'all'
          ? 'سيصل الإشعار لجميع مستخدمي التطبيق. متابعة؟'
          : 'سيصل الإشعار للفئة المحددة. متابعة؟',
      confirmText: 'إرسال',
    );
    if (!confirmed || !mounted) return;

    setState(() => _submitting = true);

    final error = await context.read<DeveloperProvider>().broadcast(
          title: _titleController.text.trim(),
          message: _messageController.text.trim(),
          target: _target,
          instituteId: _target == 'institute' ? _instituteId : null,
          role: _target == 'role' ? _role : null,
        );

    if (!mounted) return;
    setState(() => _submitting = false);

    if (error == null) {
      showAppSnackBar(context, 'تم إرسال الإشعار بنجاح');
      _titleController.clear();
      _messageController.clear();
    } else {
      showAppSnackBar(context, error, isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final institutes = context.watch<DeveloperProvider>().institutes;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'إرسال إشعار عام',
              style: Theme.of(context)
                  .textTheme
                  .titleMedium
                  ?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 16),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'all', label: Text('الجميع')),
                ButtonSegment(value: 'institute', label: Text('دار محددة')),
                ButtonSegment(value: 'role', label: Text('دور محدد')),
              ],
              selected: {_target},
              onSelectionChanged: (s) => setState(() => _target = s.first),
            ),
            const SizedBox(height: 12),
            if (_target == 'institute')
              DropdownButtonFormField<String>(
                value: _instituteId,
                decoration: const InputDecoration(
                  labelText: 'الدار',
                  prefixIcon: Icon(Icons.mosque_outlined),
                ),
                items: institutes
                    .map((i) => DropdownMenuItem<String>(
                        value: i['_id'] as String,
                        child: Text(i['name'] ?? '')))
                    .toList(),
                onChanged: (v) => setState(() => _instituteId = v),
              ),
            if (_target == 'role')
              DropdownButtonFormField<String>(
                value: _role,
                decoration: const InputDecoration(
                  labelText: 'الدور المستهدف',
                  prefixIcon: Icon(Icons.badge_outlined),
                ),
                items: ['student', 'teacher', 'admin', 'super_admin', 'parent']
                    .map((r) => DropdownMenuItem(
                        value: r, child: Text(AppConstants.roleName(r))))
                    .toList(),
                onChanged: (v) => setState(() => _role = v!),
              ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _titleController,
              decoration: const InputDecoration(
                labelText: 'عنوان الإشعار',
                prefixIcon: Icon(Icons.title),
              ),
              maxLength: 100,
              validator: (v) =>
                  (v == null || v.trim().isEmpty) ? 'العنوان مطلوب' : null,
            ),
            TextFormField(
              controller: _messageController,
              decoration: const InputDecoration(
                labelText: 'نص الإشعار',
                prefixIcon: Icon(Icons.message_outlined),
              ),
              maxLines: 4,
              maxLength: 500,
              validator: (v) =>
                  (v == null || v.trim().isEmpty) ? 'النص مطلوب' : null,
            ),
            const SizedBox(height: 12),
            ElevatedButton.icon(
              onPressed: _submitting ? null : _submit,
              icon: const Icon(Icons.send),
              label: Padding(
                padding: const EdgeInsets.all(12),
                child: _submitting
                    ? const SizedBox(
                        height: 24,
                        width: 24,
                        child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            valueColor:
                                AlwaysStoppedAnimation<Color>(Colors.white)))
                    : const Text('إرسال'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------- طلبات إنشاء الدور (موافقة/رفض) ----------
class _PendingTab extends StatefulWidget {
  const _PendingTab();

  @override
  State<_PendingTab> createState() => _PendingTabState();
}

class _PendingTabState extends State<_PendingTab> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => context.read<DeveloperProvider>().fetchPending());
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<DeveloperProvider>();
    final pending = provider.pending;
    final rejected = provider.rejectedRequests;

    return RefreshIndicator(
      onRefresh: () => context.read<DeveloperProvider>().fetchPending(),
      child: (pending.isEmpty && rejected.isEmpty)
          ? ListView(
              children: const [
                SizedBox(height: 120),
                Icon(Icons.inbox_outlined, size: 64, color: Colors.grey),
                SizedBox(height: 12),
                Center(child: Text('لا توجد طلبات إنشاء دور')),
              ],
            )
          : ListView(
              padding: const EdgeInsets.all(12),
              children: [
                if (pending.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 24),
                    child: Center(child: Text('لا طلبات تنتظر البتّ')),
                  ),
                for (final r in pending)
                  _RequestCard(
                    request: r,
                    onApprove: () => _approve('${r['id']}'),
                    onReject: () => _reject('${r['id']}'),
                  ),

                // **وسجلُّ المردودة تحتها.** الردُّ قرارٌ يُخبَر به صاحبُه،
                // فلا يُمحى أثرُه من اللوحة: يُعرَف من رُدَّ ومتى وبأيّ
                // سبب، ويُراجَع إن تبيّن أنّه في غير موضعه — والموافقةُ
                // بعد الردّ تُعيد وصلَ صاحبها بدارِه.
                if (rejected.isNotEmpty) ...[
                  const SizedBox(height: 20),
                  Row(
                    children: [
                      const Icon(Icons.history, size: 18, color: Colors.grey),
                      const SizedBox(width: 6),
                      Text('سجلّ الطلبات المردودة (${rejected.length})',
                          style: TextStyle(
                              fontWeight: FontWeight.bold,
                              color: Colors.grey[600])),
                    ],
                  ),
                  const SizedBox(height: 8),
                  for (final r in rejected)
                    _RequestCard(
                      request: r,
                      isRejected: true,
                      onApprove: () => _approve('${r['id']}'),
                    ),
                ],
              ],
            ),
    );
  }

  Future<void> _approve(String id) async {
    final err = await context.read<DeveloperProvider>().approveInstitute(id);
    if (mounted) {
      showAppSnackBar(context, err ?? 'تمت الموافقة على الدار',
          isError: err != null);
    }
  }

  Future<void> _reject(String id) async {
    final controller = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('رفض الطلب'),
        content: TextField(
          controller: controller,
          decoration: const InputDecoration(
            labelText: 'سبب الرفض (اختياري)',
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('رفض'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final err = await context
        .read<DeveloperProvider>()
        .rejectInstitute(id, reason: controller.text.trim());
    if (mounted) {
      showAppSnackBar(context, err ?? 'تم رفض الطلب', isError: err != null);
    }
  }
}

/// بطاقةُ طلبِ دار — في الطابور أو في السجلّ.
///
/// وهي واحدةٌ للحالين عمداً: المردودُ يُقرأ كما يُقرأ المنتظِر، ويُفتح
/// له بابُ الموافقة كذلك — فالردُّ قد يقع سهواً أو يُستدرَك، والقَبولُ
/// بعده يُعيد وصلَ صاحبها بدارِه.
class _RequestCard extends StatelessWidget {
  final Map request;
  final bool isRejected;
  final VoidCallback? onApprove;
  final VoidCallback? onReject;

  const _RequestCard({
    required this.request,
    this.isRejected = false,
    this.onApprove,
    this.onReject,
  });

  @override
  Widget build(BuildContext context) {
    final by = (request['requestedBy'] as Map?) ?? {};
    final reason = '${request['rejectionReason'] ?? ''}';
    final decided = _decidedAt(request['decidedAt']);

    return Card(
      color: isRejected
          ? Theme.of(context).colorScheme.surfaceContainerHighest
          : null,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text('${request['name'] ?? ''}',
                      style: const TextStyle(
                          fontSize: 16, fontWeight: FontWeight.bold)),
                ),
                if (isRejected)
                  Container(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: Colors.red.withValues(alpha: .12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text('مردود',
                        style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: Colors.red[700])),
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              'الطالب: ${by['name'] ?? '—'} • ${by['phoneNumber'] ?? ''}',
              style: TextStyle(fontSize: 12, color: Colors.grey[600]),
              textDirection: TextDirection.rtl,
            ),
            if ('${request['description'] ?? ''}'.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text('${request['description']}',
                  style: const TextStyle(fontSize: 13)),
            ],
            if (isRejected && reason.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text('السبب: $reason',
                  style: TextStyle(fontSize: 12.5, color: Colors.red[700])),
            ],
            if (isRejected && decided.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text('رُدَّ في $decided',
                  style: TextStyle(fontSize: 11.5, color: Colors.grey[600])),
            ],
            const SizedBox(height: 10),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                if (onReject != null) ...[
                  TextButton.icon(
                    style: TextButton.styleFrom(foregroundColor: Colors.red),
                    icon: const Icon(Icons.close),
                    label: const Text('رفض'),
                    onPressed: onReject,
                  ),
                  const SizedBox(width: 8),
                ],
                ElevatedButton.icon(
                  icon: const Icon(Icons.check),
                  label: Text(isRejected ? 'قَبولٌ بعد الردّ' : 'موافقة'),
                  onPressed: onApprove,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  static String _decidedAt(dynamic raw) {
    final at = DateTime.tryParse('$raw');
    if (at == null) return '';
    final d = at.toLocal();
    return '${d.year}/${d.month.toString().padLeft(2, '0')}/'
        '${d.day.toString().padLeft(2, '0')}';
  }
}

/// خيار باقة داخل حوار التفعيل
class _PlanOption extends StatelessWidget {
  final String value;
  final String label;
  final IconData icon;
  /// تفاصيل الفاتورة كما يحسبها الخادم (الأعضاء × سعر العضو × الأشهر)
  final Map? quote;
  const _PlanOption({
    required this.value,
    required this.label,
    required this.icon,
    this.quote,
  });

  @override
  Widget build(BuildContext context) {
    final q = quote;
    final per = q?['pricePerMember'];
    final members = q?['members'] ?? 0;
    final months = q?['months'] ?? 1;
    final total = q?['total'];
    final currency = '${q?['currency'] ?? ''}';

    return SimpleDialogOption(
      onPressed: () => Navigator.pop(context, value),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(icon, color: AppTheme.primaryColor, size: 20),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(fontSize: 15)),
                if (q != null && per != null) ...[
                  const SizedBox(height: 2),
                  Text(
                      '$per $currency للعضو/شهر × $members عضواً'
                      '${months == 1 ? '' : ' × $months أشهر'}',
                      style: TextStyle(fontSize: 12, color: Colors.grey[600])),
                  Text('الإجمالي: $total $currency',
                      style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.bold,
                          color: AppTheme.primaryColor)),
                  if (q['minimumApplied'] == true)
                    const Text('(طُبِّق الحد الأدنى)',
                        style: TextStyle(fontSize: 11, color: Colors.orange)),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ---------- الأسعار وإعدادات المنصة ----------
class _PricingTab extends StatefulWidget {
  const _PricingTab();

  @override
  State<_PricingTab> createState() => _PricingTabState();
}

class _PricingTabState extends State<_PricingTab> {
  // حقول أسعار الباقات الثلاث
  final _priceC = {
    'monthly': TextEditingController(),
    'semiannual': TextEditingController(),
    'yearly': TextEditingController(),
  };
  final _currencyC = {
    'monthly': TextEditingController(),
    'semiannual': TextEditingController(),
    'yearly': TextEditingController(),
  };
  final _enabled = {'monthly': true, 'semiannual': true, 'yearly': true};

  // المدد ورقم التواصل
  final _trialC = TextEditingController();
  final _graceC = TextEditingController();
  final _deletionC = TextEditingController();
  final _noticeC = TextEditingController();
  final _minChargeC = TextEditingController();
  final _whatsappC = TextEditingController();

  // النسخة المنشورة في المتجرين — بها تظهر نافذة «يوجد تحديث» لمن هو
  // على أقدم منها، ويصل الأعضاء إشعارٌ مرّةً واحدة عند رفع الرقم
  final _versionNameC = TextEditingController();
  final _androidBuildC = TextEditingController();
  final _iosBuildC = TextEditingController();
  final _releaseNotesC = TextEditingController();
  final _androidUrlC = TextEditingController();
  final _iosUrlC = TextEditingController();

  bool _loading = true;
  bool _saving = false;

  static const _labels = {
    'monthly': 'شهرية',
    'semiannual': 'نصف سنوية (6 أشهر)',
    'yearly': 'سنوية',
  };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    for (final c in [
      ..._priceC.values,
      ..._currencyC.values,
      _trialC, _graceC, _deletionC, _noticeC, _minChargeC, _whatsappC,
      _versionNameC, _androidBuildC, _iosBuildC, _releaseNotesC,
      _androidUrlC, _iosUrlC,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    final provider = context.read<DeveloperProvider>();
    await provider.fetchSettings();
    final s = provider.settings;
    if (!mounted) return;
    if (s != null) {
      final pricing = (s['pricing'] ?? const {}) as Map;
      for (final key in _priceC.keys) {
        final p = (pricing[key] ?? const {}) as Map;
        _priceC[key]!.text = '${p['pricePerMember'] ?? 0}';
        _currencyC[key]!.text = '${p['currency'] ?? 'ILS'}';
        _enabled[key] = p['enabled'] != false;
      }
      _trialC.text = '${s['trialDays'] ?? 7}';
      _graceC.text = '${s['graceHours'] ?? 72}';
      _deletionC.text = '${s['deletionGraceDays'] ?? 30}';
      _noticeC.text = '${s['expiryNoticeDays'] ?? 3}';
      _minChargeC.text = '${s['minimumCharge'] ?? 0}';
      _whatsappC.text = '${s['contactWhatsapp'] ?? ''}';
      final release = (s['appRelease'] ?? const {}) as Map;
      _versionNameC.text = '${release['versionName'] ?? ''}';
      _androidBuildC.text = '${release['androidBuild'] ?? 0}';
      _iosBuildC.text = '${release['iosBuild'] ?? 0}';
      _releaseNotesC.text = '${release['notes'] ?? ''}';
      _androidUrlC.text = '${release['androidUrl'] ?? ''}';
      _iosUrlC.text = '${release['iosUrl'] ?? ''}';
    }
    setState(() => _loading = false);
  }

  Future<void> _save() async {
    setState(() => _saving = true);
    final provider = context.read<DeveloperProvider>();
    final err = await provider.updateSettings({
      'pricing': {
        for (final key in _priceC.keys)
          key: {
            'pricePerMember': num.tryParse(_priceC[key]!.text.trim()) ?? 0,
            'currency': _currencyC[key]!.text.trim(),
            'label': _labels[key],
            'enabled': _enabled[key],
          }
      },
      'trialDays': int.tryParse(_trialC.text.trim()) ?? 7,
      'graceHours': int.tryParse(_graceC.text.trim()) ?? 72,
      'deletionGraceDays': int.tryParse(_deletionC.text.trim()) ?? 30,
      'expiryNoticeDays': int.tryParse(_noticeC.text.trim()) ?? 3,
      'minimumCharge': num.tryParse(_minChargeC.text.trim()) ?? 0,
      'contactWhatsapp': _whatsappC.text.trim(),
      'appRelease': {
        'versionName': _versionNameC.text.trim(),
        'androidBuild': int.tryParse(_androidBuildC.text.trim()) ?? 0,
        'iosBuild': int.tryParse(_iosBuildC.text.trim()) ?? 0,
        'notes': _releaseNotesC.text.trim(),
        'androidUrl': _androidUrlC.text.trim(),
        'iosUrl': _iosUrlC.text.trim(),
      },
    });
    if (!mounted) return;
    setState(() => _saving = false);
    showAppSnackBar(context, err ?? 'تم حفظ الإعدادات', isError: err != null);
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        children: [
          const Text('السعر لكل عضو شهرياً',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 4),
          Text('السعر هو للعضو الواحد **في الشهر**، والعضو يشمل مدير الدار '
              'والمشرف والشيخ وولي الأمر والطالب.\n'
              'الفاتورة = عدد الأعضاء × السعر × أشهر الباقة '
              '(شهرية ١، نصف سنوية ٦، سنوية ١٢).\n'
              'اجعل الأسعار الثلاثة متساوية، أو اخفض سعر الباقات الطويلة '
              'لمنح خصم.',
              style: TextStyle(fontSize: 12, color: Colors.grey[600])),
          const SizedBox(height: 12),

          ..._priceC.keys.map((key) => Card(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(_labels[key]!,
                                style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                    fontSize: 15)),
                          ),
                          Switch(
                            value: _enabled[key]!,
                            onChanged: (v) => setState(() => _enabled[key] = v),
                          ),
                        ],
                      ),
                      Row(
                        children: [
                          Expanded(
                            flex: 2,
                            child: TextField(
                              controller: _priceC[key],
                              keyboardType: TextInputType.number,
                              inputFormatters: [
                                FilteringTextInputFormatter.digitsOnly
                              ],
                              decoration: const InputDecoration(
                                  labelText: 'سعر العضو/شهر', isDense: true),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: TextField(
                              controller: _currencyC[key],
                              textAlign: TextAlign.center,
                              decoration: const InputDecoration(
                                  labelText: 'العملة', isDense: true),
                            ),
                          ),
                        ],
                      ),
                      if (!_enabled[key]!)
                        const Padding(
                          padding: EdgeInsets.only(top: 6),
                          child: Text('مخفيّة عن مديري الدور',
                              style: TextStyle(
                                  fontSize: 11, color: Colors.orange)),
                        ),
                    ],
                  ),
                ),
              )),

          const Divider(height: 32),
          const Text('المدد والتنبيهات',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 12),
          _numRow('مدة التجربة المجانية (أيام)', _trialC),
          _numRow('مهلة السماح بعد الانتهاء (ساعات)', _graceC),
          _numRow('مهلة الحذف المؤجَّل (أيام)', _deletionC),
          _numRow('التنبيه قبل الانتهاء (أيام)', _noticeC),
          _numRow('الحد الأدنى للفاتورة (0 = بلا حد)', _minChargeC),

          const Divider(height: 32),
          const Text('التواصل للدفع',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 8),
          TextField(
            controller: _whatsappC,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(
              labelText: 'رقم واتساب المطوّر',
              prefixIcon: Icon(Icons.chat),
              hintText: '+970598662581',
            ),
          ),

          const Divider(height: 32),
          const Text('النسخة المنشورة في المتاجر',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 4),
          Text(
            'ارفع رقم البناء بعد نشر النسخة في المتجر فعلاً. عندها:\n'
            '• يصل كل عضو إشعارٌ بالتحديث — مرّةً واحدة لكل بناء.\n'
            '• ومن يفتح التطبيق على نسخةٍ أقدم تظهر له نافذة «يوجد تحديث» '
            'حتى يُحدّث.\n'
            'رقم البناء هو ما بعد + في النسخة (مثال: 1.8.0+35 ← 35).',
            style: TextStyle(fontSize: 12, color: Colors.grey[600]),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _versionNameC,
            decoration: const InputDecoration(
              labelText: 'اسم النسخة (للعرض)',
              hintText: '1.8.0',
              prefixIcon: Icon(Icons.label_outline),
            ),
          ),
          _numRow('رقم بناء أندرويد', _androidBuildC),
          _numRow('رقم بناء آيفون', _iosBuildC),
          const SizedBox(height: 8),
          TextField(
            controller: _releaseNotesC,
            maxLines: 3,
            maxLength: 600,
            decoration: const InputDecoration(
              labelText: 'ما الجديد',
              hintText: 'يُعرض في النافذة وفي الإشعار',
            ),
          ),
          TextField(
            controller: _androidUrlC,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(
              labelText: 'رابط جوجل بلاي',
              prefixIcon: Icon(Icons.android),
            ),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _iosUrlC,
            keyboardType: TextInputType.url,
            decoration: const InputDecoration(
              labelText: 'رابط آب ستور',
              prefixIcon: Icon(Icons.apple),
            ),
          ),

          const SizedBox(height: 20),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              onPressed: _saving ? null : _save,
              icon: _saving
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                          strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.save_outlined),
              label: Text(_saving ? 'جارٍ الحفظ...' : 'حفظ الإعدادات'),
            ),
          ),
          const SizedBox(height: 24),
        ],
      ),
    );
  }

  Widget _numRow(String label, TextEditingController c) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            Expanded(child: Text(label, style: const TextStyle(fontSize: 14))),
            SizedBox(
              width: 90,
              child: TextField(
                controller: c,
                keyboardType: TextInputType.number,
                textAlign: TextAlign.center,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: const InputDecoration(isDense: true),
              ),
            ),
          ],
        ),
      );
}

// ---------- إدارة الحسابات ----------
/// تجميد حساب فوراً، أو جدولة حذفه بعد 30 يوماً (قابلة للإلغاء)، أو حذفه
/// نهائياً الآن. الحذف يشمل الملفات الفرعية والدور المملوكة وكل البيانات.
class _AccountsTab extends StatefulWidget {
  const _AccountsTab();

  @override
  State<_AccountsTab> createState() => _AccountsTabState();
}

class _AccountsTabState extends State<_AccountsTab> {
  final _searchController = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => context.read<DeveloperProvider>().fetchAccounts());
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  String _fmt(dynamic iso) {
    final d = DateTime.tryParse('${iso ?? ''}')?.toLocal();
    return d == null ? '—' : intl.DateFormat('yyyy/MM/dd').format(d);
  }

  /// حالُ «شيخي AI» في سطرٍ — أو `null` لمن لا شيءَ عنده.
  ///
  /// وبها يرى المطوّرُ أثرَ منحه فوراً: بلا هذا يمنح ولا يدري أوقع
  /// المنحُ أم لا، فيمنح مرّةً بعد مرّة.
  String? _aiLabel(dynamic raw) {
    if (raw is! Map) return null;
    final ai = Map<String, dynamic>.from(raw);
    if (ai['subscribed'] == true) {
      final until = ai['expiresAt'];
      return until == null
          ? '✦ شيخي AI: مشترك'
          : '✦ شيخي AI: مشترك حتى ${_fmt(until)}';
    }
    final minutes = (ai['creditMinutes'] as num?)?.toInt() ?? 0;
    final seconds = (ai['creditSeconds'] as num?)?.toInt() ?? 0;
    if (seconds <= 0) return null;
    // من بقيت له ثوانٍ لا يُقال له «صفر دقيقة»
    return minutes > 0
        ? '✦ شيخي AI: $minutes دقيقة'
        : '✦ شيخي AI: $seconds ثانية';
  }

  /**
   * **كلمةُ سرٍّ جديدةٍ لمن نسي كلمتَه.**
   *
   * فـ«تغيير كلمة السر» من داخل الحساب يشترط القديمة — وهو شرطٌ في
   * موضعه (من ترك جهازَه مفتوحاً لحظةً أُخذ حسابُه)، ولكنّه يسدّ البابَ
   * على الناسي، فلا يبقى له إلّا أن يتواصل مع المطوّر.
   *
   * **والقديمةُ لا تُقرأ**: هي مُجزَّأةٌ بـbcrypt لا تُفَكّ. وإنّما
   * تُكتب جديدةٌ فوقها، **وتُنهى جلساتُه كلُّها** — فهذا بابُ «فقدتُها»،
   * واحتمالُ أن يكون غيرُ صاحبها قد دخلها قائم.
   */
  Future<void> _setPassword(String id, String name) async {
    final controller = TextEditingController();
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        scrollable: true,
        title: Text('كلمة سر جديدة لـ$name'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'تُكتب جديدةٌ بلا سؤالٍ عن القديمة — والقديمةُ لا تُقرأ. '
              'وتُنهى جلساتُ الحساب كلُّها وأجهزتُه المأذونة بالبصمة، '
              'فلا يبقى دخولٌ إلّا بالجديدة.',
              style: TextStyle(fontSize: 12, color: Colors.grey),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'كلمة السر الجديدة',
                helperText: '6 أحرف على الأقل — أبلِغْه بها ليُغيّرها',
                helperMaxLines: 2,
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('تعيين')),
        ],
      ),
    );
    final value = controller.text;
    controller.dispose();
    if (go != true || !mounted) return;

    if (value.length < 6) {
      showAppSnackBar(context, 'كلمة السر 6 أحرف على الأقل', isError: true);
      return;
    }
    final provider = context.read<DeveloperProvider>();
    final err = await provider.setAccountPassword(id, value);
    if (!mounted) return;
    showAppSnackBar(
      context,
      err ?? 'عُيّنت كلمةُ سرٍّ جديدة لـ$name — وأُنهيت جلساتُه',
      isError: err != null,
    );
  }

  Future<void> _act(
      Map<String, dynamic> user, String action) async {
    final provider = context.read<DeveloperProvider>();
    final id = '${user['_id']}';
    final name = '${user['name'] ?? ''}';
    final owned = List<String>.from(user['ownedInstitutes'] ?? const []);
    final profiles = user['profilesCount'] ?? 0;
    String? err;

    switch (action) {
      case 'set-password':
        await _setPassword(id, name);
        return;
      case 'freeze':
        if (!await _ask('تجميد الحساب',
            'لن يستطيع «$name» الدخول حتى تفكّ التجميد. بياناته تبقى كما هي.')) {
          return;
        }
        err = await provider.freezeAccount(id);
        break;

      case 'unfreeze':
        err = await provider.unfreezeAccount(id);
        break;

      case 'schedule-delete':
        if (!await _ask(
            'حذف بعد 30 يوماً',
            'سيُجمَّد حساب «$name» فوراً ويُحذف نهائياً بعد 30 يوماً '
                'مع كل بياناته. يمكنك إلغاء الطلب خلال المهلة.')) {
          return;
        }
        err = await provider.scheduleAccountDeletion(id);
        break;

      case 'cancel-delete':
        err = await provider.cancelAccountDeletion(id);
        break;

      case 'delete-now':
        final extra = StringBuffer();
        if (profiles is num && profiles > 0) {
          extra.write('\n• $profiles ملفاً فرعياً');
        }
        if (owned.isNotEmpty) {
          extra.write('\n• ${owned.length == 1 ? 'دار' : '${owned.length} دور'}: '
              '${owned.join('، ')} — بكل بياناتها وأعضائها');
        }
        if (!await _ask(
            'حذف نهائي فوري',
            'سيُحذف حساب «$name» وكل بياناته الآن ولا يمكن التراجع.'
                '${extra.isEmpty ? '' : '\n\nسيُحذف أيضاً:$extra'}')) {
          return;
        }
        err = await provider.deleteAccountNow(id);
        break;

      case 'grant-ai':
        // لا سؤالَ قبله: المنحُ لا يُتلف شيئاً، والحوارُ نفسُه يسأل
        await _grantAi(user);
        return;

      default:
        return;
    }

    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم تنفيذ الإجراء', isError: err != null);
  }

  /// منحُ رصيد «شيخي AI» أو اشتراكه — أو سحبُه بالسالب.
  Future<void> _grantAi(Map<String, dynamic> user) async {
    final choice = await showDialog<({int? minutes, int? months})>(
      context: context,
      builder: (_) => _GrantAiDialog(name: '${user['name'] ?? ''}'),
    );
    if (choice == null || !mounted) return;

    final err = await context.read<DeveloperProvider>().grantAi(
          '${user['_id']}',
          minutes: choice.minutes,
          months: choice.months,
        );
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم المنح', isError: err != null);
  }

  Future<bool> _ask(String title, String message) => showConfirmDialog(
        context,
        title: title,
        message: message,
        confirmText: 'تأكيد',
        isDestructive: true,
      );

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 4),
          child: TextField(
            controller: _searchController,
            decoration: InputDecoration(
              isDense: true,
              prefixIcon: const Icon(Icons.search),
              hintText: 'بحث بالاسم أو رقم الهاتف',
              suffixIcon: _searchController.text.isEmpty
                  ? null
                  : IconButton(
                      icon: const Icon(Icons.clear),
                      onPressed: () {
                        _searchController.clear();
                        context.read<DeveloperProvider>().fetchAccounts(search: '');
                        setState(() {});
                      },
                    ),
            ),
            onChanged: (_) => setState(() {}),
            onSubmitted: (v) => context
                .read<DeveloperProvider>()
                .fetchAccounts(search: v.trim()),
          ),
        ),
        Expanded(
          child: Consumer<DeveloperProvider>(
            builder: (context, provider, child) {
              if (provider.accountsLoading && provider.accounts.isEmpty) {
                return const Center(child: CircularProgressIndicator());
              }
              if (provider.accounts.isEmpty) {
                return const EmptyState(
                  icon: Icons.person_search_outlined,
                  message: 'لا حسابات مطابقة',
                );
              }
              return RefreshIndicator(
                onRefresh: provider.fetchAccounts,
                child: ListView.builder(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.all(8),
                  itemCount: provider.accounts.length,
                  itemBuilder: (context, i) {
                    final u = provider.accounts[i];
                    final active = u['isActive'] == true;
                    final scheduled = u['deletionScheduledFor'];
                    final owned = List<String>.from(
                        u['ownedInstitutes'] ?? const []);
                    final memberships =
                        List<Map<String, dynamic>>.from(
                            (u['institutes'] as List? ?? const [])
                                .map((e) => Map<String, dynamic>.from(e)));
                    final isDev = u['isPlatformAdmin'] == true;

                    return Card(
                      child: ListTile(
                        isThreeLine: true,
                        leading: CircleAvatar(
                          backgroundColor: (scheduled != null
                                  ? Colors.red
                                  : active
                                      ? AppTheme.primaryColor
                                      : Colors.orange)
                              .withValues(alpha: 0.12),
                          child: Icon(
                            scheduled != null
                                ? Icons.delete_forever
                                : active
                                    ? Icons.person
                                    : Icons.lock_outline,
                            color: scheduled != null
                                ? Colors.red
                                : active
                                    ? AppTheme.primaryColor
                                    : Colors.orange,
                          ),
                        ),
                        title: Row(
                          children: [
                            Flexible(
                              child: Text('${u['name'] ?? ''}',
                                  style: const TextStyle(
                                      fontWeight: FontWeight.bold),
                                  overflow: TextOverflow.ellipsis),
                            ),
                            if (isDev)
                              const Padding(
                                padding: EdgeInsets.only(right: 6),
                                child: Icon(Icons.verified_user,
                                    size: 15, color: AppTheme.accentColor),
                              ),
                          ],
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('${u['phoneNumber'] ?? '—'}',
                                textDirection: TextDirection.ltr,
                                style: const TextStyle(fontSize: 12)),
                            if (memberships.isNotEmpty)
                              Text(
                                memberships
                                    .map((m) =>
                                        '${m['name']} (${AppConstants.roleName('${m['role']}')})')
                                    .join('، '),
                                style: const TextStyle(fontSize: 11),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                              ),
                            if (owned.isNotEmpty)
                              Text('يملك: ${owned.join('، ')}',
                                  style: const TextStyle(
                                      fontSize: 11,
                                      color: AppTheme.secondaryColor)),
                            if (_aiLabel(u['ai']) != null)
                              Text(_aiLabel(u['ai'])!,
                                  style: const TextStyle(
                                      fontSize: 11,
                                      color: AppTheme.accentColor,
                                      fontWeight: FontWeight.bold)),
                            if (scheduled != null)
                              Text('⚠️ حذف نهائي بتاريخ ${_fmt(scheduled)}',
                                  style: const TextStyle(
                                      fontSize: 12,
                                      color: Colors.red,
                                      fontWeight: FontWeight.bold))
                            else if (!active)
                              const Text('مجمَّد',
                                  style: TextStyle(
                                      fontSize: 12, color: Colors.orange)),
                          ],
                        ),
                        trailing: PopupMenuButton<String>(
                                tooltip: 'إجراءات الحساب',
                                onSelected: (v) => _act(u, v),
                                itemBuilder: (_) => [
                                  // المنحُ يُعرض للجميع — والمطوّرُ أوّلُ
                                  // من يمنح نفسَه ليجرّب الميزة
                                  const PopupMenuItem(
                                    value: 'grant-ai',
                                    child: Row(children: [
                                      Icon(Icons.auto_awesome,
                                          size: 20,
                                          color: AppTheme.accentColor),
                                      SizedBox(width: 8),
                                      Text('منح رصيد شيخي AI'),
                                    ]),
                                  ),
                                  // **ومن نسي كلمةَ سره**: تُعيَّن له
                                  // جديدةٌ بلا القديمة — وهي لا تُقرأ
                                  // ولا تُردّ، إنّما تُكتب فوقها
                                  const PopupMenuItem(
                                    value: 'set-password',
                                    child: Row(children: [
                                      Icon(Icons.key_outlined,
                                          size: 20,
                                          color: AppTheme.primaryColor),
                                      SizedBox(width: 8),
                                      Text('تعيين كلمة سر جديدة'),
                                    ]),
                                  ),
                                  // وما سواه لا يُوجَّه إلى مطوّرٍ: لا
                                  // يُجمّد نفسَه ولا يحذفها
                                  if (!isDev && scheduled == null)
                                    PopupMenuItem(
                                      value: active ? 'freeze' : 'unfreeze',
                                      child: Row(children: [
                                        Icon(
                                            active
                                                ? Icons.lock_outline
                                                : Icons.lock_open,
                                            size: 20,
                                            color: active
                                                ? Colors.orange
                                                : Colors.green),
                                        const SizedBox(width: 8),
                                        Text(active
                                            ? 'تجميد الحساب'
                                            : 'فك التجميد'),
                                      ]),
                                    ),
                                  if (!isDev && scheduled == null)
                                    const PopupMenuItem(
                                      value: 'schedule-delete',
                                      child: Row(children: [
                                        Icon(Icons.schedule,
                                            size: 20, color: Colors.orange),
                                        SizedBox(width: 8),
                                        Text('حذف بعد 30 يوماً'),
                                      ]),
                                    )
                                  else if (!isDev)
                                    const PopupMenuItem(
                                      value: 'cancel-delete',
                                      child: Row(children: [
                                        Icon(Icons.restore_from_trash,
                                            size: 20, color: Colors.green),
                                        SizedBox(width: 8),
                                        Text('إلغاء طلب الحذف'),
                                      ]),
                                    ),
                                  if (!isDev)
                                    const PopupMenuItem(
                                      value: 'delete-now',
                                      child: Row(children: [
                                        Icon(Icons.delete_forever,
                                            size: 20, color: Colors.red),
                                        SizedBox(width: 8),
                                        Text('حذف نهائي الآن',
                                            style:
                                                TextStyle(color: Colors.red)),
                                      ]),
                                    ),
                                ],
                              ),
                      ),
                    );
                  },
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

// ---------- تفصيل الفاتورة لدار بعينها ----------
/// «الأعضاء × سعر العضو شهرياً × الأشهر = الإجمالي» لكل باقة، بالأسعار
/// في تبويب الأسعار — تُحسب على الخادم فلا يتكرّر المنطق في مكانين.
class _BillingBreakdown extends StatelessWidget {
  final Object members;
  final Map quotes;
  const _BillingBreakdown({required this.members, required this.quotes});

  static const _labels = {
    'monthly': 'شهرية',
    'semiannual': 'نصف سنوية',
    'yearly': 'سنوية',
  };

  @override
  Widget build(BuildContext context) {
    final rows = _labels.entries
        .where((e) => quotes[e.key] is Map)
        .map((e) => MapEntry(e.value, quotes[e.key] as Map))
        .where((e) => e.value['enabled'] != false)
        .toList();

    if (rows.isEmpty) {
      return const SizedBox.shrink();
    }

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppTheme.primaryColor.withValues(alpha: 0.06),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.people_outline,
                  size: 18, color: AppTheme.primaryColor),
              const SizedBox(width: 6),
              Text('$members عضواً في الدار',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
            ],
          ),
          const Divider(height: 16),
          ...rows.map((e) {
            final q = e.value;
            final per = q['pricePerMember'] ?? 0;
            final months = q['months'] ?? 1;
            final cur = '${q['currency'] ?? ''}';
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                        '${e.key}  ($per $cur/عضو'
                        '${months == 1 ? '' : ' × $months'})',
                        style: const TextStyle(fontSize: 13)),
                  ),
                  Text('${q['total'] ?? 0} $cur',
                      style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          color: AppTheme.primaryColor)),
                ],
              ),
            );
          }),
          if (rows.any((e) => e.value['minimumApplied'] == true))
            const Padding(
              padding: EdgeInsets.only(top: 6),
              child: Text('بعض الباقات طُبِّق عليها الحد الأدنى للفاتورة',
                  style: TextStyle(fontSize: 11, color: Colors.orange)),
            ),
        ],
      ),
    );
  }
}

/// حوارُ منح رصيد «شيخي AI».
///
/// ودقائقُ أو أشهر، لا الاثنان معاً في الغالب: الدقائقُ رصيدٌ يُستهلك،
/// والأشهرُ مدّةٌ لا يُخصَم فيها شيء. وتُعرَض مقاديرُ جاهزة لأنّ المطوّر
/// يمنح الشيءَ نفسَه في الغالب، ويبقى الحقلُ لمن أراد غيرَها.
class _GrantAiDialog extends StatefulWidget {
  final String name;
  const _GrantAiDialog({required this.name});

  @override
  State<_GrantAiDialog> createState() => _GrantAiDialogState();
}

class _GrantAiDialogState extends State<_GrantAiDialog> {
  /// أدقائقَ نمنح أم أشهراً؟
  bool _byMinutes = true;
  final _controller = TextEditingController(text: '30');

  static const _minutePresets = [10, 30, 60, 120];
  static const _monthPresets = [1, 3, 6, 12];

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  int? get _value => int.tryParse(_controller.text.trim());

  @override
  Widget build(BuildContext context) {
    final presets = _byMinutes ? _minutePresets : _monthPresets;
    final unit = _byMinutes ? 'دقيقة' : 'شهر';
    final value = _value;

    return AlertDialog(
      title: const Text('منح رصيد شيخي AI'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('لـ«${widget.name}»',
                style: const TextStyle(fontWeight: FontWeight.bold)),
            const SizedBox(height: 14),
            SegmentedButton<bool>(
              segments: const [
                ButtonSegment(
                    value: true,
                    label: Text('رصيد بالدقائق'),
                    icon: Icon(Icons.timer_outlined, size: 18)),
                ButtonSegment(
                    value: false,
                    label: Text('اشتراك بالأشهر'),
                    icon: Icon(Icons.event_repeat, size: 18)),
              ],
              selected: {_byMinutes},
              onSelectionChanged: (s) => setState(() {
                _byMinutes = s.first;
                _controller.text = _byMinutes ? '30' : '1';
              }),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              children: [
                for (final p in presets)
                  ActionChip(
                    label: Text('$p'),
                    onPressed: () =>
                        setState(() => _controller.text = '$p'),
                  ),
              ],
            ),
            const SizedBox(height: 10),
            TextField(
              controller: _controller,
              keyboardType:
                  const TextInputType.numberWithOptions(signed: true),
              textDirection: TextDirection.ltr,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                labelText: unit,
                border: const OutlineInputBorder(),
                isDense: true,
                helperText: 'بالسالب يُسحَب — ولا ينزل الرصيد تحت الصفر',
                helperMaxLines: 2,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              _byMinutes
                  ? 'الرصيدُ يُخصَم بقدر ما يتكلّم، بالثانية.'
                  : 'الاشتراكُ مدّةٌ لا يُخصَم فيها شيء. والتجديدُ قبل '
                      'انقضائه يبني على ما بقي لا يهدمه.',
              style: TextStyle(fontSize: 11, color: Colors.grey[600], height: 1.5),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('إلغاء'),
        ),
        ElevatedButton(
          // لا يُمنَح صفرٌ ولا فراغ: الخادمُ يردّهما، والردُّ هنا أوضح
          onPressed: (value == null || value == 0)
              ? null
              : () => Navigator.pop(
                    context,
                    _byMinutes
                        ? (minutes: value, months: null)
                        : (minutes: null, months: value),
                  ),
          child: Text(value == null || value == 0
              ? 'حدّد مقداراً'
              : 'منح $value $unit'),
        ),
      ],
    );
  }
}
