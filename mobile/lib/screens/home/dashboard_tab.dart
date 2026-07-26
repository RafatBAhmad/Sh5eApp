import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/recitation_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/recitation_provider.dart';
import '../../providers/report_provider.dart';
import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// لوحة الرئيسية — محتوى مختلف حسب الدور
class DashboardTab extends StatefulWidget {
  const DashboardTab({super.key});

  @override
  State<DashboardTab> createState() => _DashboardTabState();
}

class _DashboardTabState extends State<DashboardTab> {
  Map<String, dynamic>? _banner; // إعلان الدار العام
  List<String> _rules = const []; // قوانين الدار

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadData());
  }

  Future<void> _loadData() async {
    final auth = context.read<AuthProvider>();
    final futures = <Future>[
      context.read<RecitationProvider>().fetchRecitations(refresh: true),
      _loadInstituteContent(),
    ];
    if (auth.user?.canManage == true) {
      futures.add(context.read<ReportProvider>().fetchInstituteStats());
    } else if (auth.user?.isStudent == true) {
      futures.add(
          context.read<ReportProvider>().fetchStudentReport(auth.user!.id));
    }
    await Future.wait(futures);
  }

  /// جلب الإعلان والقوانين من بيانات الدار
  Future<void> _loadInstituteContent() async {
    try {
      final res = await ApiService().get('/institutes/me', requiresAuth: true);
      if (res['success'] == true && mounted) {
        final data = res['data'] ?? {};
        setState(() {
          _banner = data['banner'] as Map<String, dynamic>?;
          _rules = (data['rules'] as List?)
                  ?.map((r) => (r['text'] ?? '').toString())
                  .where((t) => t.isNotEmpty)
                  .toList() ??
              const [];
        });
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.user!;

    return RefreshIndicator(
      onRefresh: _loadData,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // بطاقة الترحيب
            Card(
              color: AppTheme.primaryColor,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Row(
                  children: [
                    AppAvatar(
                      name: user.name,
                      imageData: user.avatar,
                      radius: 28,
                    ),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'مرحباً، ${user.name}',
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.bold,
                              color: Colors.white,
                            ),
                          ),
                          Text(
                            '${user.roleArabic}${user.instituteName != null ? ' — ${user.instituteName}' : ''}',
                            style: TextStyle(
                              color: Colors.white.withOpacity(0.85),
                              fontSize: 13,
                            ),
                          ),
                        ],
                      ),
                    ),
                    // شعار الدار الرسمي بجانب الترحيب
                    if (user.instituteLogo != null &&
                        user.instituteLogo!.isNotEmpty) ...[
                      const SizedBox(width: 12),
                      Container(
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          border: Border.all(
                              color: Colors.white.withValues(alpha: 0.6),
                              width: 2),
                        ),
                        child: AppAvatar(
                          name: user.instituteName ?? 'الدار',
                          imageData: user.instituteLogo,
                          radius: 24,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),

            // تنبيه المستحقات المالية / تجميد الحساب (للطالب)
            if (user.isStudent &&
                (user.accountFrozen || user.duesAmount > 0))
              _buildDuesAlert(user),

            // إعلان الدار العام (بانر أعلى الرئيسية)
            if (_banner != null && _banner!['active'] == true)
              _buildBanner(),

            // مدخل الإحصائيات الشاملة (متاح لكل الأدوار — النتائج محصورة حسب الدور)
            Card(
              child: ListTile(
                leading: const Icon(Icons.leaderboard_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('الإحصائيات والأوائل',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                subtitle: Text(
                  user.isStudent
                      ? 'تابع ترتيبك في الحفظ والحضور والسلوك'
                      : user.isParent
                          ? 'تابع أداء أبنائك'
                          : 'أفضل الطلاب في الحفظ والحضور والسلوك',
                  style: const TextStyle(fontSize: 12),
                ),
                trailing: const Icon(Icons.chevron_left),
                onTap: () => context.push('/statistics'),
              ),
            ),
            const SizedBox(height: 12),

            // إحصائيات المشرف
            if (user.canManage) _buildAdminStats(),

            // تقدم الطالب
            if (user.isStudent) _buildStudentProgress(),

            const SizedBox(height: 12),

            // التسميعات القادمة
            _buildUpcomingRecitations(),

            // قوانين وقواعد الدار
            if (_rules.isNotEmpty) _buildRules(),
          ],
        ),
      ),
    );
  }

  /// تنبيه المستحقات المالية / التجميد للطالب
  Widget _buildDuesAlert(user) {
    final frozen = user.accountFrozen == true;
    return Card(
      color: frozen ? Colors.red[50] : Colors.orange[50],
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Icon(frozen ? Icons.lock_outline : Icons.account_balance_wallet_outlined,
                color: frozen ? Colors.red : Colors.orange[800]),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    frozen ? 'حسابك مجمّد' : 'عليك مستحقات مالية',
                    style: TextStyle(
                        fontWeight: FontWeight.bold,
                        color: frozen ? Colors.red[900] : Colors.orange[900]),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'المبلغ المستحق: ${user.duesAmount}'
                    '${user.duesNote.isNotEmpty ? '\n${user.duesNote}' : ''}'
                    '${frozen ? '\nيرجى السداد ومراجعة إدارة الدار لفك التجميد' : ''}',
                    style: const TextStyle(fontSize: 13),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// بانر الإعلان العام
  Widget _buildBanner() {
    final title = (_banner!['title'] ?? '').toString();
    final body = (_banner!['body'] ?? '').toString();
    return Card(
      color: AppTheme.accentColor.withValues(alpha: 0.12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.campaign_outlined, color: AppTheme.accentColor),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (title.isNotEmpty)
                    Text(title,
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                  if (body.isNotEmpty) ...[
                    if (title.isNotEmpty) const SizedBox(height: 4),
                    Text(body, style: const TextStyle(fontSize: 13)),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  /// قسم قوانين وقواعد الدار
  Widget _buildRules() {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.gavel_outlined, color: AppTheme.primaryColor, size: 20),
                const SizedBox(width: 8),
                const Text('قوانين الدار',
                    style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
              ],
            ),
            const SizedBox(height: 8),
            ..._rules.asMap().entries.map((e) => Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${e.key + 1}. ',
                          style: const TextStyle(fontWeight: FontWeight.bold)),
                      Expanded(child: Text(e.value)),
                    ],
                  ),
                )),
          ],
        ),
      ),
    );
  }

  Widget _buildAdminStats() {
    return Consumer<ReportProvider>(
      builder: (context, reports, child) {
        final stats = reports.instituteStats;
        if (stats == null) {
          return const Card(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            ),
          );
        }

        return Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: StatCard(
                    title: 'الطلاب',
                    value: '${stats['students'] ?? 0}',
                    icon: Icons.school_outlined,
                    color: AppTheme.primaryColor,
                  ),
                ),
                Expanded(
                  child: StatCard(
                    title: 'المشايخ',
                    value: '${stats['teachers'] ?? 0}',
                    icon: Icons.person_outlined,
                    color: AppTheme.accentColor,
                  ),
                ),
                Expanded(
                  child: StatCard(
                    title: 'الحلقات',
                    value: '${stats['groups'] ?? 0}',
                    icon: Icons.groups_outlined,
                    color: Colors.teal,
                  ),
                ),
              ],
            ),
            Row(
              children: [
                Expanded(
                  child: StatCard(
                    title: 'تسميعات قادمة',
                    value: '${stats['pendingRecitations'] ?? 0}',
                    icon: Icons.event_outlined,
                    color: Colors.orange,
                  ),
                ),
                Expanded(
                  child: StatCard(
                    title: 'شهادات بانتظار الطباعة',
                    value: '${stats['pendingCertificates'] ?? 0}',
                    icon: Icons.print_outlined,
                    color: Colors.purple,
                    onTap: () => context.push('/certificates'),
                  ),
                ),
              ],
            ),
          ],
        );
      },
    );
  }

  Widget _buildStudentProgress() {
    return Consumer<ReportProvider>(
      builder: (context, reports, child) {
        final report = reports.studentReport;
        if (report == null) return const SizedBox.shrink();

        final memorization = report['memorization'] ?? {};
        final partsCount = memorization['partsPassedCount'] ?? 0;
        final progress = (memorization['progressPercent'] ?? 0).toDouble();

        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'تقدمك في الحفظ',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                ),
                const SizedBox(height: 12),
                LinearProgressIndicator(
                  value: progress / 100,
                  minHeight: 12,
                  borderRadius: BorderRadius.circular(6),
                  backgroundColor: Colors.grey[200],
                  valueColor: const AlwaysStoppedAnimation<Color>(
                      AppTheme.primaryColor),
                ),
                const SizedBox(height: 8),
                Text(
                  'أتممت $partsCount من 30 جزءاً ($progress%)',
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildUpcomingRecitations() {
    return Consumer<RecitationProvider>(
      builder: (context, recitationProvider, child) {
        final upcoming = recitationProvider.recitations
            .where((r) => r.status == 'scheduled' || r.status == 'rescheduled')
            .take(5)
            .toList();

        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'التسميعات القادمة',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                ),
                const SizedBox(height: 8),
                if (recitationProvider.isLoading)
                  const Center(
                    child: Padding(
                      padding: EdgeInsets.all(16),
                      child: CircularProgressIndicator(),
                    ),
                  )
                else if (upcoming.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(16),
                    child: Center(child: Text('لا توجد تسميعات قادمة')),
                  )
                else
                  ...upcoming.map((r) => _RecitationTile(recitation: r)),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _RecitationTile extends StatelessWidget {
  final Recitation recitation;

  const _RecitationTile({required this.recitation});

  @override
  Widget build(BuildContext context) {
    final dateStr =
        intl.DateFormat('yyyy/MM/dd').format(recitation.scheduledDate);

    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: const CircleAvatar(
        backgroundColor: Color(0x1A2E7D32),
        child: Icon(Icons.menu_book, color: AppTheme.primaryColor),
      ),
      title: Text(
        '${recitation.studentName} — ${recitation.parts.length} جزء',
        style: const TextStyle(fontWeight: FontWeight.w600),
      ),
      subtitle: Text(
          '$dateStr • ${recitation.scheduledTime} • الشيخ ${recitation.teacherName}'),
      trailing: const Icon(Icons.chevron_left),
      onTap: () => context.push('/recitations/${recitation.id}'),
    );
  }
}
