import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../models/user_model.dart';
import '../../providers/auth_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تُعرض عندما تكون دار المستخدم بانتظار موافقة إدارة التطبيق، أو مرفوضة.
///
/// وليست شاشةَ حبس. فالانتظارُ قد يطول، والردُّ قد لا يأتي أصلاً، ولا
/// ينبغي أن يقف التطبيقُ كلُّه على دارٍ واحدة لم تُقبل بعد. فمنها:
///   - **الأذكار** — مفتوحةٌ للناس كافّة، لا تشترط داراً ولا اشتراكاً.
///   - **الانضمام بدعوة** إلى دارٍ قائمة — فيمضي في التطبيق ولا ينتظر.
///   - **العودة إلى دارٍ أخرى** هو عضوٌ فيها أصلاً — بكبسة، بلا رمز.
///
/// وتُسمّى الدارُ باسمها في صدر الشاشة: من له دارٌ معلّقةٌ وأخرى عاملة
/// لا يعرف أيَّهما حبسته إن لم يُقل له.
class PendingApprovalScreen extends StatefulWidget {
  const PendingApprovalScreen({super.key});

  @override
  State<PendingApprovalScreen> createState() => _PendingApprovalScreenState();
}

class _PendingApprovalScreenState extends State<PendingApprovalScreen> {
  bool _busy = false;

  /// سؤالُ الخادم عن الحال الآن.
  ///
  /// وكان الزرُّ يُطلق الطلبَ ويُهمل نتيجته: فإن تعذّرت الشبكةُ أو ردَّ
  /// الخادمُ بخطأ لم يظهر شيء — كبسةٌ في الفراغ، يظنّها صاحبُها عطلاً
  /// في الشاشة وهي عطلٌ في الاتصال.
  Future<void> _refresh() async {
    final auth = context.read<AuthProvider>();
    setState(() => _busy = true);
    auth.clearError();
    await auth.getCurrentUser();
    if (!mounted) return;
    setState(() => _busy = false);

    // قُبلت أو بُدّلت الدار → الحارسُ في الـ router ينقله وحده
    if (!auth.institutePending) {
      context.go('/');
      return;
    }
    showAppSnackBar(
      context,
      auth.error ??
          'لا جديد بعد — دارك ما زالت قيد المراجعة، وسيصلك إشعار فور قبولها',
      isError: auth.error != null,
    );
  }

