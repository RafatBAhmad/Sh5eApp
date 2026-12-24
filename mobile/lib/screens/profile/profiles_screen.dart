import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../utils/arabic_name.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// إدارة ملفات الحساب: عدة أشخاص (بأسماء مختلفة) تحت رقم جوال وكلمة سر واحدة.
/// مثال: أخ كبير يملك الهاتف يُنشئ ملفات لإخوته الصغار، ويتنقّل بينها.
class ProfilesScreen extends StatefulWidget {
  const ProfilesScreen({super.key});

  @override
  State<ProfilesScreen> createState() => _ProfilesScreenState();
}

class _ProfilesScreenState extends State<ProfilesScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => context.read<AuthProvider>().loadProfiles());
  }

  Future<void> _addProfile() async {
    final name = await _promptName(title: 'إضافة ملف جديد');
    if (name == null || name.isEmpty) return;
    final auth = context.read<AuthProvider>();
    final ok = await auth.createProfile(name);
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم إنشاء الملف' : (auth.error ?? 'حدث خطأ'),
        isError: !ok);
  }

  Future<void> _renameActive() async {
    final auth = context.read<AuthProvider>();
    final name =
        await _promptName(title: 'تعديل الاسم', initial: auth.user?.name ?? '');
    if (name == null || name.isEmpty) return;
    final ok = await auth.updateProfile(name: name);
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم تحديث الاسم' : (auth.error ?? 'حدث خطأ'),
        isError: !ok);
  }

  /// حوار الاسم — يفرض الاسم الرباعي بالعربية كما في التسجيل
  Future<String?> _promptName({required String title, String initial = ''}) {
    final controller = TextEditingController(text: initial);
    final formKey = GlobalKey<FormState>();
    return showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Form(
          key: formKey,
          child: TextFormField(
            controller: controller,
            autofocus: true,
            decoration: const InputDecoration(
              labelText: 'الاسم الرباعي بالعربية',
              hintText: 'مثال: محمد أديب عثمان الأحمد',
            ),
            validator: validateArabicFullName,
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
            onPressed: () {
              if (formKey.currentState?.validate() != true) return;
              Navigator.pop(ctx, normalizeArabicName(controller.text));
            },
            child: const Text('حفظ'),
          ),
        ],
      ),
    );
  }

  Future<void> _switchTo(String? profileId) async {
    final auth = context.read<AuthProvider>();
    // اختيارُه يُعلَّم فلا يُسأل في كلّ إقلاع — ويُمحى مع خروجه
    await auth.markProfileChosen();
    await auth.switchProfile(profileId);
    if (!mounted) return;
    // العودة للرئيسية بالملف الجديد (الـ router يوجّه للإعداد إن لزم)
    context.go('/');
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final activeId = auth.activeProfileId ?? auth.user?.id;

    return Scaffold(
      appBar: AppBar(
        title: const Text('الملفات'),
        actions: [
          IconButton(
            icon: const Icon(Icons.person_add_alt),
            tooltip: 'إضافة ملف',
            onPressed: _addProfile,
          ),
        ],
      ),
      body: ResponsiveCenter(
        child: RefreshIndicator(
          onRefresh: () => context.read<AuthProvider>().loadProfiles(),
          child: ListView(
            padding: padSafeBottom(context, const EdgeInsets.all(12)),
            children: [
              // سِيق إلى هنا بعد الدخول لأنّ الحساب فيه أكثر من ملفّ —
              // فيُقال له لِمَ هو هنا، وإلّا ظنّها شاشةً أخطأ بابَها
              if (auth.needsProfileChoice)
                Card(
                  color: AppTheme.primaryColor.withValues(alpha: 0.10),
                  child: const Padding(
                    padding: EdgeInsets.all(12),
                    child: Text(
                      'في هذا الحساب أكثر من ملف. اختر ملفك لتدخل به — '
                      'فلكل ملف اسمه وداره وأبناؤه وبياناته.',
                      style: TextStyle(
                          fontSize: 13, fontWeight: FontWeight.bold),
                    ),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.all(8),
                child: Text(
                  'حساب واحد (رقم جوال وكلمة سر) يمكن أن يضم عدة أشخاص، لكل واحد اسمه وداره وبياناته. الإشعارات كلها تصل لهذا الهاتف.',
                  style: TextStyle(fontSize: 12, color: Colors.grey[600]),
                ),
              ),
              ...auth.profiles.map((p) {
                final isActive = p['id'] == activeId;
                final isOwner = p['isOwner'] == true;
                return Card(
                  color: isActive
                      ? AppTheme.primaryColor.withValues(alpha: 0.06)
                      : null,
                  child: ListTile(
                    leading: AppAvatar(
                        name: p['name'] ?? '', imageData: p['avatar'], radius: 22),
                    title: Row(
                      children: [
                        Flexible(child: Text(p['name'] ?? '')),
                        if (isOwner) ...[
                          const SizedBox(width: 6),
                          const Icon(Icons.vpn_key,
                              size: 14, color: Colors.grey),
                        ],
                      ],
                    ),
                    subtitle: Text(
                      p['instituteName'] ?? 'بلا دار',
                      style: const TextStyle(fontSize: 12),
                    ),
                    trailing: isActive
                        ? const Icon(Icons.check_circle,
                            color: AppTheme.primaryColor)
                        : (!isOwner
                            ? IconButton(
                                icon: const Icon(Icons.delete_outline,
                                    color: Colors.red),
                                onPressed: () => _confirmDelete(p),
                              )
                            : null),
                    // **والنشطُ يُضغَط حين يُسأل.** فالمالكُ هو النشطُ
                    // بعد الدخول، فلو بقي صفُّه معطَّلاً لَحُبس من أراد
                    // المتابعةَ به: لا يُقبَل منه اختيارٌ ولا يخرج
                    onTap: (isActive && !auth.needsProfileChoice)
                        ? null
                        : () => _switchTo(isOwner ? null : p['id']),
                  ),
                );
              }),
              // **ومخرجٌ لا يُغلَق.** لو تعذّر جلبُ القائمة — شبكةٌ
              // ضعيفةٌ أو خادمٌ يُعاد نشرُه — لبقي السائلُ أمام شاشةٍ
              // فارغةٍ لا يخرج منها، والموجِّهُ يردّه إليها كلّما حاول
              if (auth.needsProfileChoice)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: OutlinedButton(
                    onPressed: () => _switchTo(auth.activeProfileId),
                    child: const Text('المتابعة بالملف الحالي'),
                  ),
                ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: _renameActive,
                icon: const Icon(Icons.edit_outlined),
                label: const Text('تعديل اسم الملف الحالي'),
              ),
              const SizedBox(height: 8),
              ElevatedButton.icon(
                onPressed: _addProfile,
                icon: const Icon(Icons.person_add_alt),
                label: const Text('إضافة ملف جديد'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _confirmDelete(dynamic p) async {
    final ok = await showConfirmDialog(context,
        title: 'حذف الملف',
        message: 'حذف ملف «${p['name']}» وكل بياناته؟',
        isDestructive: true);
    if (!ok || !mounted) return;
    final auth = context.read<AuthProvider>();
    final done = await auth.deleteProfile(p['id']);
    if (!mounted) return;
    showAppSnackBar(context, done ? 'تم الحذف' : (auth.error ?? 'تعذّر الحذف'),
        isError: !done);
  }
}
