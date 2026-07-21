import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تبويب حسابي: بيانات المستخدم + بيانات الدار + رمز الدعوة + الخروج
class ProfileTab extends StatefulWidget {
  const ProfileTab({super.key});

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  Map<String, dynamic>? _institute;

  @override
  void initState() {
    super.initState();
    _loadInstitute();
  }

  Future<void> _loadInstitute() async {
    try {
      final response =
          await ApiService().get('/institutes/me', requiresAuth: true);
      if (response['success'] == true && mounted) {
        setState(() => _institute = response['data']);
      }
    } catch (_) {}
  }

  /// توليد رمز دعوة جديد — يُبطل الرمز القديم فوراً
  /// (مفيد بعد إزالة عضو كان يعرف الرمز)
  Future<void> _regenerateInviteCode() async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'توليد رمز دعوة جديد',
      message:
          'سيُبطل الرمز الحالي فوراً ولن يستطيع أحد الانضمام به. من انضم سابقاً لا يتأثر. متابعة؟',
      confirmText: 'توليد رمز جديد',
    );
    if (!confirmed || !mounted) return;

    try {
      final response = await ApiService().post(
        '/institutes/me/regenerate-invite',
        {},
        requiresAuth: true,
      );
      if (!mounted) return;
      if (response['success'] == true) {
        showAppSnackBar(context, 'تم توليد رمز دعوة جديد');
        _loadInstitute();
      } else {
        showAppSnackBar(context, response['message'] ?? 'حدث خطأ',
            isError: true);
      }
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذر توليد الرمز', isError: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.user!;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // بطاقة المستخدم
        Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              children: [
                CircleAvatar(
                  radius: 40,
                  backgroundColor: AppTheme.primaryColor,
                  child: Text(
                    user.name.isNotEmpty ? user.name.substring(0, 1) : 'ش',
                    style:
                        const TextStyle(fontSize: 32, color: Colors.white),
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  user.name,
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                ),
                Text(user.roleArabic,
                    style: TextStyle(color: Colors.grey[600])),
                const SizedBox(height: 4),
                Text(
                  user.phoneNumber,
                  textDirection: TextDirection.ltr,
                  style: TextStyle(color: Colors.grey[600]),
                ),
              ],
            ),
          ),
        ),

        // بطاقة الدار
        if (_institute != null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(Icons.mosque_outlined,
                          color: AppTheme.primaryColor),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          _institute!['name'] ?? '',
                          style: const TextStyle(
                              fontSize: 16, fontWeight: FontWeight.bold),
                        ),
                      ),
                    ],
                  ),
                  if (_institute!['description'] != null &&
                      '${_institute!['description']}'.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Text('${_institute!['description']}'),
                  ],

                  // رمز الدعوة (للمشرفين)
                  if (user.canManage &&
                      _institute!['inviteCode'] != null) ...[
                    const Divider(height: 24),
                    Text('رمز الدعوة',
                        style: TextStyle(
                            fontSize: 12, color: Colors.grey[600])),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        Expanded(
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                                horizontal: 16, vertical: 10),
                            decoration: BoxDecoration(
                              color:
                                  AppTheme.primaryColor.withOpacity(0.08),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              _institute!['inviteCode'],
                              textDirection: TextDirection.ltr,
                              style: const TextStyle(
                                fontSize: 18,
                                fontWeight: FontWeight.bold,
                                letterSpacing: 2,
                                color: AppTheme.primaryColor,
                              ),
                              textAlign: TextAlign.center,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: 'نسخ',
                          icon: const Icon(Icons.copy_outlined),
                          onPressed: () {
                            Clipboard.setData(ClipboardData(
                                text: _institute!['inviteCode']));
                            showAppSnackBar(context, 'تم نسخ رمز الدعوة');
                          },
                        ),
                        if (user.role == 'super_admin')
                          IconButton(
                            tooltip: 'توليد رمز جديد (يُبطل الرمز الحالي)',
                            icon: const Icon(Icons.refresh),
                            onPressed: _regenerateInviteCode,
                          ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'شارك هذا الرمز مع الطلاب والمشايخ للانضمام للدار'
                      '${user.role == 'super_admin' ? '، وزر التحديث يولّد رمزاً جديداً ويُبطل القديم' : ''}',
                      style:
                          TextStyle(fontSize: 12, color: Colors.grey[600]),
                    ),
                  ],
                ],
              ),
            ),
          ),

        // لوحة المطوّر (لمطوّري المنصة فقط)
        if (user.isPlatformAdmin)
          Card(
            child: ListTile(
              leading: const Icon(Icons.developer_mode,
                  color: AppTheme.accentColor),
              title: const Text('لوحة المطوّر',
                  style: TextStyle(fontWeight: FontWeight.bold)),
              subtitle: const Text('إحصائيات المنصة، الاشتراكات، الإشعارات العامة'),
              trailing: const Icon(Icons.chevron_left),
              onTap: () => context.push('/developer'),
            ),
          ),

        const SizedBox(height: 8),

        // تسجيل الخروج
        Card(
          child: ListTile(
            leading: const Icon(Icons.logout, color: Colors.red),
            title: const Text('تسجيل الخروج',
                style: TextStyle(color: Colors.red)),
            onTap: () async {
              final confirmed = await showConfirmDialog(
                context,
                title: 'تسجيل الخروج',
                message: 'هل أنت متأكد من تسجيل الخروج؟',
                confirmText: 'خروج',
                isDestructive: true,
              );
              if (confirmed && context.mounted) {
                await context.read<AuthProvider>().logout();
              }
            },
          ),
        ),

        const SizedBox(height: 16),
        Center(
          child: Text(
            'تطبيق شيخي — الإصدار 1.0.0',
            style: TextStyle(fontSize: 12, color: Colors.grey[500]),
          ),
        ),
      ],
    );
  }
}
