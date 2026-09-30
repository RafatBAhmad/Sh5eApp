import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart' as intl;
import 'package:provider/provider.dart';

import '../../models/recitation_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/recitation_provider.dart';
import '../../providers/report_provider.dart';
import '../../services/api_service.dart';
import '../../utils/time_format.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';
import '../../widgets/next_session_card.dart';
import '../../widgets/ui_kit.dart';

/// لوحة الرئيسية — محتوى مختلف حسب الدور
class DashboardTab extends StatefulWidget {
  const DashboardTab({super.key});

  @override
  State<DashboardTab> createState() => _DashboardTabState();
}

class _DashboardTabState extends State<DashboardTab> {
  /// إعلانات الدار المُفعَّلة — تُعرض بطاقاتٍ متتالية
  List<Map<String, dynamic>> _banners = const [];
  List<String> _rules = const []; // قوانين الدار

  final _bannerPage = PageController();
  Timer? _bannerTimer;
  int _bannerIndex = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadData());
  }

  @override
  void dispose() {
    _bannerTimer?.cancel();
    _bannerPage.dispose();
    super.dispose();
  }

  /// التبديل التلقائي كل عشر ثوانٍ — ولا يبدأ لإعلانٍ واحد: بطاقةٌ
  /// وحيدة «تنتقل» إلى نفسها حركةً بلا معنى
  void _armBannerTimer() {
    _bannerTimer?.cancel();
    if (_banners.length < 2) return;
    _bannerTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (!mounted || !_bannerPage.hasClients) return;
      final next = (_bannerIndex + 1) % _banners.length;
      _bannerPage.animateToPage(
        next,
        duration: const Duration(milliseconds: 400),
        curve: Curves.easeInOut,
      );
    });
  }

  Future<void> _loadData() async {
    final auth = context.read<AuthProvider>();
    final futures = <Future>[
      context.read<RecitationProvider>().fetchRecitations(refresh: true),
      _loadInstituteContent(),
      // واجب الحلقة القادمة — يعني كل منتسب لحلقة
      _loadAssignment(),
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
          // القائمة أولاً، وإلا فالإعلان المفرد — خادمٌ لم يُحدَّث بعد
          // لا يرسل إلا هو
          final list = data['banners'];
          if (list is List && list.isNotEmpty) {
            _banners = list
                .map((b) => Map<String, dynamic>.from(b as Map))
                .where((b) => b['active'] != false)
                .toList();
          } else {
            final one = data['banner'] as Map<String, dynamic>?;
            _banners = (one != null && one['active'] == true) ? [one] : const [];
          }
          _bannerIndex = 0;
          // القائمة قد تصغر إلى واحدٍ فيلزم إيقاف المؤقّت، أو تكبر
          // فيلزم تسليحه — و`_armBannerTimer` تفعل الأمرين
          _bannerTimer?.cancel();
          _bannerTimer = null;
          _rules = (data['rules'] as List?)
                  ?.map((r) => (r['text'] ?? '').toString())
                  .where((t) => t.isNotEmpty)
                  .toList() ??
              const [];
        });
      }
    } catch (_) {}
  }

  /// واجب الحلقة القادمة الذي حدده الشيخ لهذا العضو
  Map<String, dynamic>? _assignment;

  /// «علامتك في آخر لقاء» — سطرٌ واحد من حفظٍ ومراجعةٍ وتقييم، أو فارغ
  /// إن لم تُسجَّل علامة بعد.
  ///
  /// العلامة من ١٠٠ كما يضعها الشيخ، والتقييم نجومٌ من خمس.
  String get _lastSessionLine {
    final last = (_assignment?['lastSession'] as Map?) ?? const {};
    final parts = <String>[];
    final mem = (last['memorization'] as Map?)?['grade'];
    final rev = (last['review'] as Map?)?['grade'];
    final rating = last['rating'];
    if (mem != null) parts.add('حفظ $mem');
    if (rev != null) parts.add('مراجعة $rev');
    // num لا int: التقييم قد يصل ٤ أو ٤٫٠ حسب ما خزّنته القاعدة
    final stars = num.tryParse('$rating')?.round() ?? 0;
    if (stars > 0) parts.add('التقييم ${'★' * stars}');
    return parts.isEmpty ? '' : 'علامتك في آخر لقاء: ${parts.join(' • ')}';
  }

  Future<void> _loadAssignment() async {
    try {
      final res = await ApiService()
          .get('/attendance/my-assignment', requiresAuth: true);
      if (res['success'] == true && mounted) {
        final data = res['data'];
        setState(() => _assignment =
            data == null ? null : Map<String, dynamic>.from(data));
      }
    } catch (_) {}
  }

  /// قائمة سريعة لملفات الحساب من الشاشة الرئيسية: اضغط صورتك أو اسمك
  /// فتظهر بقية الملفات لتبدّل بينها بضغطة، مع مدخل لإضافة ملف جديد.
  Future<void> _openProfileSwitcher() async {
    final auth = context.read<AuthProvider>();
    await auth.loadProfiles();
    if (!mounted) return;

    final profiles = auth.profiles;
    final activeId = auth.user?.id;

    await showAppSheet(
      context,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text('ملفات الحساب',
                  style:
                      TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            const Divider(height: 1),
            ...profiles.map((p) {
              final isActive = '${p['id']}' == activeId;
              return ListTile(
                leading: AppAvatar(
                    name: '${p['name']}',
                    imageData: p['avatar'],
                    radius: 18),
                title: Text('${p['name']}'),
                subtitle: Text(
                  '${AppConstants.roleName('${p['role']}')}'
                  '${p['instituteName'] != null ? ' — ${p['instituteName']}' : ''}',
                  style: const TextStyle(fontSize: 12),
                ),
                trailing: isActive
                    ? const Icon(Icons.check_circle,
                        color: AppTheme.primaryColor)
                    : const Icon(Icons.swap_horiz),
                onTap: isActive
                    ? null
                    : () async {
                        Navigator.pop(sheetContext);
                        await auth.switchProfile(
                            p['isOwner'] == true ? null : '${p['id']}');
                        if (!mounted) return;
                        showAppSnackBar(context, 'تم التبديل إلى ${p['name']}');
                        _loadData();
                      },
              );
            }),
            const Divider(height: 1),
            ListTile(
              leading: const Icon(Icons.person_add_alt,
                  color: AppTheme.primaryColor),
              title: const Text('إضافة ملف جديد'),
              subtitle: const Text('لأخ أو ابن يشترك معك في الحساب نفسه',
                  style: TextStyle(fontSize: 12)),
              onTap: () {
                Navigator.pop(sheetContext);
                context.push('/profiles');
              },
            ),
          ],
        ),
      ),
    );
  }

  /// ولي الأمر يفتح تقرير تقدم أبنائه:
  /// ابن واحد → مباشرة، عدّة أبناء → قائمة اختيار.
  Future<void> _openChildrenReports() async {
    final auth = context.read<AuthProvider>();
    final report = context.read<ReportProvider>();
    final parentId = auth.user?.id;
    if (parentId == null) return;

    final children = await report.fetchChildren(parentId);
    if (!mounted) return;

    if (children.isEmpty) {
      showAppSnackBar(context, 'لا يوجد أبناء مرتبطون بحسابك', isError: true);
      return;
    }

    if (children.length == 1) {
      final c = children.first;
      context.push(
          '/reports/student/${c['id']}?name=${Uri.encodeComponent(c['name'] ?? '')}');
      return;
    }

    final selected = await showAppSheet<Map<String, dynamic>>(
      context,
      showDragHandle: true,
      builder: (_) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text('اختر الابن لعرض تقريره',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
            ),
            const Divider(height: 1),
            ...children.map((c) => ListTile(
                  leading: CircleAvatar(
                    child: Text((c['name'] as String?)?.isNotEmpty == true
                        ? (c['name'] as String)[0]
                        : '؟'),
                  ),
                  title: Text(c['name'] ?? ''),
                  subtitle:
                      c['phoneNumber'] != null ? Text(c['phoneNumber']) : null,
                  trailing: const Icon(Icons.chevron_left),
                  onTap: () => Navigator.pop(context, c),
                )),
          ],
        ),
      ),
    );

    if (selected == null || !mounted) return;
    context.push(
        '/reports/student/${selected['id']}?name=${Uri.encodeComponent(selected['name'] ?? '')}');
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
            // بطاقة الترحيب — تدرّج أخضر مع زخرفة إسلامية خفيفة
            FadeInUp(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(AppTheme.radiusXl),
                child: Container(
                  decoration: const BoxDecoration(
                    gradient: LinearGradient(
                      colors: AppTheme.primaryGradient,
                      begin: Alignment.topRight,
                      end: Alignment.bottomLeft,
                    ),
                  ),
                  child: PatternBackground(
                    opacity: 0.08,
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Row(
                        children: [
                          // الصورة والاسم: ضغطة تفتح ملفات الحساب للتبديل
                          InkWell(
                            borderRadius: BorderRadius.circular(40),
                            onTap: _openProfileSwitcher,
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                AppAvatar(
                                    name: user.name,
                                    imageData: user.avatar,
                                    radius: 28),
                                const Padding(
                                  padding: EdgeInsets.only(right: 2),
                                  child: Icon(Icons.expand_more,
                                      color: Colors.white70, size: 18),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: InkWell(
                              onTap: _openProfileSwitcher,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text('مرحباً، ${user.name}',
                                      style: const TextStyle(
                                          fontSize: 18,
                                          fontWeight: FontWeight.bold,
                                          color: Colors.white)),
                                  Text(
                                    '${user.roleArabic}${user.instituteName != null ? ' — ${user.instituteName}' : ''}',
                                    style: TextStyle(
                                        color: Colors.white
                                            .withValues(alpha: 0.85),
                                        fontSize: 13),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          if (user.instituteLogo != null &&
                              user.instituteLogo!.isNotEmpty) ...[
                            const SizedBox(width: 12),
                            Container(
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                border: Border.all(
                                    color:
                                        Colors.white.withValues(alpha: 0.6),
                                    width: 2),
                              ),
                              child: AppAvatar(
                                  name: user.instituteName ?? 'الدار',
                                  imageData: user.instituteLogo,
                                  radius: 24),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 12),

            // عدّاد الحلقة القادمة — لمن له حلقة، أياً كان دوره:
            // الشيخ يحضرها كما يحضرها طلابه
            const FadeInUp(
              delay: Duration(milliseconds: 50),
              child: NextSessionCard(),
            ),

            // تنبيه المستحقات المالية / تجميد الحساب (للطالب)
            if (user.isStudent &&
                (user.accountFrozen || user.duesAmount > 0))
              FadeInUp(delay: const Duration(milliseconds: 60),
                  child: _buildDuesAlert(user)),

            // واجب الحلقة القادمة الذي حدده الشيخ
            // تظهر البطاقة بالعلامة وحدها أيضاً: قد يضع الشيخ العلامة
            // ولا يكتب واجباً، فتبقى علامة الطالب محجوبةً عنه بلا سبب
            if (_assignment != null &&
                ('${_assignment!['memorization'] ?? ''}'.isNotEmpty ||
                    '${_assignment!['review'] ?? ''}'.isNotEmpty ||
                    _lastSessionLine.isNotEmpty))
              FadeInUp(
                delay: const Duration(milliseconds: 75),
                child: Card(
                  color: AppTheme.secondaryColor.withValues(alpha: 0.08),
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.assignment_turned_in_outlined,
                            color: AppTheme.secondaryColor),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // العنوان يتبع ما فيها: بطاقةٌ بلا واجبٍ
                              // عنوانها «واجب» تُوهم أن ثمّ واجباً
                              Text(
                                '${_assignment!['memorization'] ?? ''}'
                                            .isNotEmpty ||
                                        '${_assignment!['review'] ?? ''}'
                                            .isNotEmpty
                                    ? 'واجب الحلقة القادمة'
                                    : 'آخر لقاء',
                                style: const TextStyle(
                                    fontWeight: FontWeight.bold),
                              ),
                              if ('${_assignment!['memorization'] ?? ''}'
                                  .isNotEmpty)
                                Text('حفظ: ${_assignment!['memorization']}',
                                    style: const TextStyle(fontSize: 13)),
                              if ('${_assignment!['review'] ?? ''}'.isNotEmpty)
                                Text('مراجعة: ${_assignment!['review']}',
                                    style: const TextStyle(fontSize: 13)),
                              if ('${_assignment!['groupName'] ?? ''}'
                                  .isNotEmpty)
                                Text('حلقة ${_assignment!['groupName']}',
                                    style: TextStyle(
                                        fontSize: 11,
                                        color: Colors.grey[600])),
                              // علامة آخر لقاء بجانب المطلوب منه: كان
                              // الخادم يُرسلها ولا تُعرض، فيرى الطالب ما
                              // عليه ولا يرى ما ناله
                              if (_lastSessionLine.isNotEmpty) ...[
                                const Divider(height: 14),
                                Text(_lastSessionLine,
                                    style: const TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w600)),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),

            // المسابقات والأنشطة الخارجية
            FadeInUp(
              delay: const Duration(milliseconds: 85),
              child: Card(
                child: ListTile(
                  leading: const Icon(Icons.emoji_events_outlined,
                      color: Colors.amber),
                  title: const Text('المسابقات والأنشطة',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: const Text(
                      'حفظ المتون (الأربعين، الجزرية…) وأنشطة الدار',
                      style: TextStyle(fontSize: 12)),
                  trailing: const Icon(Icons.chevron_left),
                  onTap: () => context.push('/competitions'),
                ),
              ),
            ),

            // طالب الشهر — مدخل كالمسابقات: يُفتح بضغطة ولا يملأ الصفحة
            FadeInUp(
              delay: const Duration(milliseconds: 95),
              child: Card(
                child: ListTile(
                  leading: const Icon(Icons.workspace_premium_outlined,
                      color: Colors.amber),
                  title: const Text('طالب الشهر',
                      style: TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: const Text(
                      'أوائل الدار وحلقتك: حفظاً وكمّيةً وسلوكاً',
                      style: TextStyle(fontSize: 12)),
                  trailing: const Icon(Icons.chevron_left),
                  onTap: () => context.push('/awards'),
                ),
              ),
            ),

            // إعلانات الدار — بطاقاتٌ تُمرَّر وتنتقل وحدها
            if (_banners.isNotEmpty)
              FadeInUp(delay: const Duration(milliseconds: 90),
                  child: _buildBanners()),

            // حلقتي (للطالب) — من فيها ومحادثتها
            if ((user.isStudent || user.isParent) && user.groupId != null)
              FadeInUp(
                delay: const Duration(milliseconds: 105),
                child: Card(
                  color: AppTheme.primaryColor.withValues(alpha: 0.07),
                  child: ListTile(
                    // صورة الحلقة إن وُجدت، وإلا الأيقونة المعتادة
                    leading: AppAvatar(
                      name: user.groupName ?? '',
                      imageData: user.groupImage,
                      radius: 20,
                      fallbackIcon: Icons.groups,
                      viewable: user.groupImage != null,
                    ),
                    title: Text('حلقتي: ${user.groupName ?? ''}',
                        style: const TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: const Text(
                        'شيخ الحلقة وزملاؤك ومحادثة الحلقة',
                        style: TextStyle(fontSize: 12)),
                    trailing: const Icon(Icons.chevron_left),
                    onTap: () => context.push('/groups/${user.groupId}'),
                  ),
                ),
              ),

            // مدخل الإحصائيات الشاملة
            FadeInUp(
              delay: const Duration(milliseconds: 120),
              child: Card(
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
            ),
            // تقريري أنا — للطالب ولكل منتسب لحلقة ولو كان شيخاً أو مشرفاً.
            //
            // كان الطالب مستثنىً، فلا يبلغ علاماته ولا منحناها ولا كشف
            // ما بين تاريخين — وهو صاحبها. والخادم يُجيز «تقرير المرء عن
            // نفسه» لكل دور، فالحجب كان في الواجهة وحدها.
            if (user.isStudent || user.groupIds.isNotEmpty)
              FadeInUp(
                delay: const Duration(milliseconds: 130),
                child: Card(
                  child: ListTile(
                    leading: const Icon(Icons.menu_book_outlined,
                        color: AppTheme.primaryColor),
                    title: const Text('تقرير حفظي',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: const Text('علاماتك ومنحناها وحضورك وما أنجزت',
                        style: TextStyle(fontSize: 12)),
                    trailing: const Icon(Icons.chevron_left),
                    onTap: () => context.push(
                        '/reports/student/${user.id}'
                        '?name=${Uri.encodeComponent(user.name)}'),
                  ),
                ),
              ),

            // تقرير تقدم الأبناء — لولي الأمر ولكل من ارتبط به أبناء
            // (فالمشرف أو الشيخ قد يكون ولي أمر ابنه في الدار)
            if (user.isParent || user.hasChildren)
              FadeInUp(
                delay: const Duration(milliseconds: 135),
                child: Card(
                  child: ListTile(
                    leading: const Icon(Icons.menu_book_outlined,
                        color: AppTheme.primaryColor),
                    title: const Text('تقرير تقدم الأبناء',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: const Text('اعرض رحلة حفظ كل ابن وتفاصيل تسميعاته',
                        style: TextStyle(fontSize: 12)),
                    trailing: const Icon(Icons.chevron_left),
                    onTap: _openChildrenReports,
                  ),
                ),
              ),

            const SizedBox(height: 12),

            // إحصائيات المشرف
            if (user.canManage)
              FadeInUp(
                  delay: const Duration(milliseconds: 150),
                  child: _buildAdminStats()),

            // تقدم الطالب
            if (user.isStudent)
              FadeInUp(
                  delay: const Duration(milliseconds: 150),
                  child: _buildStudentProgress()),

            const SizedBox(height: 12),

            // التسميعات القادمة
            FadeInUp(
                delay: const Duration(milliseconds: 180),
                child: _buildUpcomingRecitations()),

            // قوانين وقواعد الدار
            if (_rules.isNotEmpty)
              FadeInUp(
                  delay: const Duration(milliseconds: 210),
                  child: _buildRules()),
          ],
        ),
      ),
    );
  }

  /// تنبيه المستحقات المالية / التجميد للطالب
  /// بطاقة المستحقات بتصميم بطاقة رصيد أنيقة (Credit Card style)
  Widget _buildDuesAlert(user) {
    final frozen = user.accountFrozen == true;
    final gradient = frozen
        ? const [Color(0xFF7A2E2E), Color(0xFFB0463A)]
        : AppTheme.goldGradient;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(AppTheme.radiusXl),
        child: Container(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: gradient,
              begin: Alignment.topRight,
              end: Alignment.bottomLeft,
            ),
          ),
          child: PatternBackground(
            opacity: 0.10,
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                          frozen
                              ? Icons.lock_rounded
                              : Icons.account_balance_wallet_rounded,
                          color: Colors.white, size: 20),
                      const SizedBox(width: 8),
                      Text(frozen ? 'حساب مجمّد' : 'مستحقات مالية',
                          style: TextStyle(
                              color: Colors.white.withValues(alpha: 0.9),
                              fontWeight: FontWeight.w600)),
                      const Spacer(),
                      const Icon(Icons.mosque_outlined,
                          color: Colors.white54, size: 22),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Text('${user.duesAmount}',
                      style: const TextStyle(
                          color: Colors.white,
                          fontSize: 34,
                          fontWeight: FontWeight.bold)),
                  Text('المبلغ المستحق',
                      style: TextStyle(
                          color: Colors.white.withValues(alpha: 0.75),
                          fontSize: 12)),
                  if (user.duesNote.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Text(user.duesNote,
                        style: TextStyle(
                            color: Colors.white.withValues(alpha: 0.9),
                            fontSize: 13)),
                  ],
                  if (frozen) ...[
                    const SizedBox(height: 10),
                    Text('يرجى السداد ومراجعة إدارة الدار لفك التجميد',
                        style: TextStyle(
                            color: Colors.white.withValues(alpha: 0.9),
                            fontSize: 12)),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  /// الإعلانات بطاقاتٍ متتالية: تُمرَّر باليد وتنتقل وحدها كل عشر ثوانٍ.
  ///
  /// ارتفاعٌ ثابت لا مرن: PageView يتطلّب حدّاً، وبطاقاتٌ متفاوتة الطول
  /// تجعل الصفحة تقفز مع كل انتقال.
  Widget _buildBanners() {
    // المؤقّت يُسلَّح بعد أن يُبنى الشريط: قبله لا عملاء لـPageController
    if (_bannerTimer == null && _banners.length > 1) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _armBannerTimer());
    }
    if (_banners.length == 1) return _buildBanner(_banners.first);

    return Column(
      children: [
        SizedBox(
          height: 92,
          child: PageView.builder(
            controller: _bannerPage,
            itemCount: _banners.length,
            onPageChanged: (i) => setState(() => _bannerIndex = i),
            itemBuilder: (_, i) => _buildBanner(_banners[i]),
          ),
        ),
        const SizedBox(height: 6),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: List.generate(
            _banners.length,
            (i) => AnimatedContainer(
              duration: const Duration(milliseconds: 250),
              margin: const EdgeInsets.symmetric(horizontal: 3),
              width: i == _bannerIndex ? 18 : 7,
              height: 7,
              decoration: BoxDecoration(
                color: i == _bannerIndex
                    ? AppTheme.secondaryColor
                    : Colors.grey.withValues(alpha: 0.45),
                borderRadius: BorderRadius.circular(4),
              ),
            ),
          ),
        ),
      ],
    );
  }

  /// شريط الإعلان بتصميم متدرّج ناعم — يتوسّع كـ Modal أنيق عند النقر
  Widget _buildBanner(Map<String, dynamic> banner) {
    final title = (banner['title'] ?? '').toString();
    final body = (banner['body'] ?? '').toString();
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(AppTheme.radiusLg),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: () => _showBannerModal(title, body),
            child: Ink(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  colors: AppTheme.goldGradient,
                  begin: Alignment.centerRight,
                  end: Alignment.centerLeft,
                ),
              ),
              child: PatternBackground(
                opacity: 0.10,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      const Icon(Icons.campaign_rounded, color: Colors.white),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (title.isNotEmpty)
                              Text(title,
                                  style: const TextStyle(
                                      color: Colors.white,
                                      fontWeight: FontWeight.bold,
                                      fontSize: 15)),
                            if (body.isNotEmpty) ...[
                              if (title.isNotEmpty) const SizedBox(height: 2),
                              Text(body,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                      color: Colors.white
                                          .withValues(alpha: 0.9),
                                      fontSize: 13)),
                            ],
                          ],
                        ),
                      ),
                      const Icon(Icons.expand_more, color: Colors.white),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  void _showBannerModal(String title, String body) {
    showAppSheet(
      context,
      showDragHandle: true,
      // لا نُثبّت الأبيض: في الوضع الليلي يصير النصّ الفاتح فوقه غير مقروء
      backgroundColor: Theme.of(context).cardColor,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
      ),
      builder: (_) => Padding(
        padding: const EdgeInsets.fromLTRB(20, 4, 20, 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    gradient:
                        const LinearGradient(colors: AppTheme.goldGradient),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: const Icon(Icons.campaign_rounded,
                      color: Colors.white),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(title.isEmpty ? 'إعلان الدار' : title,
                      style: const TextStyle(
                          fontSize: 18, fontWeight: FontWeight.bold)),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Text(body, style: const TextStyle(fontSize: 15, height: 1.6)),
          ],
        ),
      ),
    );
  }

  /// قوانين الدار — كروت أفقية قابلة للسحب (Carousel) بأيقونات تعبيرية
  /// مسحات القواعد — تُمزج بسطح السمة لا تحلّ محلّه
  static const List<Color> _ruleTints = [
    AppTheme.primaryColor,
    Color(0xFFC9A227), // ذهبي
    Color(0xFF3F7CAC), // أزرق هادئ
    Color(0xFF8E6BAF), // بنفسجي
  ];

  Widget _buildRules() {
    const emojis = ['📖', '🕌', '⏰', '🤝', '🌙', '✨', '📿', '🧎'];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: Row(
            children: [
              const Icon(Icons.auto_awesome_outlined,
                  color: AppTheme.primaryColor, size: 20),
              const SizedBox(width: 8),
              const Text('قوانين الدار',
                  style:
                      TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
            ],
          ),
        ),
        SizedBox(
          height: 128,
          child: ListView.builder(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 8),
            itemCount: _rules.length,
            itemBuilder: (context, i) => Container(
              width: 200,
              margin: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                // لونٌ يُشتقّ من سطح السمة لا لونٌ ثابت: كل قاعدة تأخذ
                // مسحةً من لوحة الدار تميّزها، وتُمزج بالسطح نفسه —
                // فتغمق مع الليل وتفتح مع النهار، ولا تصير لوحاً ناصعاً
                // يُخفي النصّ الفاتح فوقه.
                // الأرضية تُختار بالسطوع لا تُقرأ من cardTheme: مزجُ
                // مسحةٍ بعشرة بالمئة فوق أرضيةٍ بيضاء يبقى أبيض، فلو
                // عادت السمة بأبيضَ لأيّ سبب لظلّ النصّ الفاتح مخفيّاً.
                // وهذه لا تعتمد على شيءٍ سوى أن الوضع ليليّ.
                color: Color.alphaBlend(
                  _ruleTints[i % _ruleTints.length].withValues(alpha: 0.14),
                  Theme.of(context).brightness == Brightness.dark
                      ? AppTheme.darkSurface
                      : Colors.white,
                ),
                borderRadius: BorderRadius.circular(AppTheme.radiusLg),
                border: Border.all(
                    color: _ruleTints[i % _ruleTints.length]
                        .withValues(alpha: 0.35)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(emojis[i % emojis.length],
                      style: const TextStyle(fontSize: 26)),
                  const SizedBox(height: 8),
                  Expanded(
                    // لون النصّ صريحٌ كذلك: الأرضية صريحة، فلا يُترك ما
                    // فوقها للوراثة وإلا اجتمع داكنٌ على داكن
                    child: Text(_rules[i],
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                            fontSize: 13,
                            height: 1.4,
                            color:
                                Theme.of(context).brightness == Brightness.dark
                                    ? Colors.white
                                    : const Color(0xFF1F2933))),
                  ),
                  Text('قاعدة ${i + 1}',
                      style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.bold,
                          // في الليل تُرفع الإضاءة: المسحة نفسها على
                          // أرضيةٍ داكنة تبهت حتى تختفي
                          color: Theme.of(context).brightness == Brightness.dark
                              ? Color.lerp(_ruleTints[i % _ruleTints.length],
                                  Colors.white, 0.45)
                              : _ruleTints[i % _ruleTints.length])),
                ],
              ),
            ),
          ),
        ),
      ],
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
                    // **ويعدُّ `requested` و`in_printing` معاً** — أي ما
                    // لم يُطبع بعدُ على الحقيقة. فلا يُقال «صادرة»
                    // (تُقرأ مجموعَ ما صدر) ولا «بانتظار الطباعة»
                    // (تدّعي إرسالاً إلى المطبعة قد لا يكون وقع)
                    title: 'شهادات لم تُطبع بعد',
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
        final int partsCount = memorization['partsPassedCount'] ?? 0;
        const milestone = 15; // المرحلة الانتقالية
        final reached = partsCount >= milestone;

        return Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 16),
            child: Column(
              children: [
                Text('مسيرتك في الحفظ',
                    style: Theme.of(context)
                        .textTheme
                        .titleMedium
                        ?.copyWith(fontWeight: FontWeight.bold)),
                const SizedBox(height: 16),
                // حلقة الإنجاز نحو 15 جزءاً + احتفال عند الوصول
                Stack(
                  alignment: Alignment.center,
                  children: [
                    if (reached)
                      const Positioned.fill(child: ConfettiBurst(height: 200)),
                    MilestoneRing(value: partsCount, target: milestone),
                  ],
                ),
                const SizedBox(height: 12),
                if (reached)
                  Container(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 14, vertical: 8),
                    decoration: BoxDecoration(
                      gradient:
                          const LinearGradient(colors: AppTheme.goldGradient),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: const Text('🎉 مبارك! اجتزت 15 جزءاً',
                        style: TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.bold)),
                  )
                else
                  Text('يتبقّى ${milestone - partsCount} جزءاً للمرحلة التالية',
                      style: TextStyle(color: Colors.grey[600])),
                const SizedBox(height: 4),
                Text('إجمالاً: $partsCount من 30 جزءاً',
                    style: TextStyle(fontSize: 12, color: Colors.grey[500])),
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
          '$dateStr • ${formatTime12(recitation.scheduledTime)}'
              ' • الشيخ ${recitation.teacherName}'),
      trailing: const Icon(Icons.chevron_left),
      onTap: () => context.push('/recitations/${recitation.id}'),
    );
  }
}