  /// العودة إلى دارٍ أخرى هو عضوٌ فيها
  Future<void> _switchTo(Membership m) async {
    final auth = context.read<AuthProvider>();
    setState(() => _busy = true);
    final ok = await auth.switchInstitute(m.instituteId);
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok && !auth.institutePending) {
      context.go('/');
    } else if (ok) {
      // تبدّلت وهي أيضاً معلّقة — الشاشةُ نفسها باسمٍ آخر، فيُقال لا يُسكَت
      showAppSnackBar(
          context, 'دار ${m.instituteName} هي الأخرى قيد المراجعة',
          isError: true);
    } else {
      showAppSnackBar(context, auth.error ?? 'تعذّر تبديل الدار',
          isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.user;
    final rejected = user?.instituteApprovalStatus == 'rejected';
    final reason = user?.instituteRejectionReason ?? '';
    final darName = user?.instituteName ?? '';
    // دورٌ أخرى هو عضوٌ فيها — عداها هي
    final others = (user?.memberships ?? const <Membership>[])
        .where((m) =>
            m.instituteId.isNotEmpty && m.instituteId != user?.instituteId)
        .toList();

    return Scaffold(
      appBar: AppBar(
        title: Text(rejected ? 'طلب الدار' : 'بانتظار الموافقة'),
        actions: [
          IconButton(
            tooltip: 'تسجيل الخروج',
            icon: const Icon(Icons.logout),
            onPressed: _busy ? null : () => auth.logout(),
          ),
        ],
      ),
      body: ResponsiveCenter(
        child: SingleChildScrollView(
          padding: padSafeBottom(context, const EdgeInsets.fromLTRB(28, 32, 28, 32)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Icon(
                rejected
                    ? Icons.cancel_outlined
                    : Icons.hourglass_top_rounded,
                size: 84,
                color: rejected ? Colors.red[700] : AppTheme.primaryColor,
              ),
              const SizedBox(height: 24),
              Text(
                rejected
                    ? 'لم يُقبل طلب إنشاء دارك'
                    : 'طلب إنشاء دارك قيد المراجعة',
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
              ),
              if (darName.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  'الدار: $darName',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: Colors.grey[600],
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
              const SizedBox(height: 12),
              Text(
                rejected
                    ? (reason.isNotEmpty
                        ? 'السبب: $reason'
                        : 'راجع إدارة التطبيق لمعرفة السبب، أو انضمّ بدعوةٍ إلى دارٍ قائمة.')
                    : 'أرسلنا طلبك إلى إدارة التطبيق للموافقة عليه. ستصلك رسالة فور القبول، وحينها تبدأ بإدارة دارك مباشرةً.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.grey[700], height: 1.6),
              ),
              const SizedBox(height: 28),
              ElevatedButton.icon(
                onPressed: _busy ? null : _refresh,
                icon: _busy
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.refresh),
                label: const Padding(
                  padding: EdgeInsets.symmetric(vertical: 8),
                  child: Text('تحديث الحالة'),
                ),
              ),

              const SizedBox(height: 28),
              const Divider(),
              const SizedBox(height: 8),
              Text(
                'وفي انتظار ذلك:',
                style: Theme.of(context)
                    .textTheme
                    .titleSmall
                    ?.copyWith(fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),

              // العودة إلى دارٍ أخرى هو عضوٌ فيها أصلاً — بلا رمز دعوة
              for (final m in others) ...[
                _Way(
                  icon: Icons.swap_horiz_rounded,
                  title: 'الانتقال إلى ${m.instituteName}',
                  subtitle: 'أنت ${m.roleArabic} فيها',
                  color: AppTheme.primaryColor,
                  onTap: _busy ? null : () => _switchTo(m),
                ),
                const SizedBox(height: 12),
              ],

              _Way(
                icon: Icons.group_add_rounded,
                title: 'الانضمام إلى دار أخرى',
                subtitle: 'برمز دعوة من دارٍ قائمة',
                color: AppTheme.accentColor,
                onTap: _busy
                    ? null
                    : () => context.push('/onboarding?mode=join'),
              ),
              const SizedBox(height: 12),
              _Way(
                icon: Icons.auto_awesome,
                title: 'الأذكار والأدعية',
                subtitle: 'مفتوحة للجميع — تعمل بلا إنترنت وبلا دار',
                color: AppTheme.secondaryColor,
                onTap: _busy ? null : () => context.push('/dhikr'),
              ),
              const SizedBox(height: 12),
              // شيخي AI اشتراكٌ يخصّ الشخص لا الدار — كما في شاشة الانتساب
              _Way(
                icon: Icons.auto_awesome_motion_outlined,
                title: 'شيخي AI',
                subtitle: 'تسميعٌ ومحادثةٌ صوتية — اشتراكٌ يخصّك أنت',
                color: AppTheme.accentColor,
                onTap: _busy ? null : () => context.push('/ai'),
              ),
              const SizedBox(height: 12),
              // **وحسابُه حسابُه وإن لم يكن له دار.** اسمُه وصورتُه وكلمةُ
              // سرّه وملفّاتُه وحذفُ حسابه — كلُّها تخصّه هو، ولا وجهَ
              // لحبسها خلف انتسابٍ لم يتمّ بعد. وكان لا يبلغها إلّا بعد
              // القبول، فمن طالت مراجعتُه لم يستطع تغيير كلمة سرّه.
              _Way(
                icon: Icons.person_outline,
                title: 'حسابي',
                subtitle: 'الاسم والصورة وكلمة السر — يخصّك أنت',
                color: AppTheme.primaryColor,
                onTap: _busy ? null : () => context.push('/account'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// بطاقةُ منفذٍ من الشاشة — صورةُ `_ChoiceCard` في شاشة الانتساب
class _Way extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Color color;
  final VoidCallback? onTap;

  const _Way({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: EdgeInsets.zero,
      child: ListTile(
        onTap: onTap,
        leading: CircleAvatar(
          backgroundColor: color.withValues(alpha: 0.12),
          child: Icon(icon, color: color),
        ),
        title: Text(title,
            style: const TextStyle(fontWeight: FontWeight.bold)),
        subtitle: Text(subtitle, style: const TextStyle(fontSize: 12)),
        trailing: const Icon(Icons.chevron_left, size: 20),
      ),
    );
  }
}
