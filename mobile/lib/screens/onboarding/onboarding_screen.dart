import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة ما بعد التسجيل: إنشاء دار جديدة أو الانضمام لدار برمز دعوة
class OnboardingScreen extends StatefulWidget {
  /// الوضع الذي تُفتح عليه: `join` يفتح نموذج رمز الدعوة رأساً.
  /// تُمرَّر من شاشة الانتظار: صاحبُها جاء ينضمّ، فلا يُعرَض عليه
  /// الاختيارُ من أوّله ثم يُطلَب منه كبسةٌ أخرى.
  final String? initialMode;

  const OnboardingScreen({super.key, this.initialMode});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  // null = شاشة الاختيار، create = إنشاء دار، join = انضمام
  String? _mode;

  @override
  void initState() {
    super.initState();
    if (widget.initialMode == 'join' || widget.initialMode == 'create') {
      _mode = widget.initialMode;
    }
  }

  final _createFormKey = GlobalKey<FormState>();
  final _joinFormKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _descriptionController = TextEditingController();
  final _inviteCodeController = TextEditingController();

  @override
  void dispose() {
    _nameController.dispose();
    _descriptionController.dispose();
    _inviteCodeController.dispose();
    super.dispose();
  }

  Future<void> _createInstitute() async {
    if (!_createFormKey.currentState!.validate()) return;

    final auth = Provider.of<AuthProvider>(context, listen: false);
    final success = await auth.createInstitute(
      name: _nameController.text.trim(),
      description: _descriptionController.text.trim(),
    );

    if (!mounted) return;
    if (success) {
      showAppSnackBar(context,
          'تم إرسال طلب إنشاء الدار — بانتظار موافقة إدارة التطبيق');
      // إن فُتحت الشاشة من داخل التطبيق (دار إضافية) نعود للخلف،
      // وإلا ننتقل للرئيسية صراحةً (الـ router لا يبدّل /onboarding تلقائياً)
      if (context.canPop()) {
        context.pop();
      } else {
        context.go('/');
      }
    } else {
      showAppSnackBar(context, auth.error ?? 'حدث خطأ', isError: true);
    }
  }

