import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../providers/developer_provider.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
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
      length: 6,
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
              Tab(text: 'إنشاء حساب', icon: Icon(Icons.person_add_outlined, size: 20)),
              Tab(text: 'إشعار عام', icon: Icon(Icons.campaign_outlined, size: 20)),
            ],
          ),
        ),
        body: const TabBarView(
          children: [
            _OverviewTab(),
            _PendingTab(),
            _InstitutesTab(),
            _PricingTab(),
            _CreateAccountTab(),
            _BroadcastTab(),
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
            padding: const EdgeInsets.all(12),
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
              // عدّاد الأيام المتبقية (سالب = منتهٍ)
              final daysLeft = expiresAt == null
                  ? null
                  : expiresAt.difference(DateTime.now()).inDays;

              return Card(
                child: ListTile(
                  leading: CircleAvatar(
                    backgroundColor: (suspended ? Colors.red : _planColor(plan)).withOpacity(0.12),
                    child: Icon(
                      suspended ? Icons.block : Icons.mosque,
                      color: suspended ? Colors.red : _planColor(plan),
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
        final plan = await _pickPlan(context, name);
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

      default:
        return;
    }

    if (!context.mounted) return;
    showAppSnackBar(context, err ?? 'تم تنفيذ الإجراء', isError: err != null);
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

  /// اختيار الباقة المراد تفعيلها
  Future<String?> _pickPlan(BuildContext context, String instName) async {
    return showDialog<String>(
      context: context,
      builder: (ctx) => SimpleDialog(
        title: Text('تفعيل باقة لـ «$instName»'),
        children: const [
          ('monthly', 'شهرية (شهر)', Icons.calendar_view_month),
          ('semiannual', 'نصف سنوية (6 أشهر)', Icons.date_range),
          ('yearly', 'سنوية (12 شهراً)', Icons.calendar_today),
          ('free', 'مجانية (منحة)', Icons.card_giftcard),
        ]
            .map((e) => _PlanOption(value: e.$1, label: e.$2, icon: e.$3))
            .toList(),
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

    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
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
              decoration: const InputDecoration(
                labelText: 'الدار (اختياري)',
                prefixIcon: Icon(Icons.mosque_outlined),
              ),
              items: [
                const DropdownMenuItem<String?>(
                    value: null, child: Text('بدون دار')),
                ...institutes.map((i) => DropdownMenuItem<String?>(
                    value: i['_id'], child: Text(i['name'] ?? ''))),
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

    return RefreshIndicator(
      onRefresh: () => context.read<DeveloperProvider>().fetchPending(),
      child: pending.isEmpty
          ? ListView(
              children: const [
                SizedBox(height: 120),
                Icon(Icons.inbox_outlined, size: 64, color: Colors.grey),
                SizedBox(height: 12),
                Center(child: Text('لا توجد طلبات إنشاء دور')),
              ],
            )
          : ListView.builder(
              padding: const EdgeInsets.all(12),
              itemCount: pending.length,
              itemBuilder: (context, i) {
                final r = pending[i];
                final by = (r['requestedBy'] as Map?) ?? {};
                return Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(r['name'] ?? '',
                            style: const TextStyle(
                                fontSize: 16, fontWeight: FontWeight.bold)),
                        const SizedBox(height: 4),
                        Text(
                          'الطالب: ${by['name'] ?? '—'} • ${by['phoneNumber'] ?? ''}',
                          style: TextStyle(
                              fontSize: 12, color: Colors.grey[600]),
                          textDirection: TextDirection.rtl,
                        ),
                        if ((r['description'] ?? '').toString().isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Text(r['description'],
                              style: const TextStyle(fontSize: 13)),
                        ],
                        const SizedBox(height: 10),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            TextButton.icon(
                              style: TextButton.styleFrom(
                                  foregroundColor: Colors.red),
                              icon: const Icon(Icons.close),
                              label: const Text('رفض'),
                              onPressed: () => _reject(r['id']),
                            ),
                            const SizedBox(width: 8),
                            ElevatedButton.icon(
                              icon: const Icon(Icons.check),
                              label: const Text('موافقة'),
                              onPressed: () => _approve(r['id']),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                );
              },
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

/// خيار باقة داخل حوار التفعيل
class _PlanOption extends StatelessWidget {
  final String value;
  final String label;
  final IconData icon;
  const _PlanOption(
      {required this.value, required this.label, required this.icon});

  @override
  Widget build(BuildContext context) {
    return SimpleDialogOption(
      onPressed: () => Navigator.pop(context, value),
      child: Row(
        children: [
          Icon(icon, color: AppTheme.primaryColor, size: 20),
          const SizedBox(width: 10),
          Text(label, style: const TextStyle(fontSize: 15)),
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
        _priceC[key]!.text = '${p['pricePerStudent'] ?? 0}';
        _currencyC[key]!.text = '${p['currency'] ?? 'ILS'}';
        _enabled[key] = p['enabled'] != false;
      }
      _trialC.text = '${s['trialDays'] ?? 7}';
      _graceC.text = '${s['graceHours'] ?? 72}';
      _deletionC.text = '${s['deletionGraceDays'] ?? 30}';
      _noticeC.text = '${s['expiryNoticeDays'] ?? 3}';
      _minChargeC.text = '${s['minimumCharge'] ?? 0}';
      _whatsappC.text = '${s['contactWhatsapp'] ?? ''}';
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
            'pricePerStudent': num.tryParse(_priceC[key]!.text.trim()) ?? 0,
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
          const Text('السعر لكل طالب',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 4),
          Text('السعر هو للطالب الواحد لكامل مدة الباقة. الفاتورة = عدد '
              'الطلاب النشِطين × السعر.',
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
                                  labelText: 'سعر الطالب', isDense: true),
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