  Future<void> _joinInstitute() async {
    if (!_joinFormKey.currentState!.validate()) return;

    final auth = Provider.of<AuthProvider>(context, listen: false);
    // يُسأل قبل الانضمام: بعده تكون الدارُ قد تبدّلت فلا يُعرف من أين جاء
    final camePending = auth.institutePending;
    final success =
        await auth.joinInstitute(_inviteCodeController.text.trim());

    if (!mounted) return;
    if (success) {
      showAppSnackBar(context, 'تم الانضمام للدار بنجاح!');
      // القادمُ من شاشة الانتظار لا يُعاد إليها: انضمامُه أخرجه منها،
      // والحارسُ لا يدفع أحداً عن `/pending` — إنّما يدفع إليها. فلو
      // رجعنا خطوةً لبقي ينظر إلى شاشةٍ لم تعد حالَه.
      if (context.canPop() && !camePending) {
        context.pop();
      } else {
        context.go('/');
      }
    } else {
      showAppSnackBar(context, auth.error ?? 'حدث خطأ', isError: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();

    return Scaffold(
      appBar: AppBar(
        title: const Text('إعداد الحساب'),
        leading: _mode != null
            ? IconButton(
                icon: const Icon(Icons.arrow_back),
                onPressed: () => setState(() => _mode = null),
              )
            : null,
        actions: [
          IconButton(
            tooltip: 'تسجيل الخروج',
            icon: const Icon(Icons.logout),
            onPressed: () => auth.logout(),
          ),
        ],
      ),
      body: SafeArea(
        child: ResponsiveCenter(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: _mode == null
                ? _buildChoice(auth)
                : _mode == 'create'
                    ? _buildCreateForm(auth)
                    : _buildJoinForm(auth),
          ),
        ),
      ),
    );
  }

  Widget _buildChoice(AuthProvider auth) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 24),
        Text(
          'أهلاً ${auth.user?.name ?? ''} 👋',
          style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                fontWeight: FontWeight.bold,
              ),
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 8),
        Text(
          'لبدء استخدام التطبيق، أنشئ داراً جديدة أو انضم لدار قائمة',
          style: Theme.of(context).textTheme.bodyLarge,
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 40),
        // من له دارٌ معلّقةٌ لا يُنشئ ثانية: الثانيةُ تصير داره النشِطة
        // وهي معلّقةٌ أيضاً، فيُحبَس في شاشة الانتظار مرّتين، وتُراجَع
        // الإدارةُ دارَه الأولى فلا يرى أثر موافقتها. جاء ينضمّ فلينضمّ.
        //
        // **إلّا المردودَ فبابُه مفتوح.** طلبُه فُصل فيه، فلا موافقةَ
        // تُنتظَر ولا حَبْسَ يُخشى؛ ولو أُغلق عنه البابُ لم يبقَ له إلّا
        // رمزُ دعوةٍ قد لا يملكه. والخادمُ يُجيبه: المردودةُ لا تُحسب
        // عليه داراً يُديرها.
        if (!auth.institutePending || auth.instituteRejected) ...[
          _ChoiceCard(
            icon: Icons.add_business_rounded,
            title: 'إنشاء دار جديدة',
            subtitle: 'أنا مدير دار وأريد إدارتها عبر التطبيق',
            color: AppTheme.primaryColor,
            onTap: () => setState(() => _mode = 'create'),
          ),
          const SizedBox(height: 16),
        ],
        _ChoiceCard(
          icon: Icons.group_add_rounded,
          title: 'الانضمام لدار',
          subtitle: 'لدي رمز دعوة من دار قائمة (طالب/شيخ/مشرف)',
          color: AppTheme.accentColor,
          onTap: () => setState(() => _mode = 'join'),
        ),
        const SizedBox(height: 16),
        // بابان لا يشترطان داراً: الأذكار مفتوحةٌ للناس كافّة، وشيخي AI
        // اشتراكٌ يخصّ الشخص. ولولا مدخلُهما هنا لَحُبس من لا دارَ له في
        // هذه الشاشة ولم يبلغ واحداً منهما.
        _ChoiceCard(
          icon: Icons.auto_awesome,
          title: 'الأذكار والأدعية',
          subtitle: 'مفتوحة للجميع — تعمل بلا إنترنت وبلا دار',
          color: AppTheme.secondaryColor,
          onTap: () => context.push('/dhikr'),
        ),
        const SizedBox(height: 16),
        _ChoiceCard(
          icon: Icons.person_outline,
          title: 'حسابي',
          subtitle: 'الاسم والصورة وكلمة السر — يخصّك أنت',
          color: AppTheme.primaryColor,
          onTap: () => context.push('/account'),
        ),
        const SizedBox(height: 16),
        _ChoiceCard(
          icon: Icons.auto_awesome_motion_outlined,
          title: 'شيخي AI',
          subtitle: 'تسميعٌ ومحادثةٌ صوتية — اشتراكٌ يخصّك أنت',
          color: AppTheme.accentColor,
          onTap: () => context.push('/ai'),
        ),
        // مطوّر المنصة يستطيع فتح لوحة المطوّر دون دار
        if (auth.user?.isPlatformAdmin == true) ...[
          const SizedBox(height: 16),
          _ChoiceCard(
            icon: Icons.developer_mode,
            title: 'لوحة المطوّر',
            subtitle: 'إدارة المنصة دون الانضمام لدار',
            color: Colors.deepPurple,
            onTap: () => context.push('/developer'),
          ),
        ],
      ],
    );
  }

  Widget _buildCreateForm(AuthProvider auth) {
    return Form(
      key: _createFormKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 16),
          const Icon(Icons.add_business_rounded,
              size: 64, color: AppTheme.primaryColor),
          const SizedBox(height: 24),
          TextFormField(
            controller: _nameController,
            decoration: const InputDecoration(
              labelText: 'اسم الدار',
              hintText: 'مثال: دار النور لتحفيظ القرآن',
              prefixIcon: Icon(Icons.mosque_outlined),
            ),
            validator: (value) {
              if (value == null || value.trim().isEmpty) {
                return 'اسم الدار مطلوب';
              }
              return null;
            },
          ),
          const SizedBox(height: 16),
          TextFormField(
            controller: _descriptionController,
            decoration: const InputDecoration(
              labelText: 'وصف الدار (اختياري)',
              prefixIcon: Icon(Icons.description_outlined),
            ),
            maxLines: 3,
          ),
          const SizedBox(height: 24),
          ElevatedButton(
            onPressed: auth.isLoading ? null : _createInstitute,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: auth.isLoading
                  ? const SizedBox(
                      height: 24,
                      width: 24,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.5,
                        valueColor:
                            AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    )
                  : const Text('إنشاء الدار', style: TextStyle(fontSize: 16)),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildJoinForm(AuthProvider auth) {
    return Form(
      key: _joinFormKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const SizedBox(height: 16),
          const Icon(Icons.group_add_rounded,
              size: 64, color: AppTheme.accentColor),
          const SizedBox(height: 24),
          TextFormField(
            controller: _inviteCodeController,
            decoration: const InputDecoration(
              labelText: 'رمز الدعوة',
              hintText: 'مثال: A1B2C3D4',
              prefixIcon: Icon(Icons.qr_code),
            ),
            textCapitalization: TextCapitalization.characters,
            validator: (value) {
              if (value == null || value.trim().isEmpty) {
                return 'رمز الدعوة مطلوب';
              }
              return null;
            },
          ),
          const SizedBox(height: 8),
          Text(
            'اطلب رمز الدعوة من إدارة الدار',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 24),
          ElevatedButton(
            onPressed: auth.isLoading ? null : _joinInstitute,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: auth.isLoading
                  ? const SizedBox(
                      height: 24,
                      width: 24,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.5,
                        valueColor:
                            AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    )
                  : const Text('انضمام', style: TextStyle(fontSize: 16)),
            ),
          ),
        ],
      ),
    );
  }
}

class _ChoiceCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Color color;
  final VoidCallback onTap;

  const _ChoiceCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.color,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: color.withOpacity(0.1),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(icon, size: 36, color: color),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      subtitle,
                      style: TextStyle(color: Colors.grey[600], fontSize: 13),
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_left),
            ],
          ),
        ),
      ),
    );
  }
}
