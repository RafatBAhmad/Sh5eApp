import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/notification_provider.dart';
import '../../providers/settings_provider.dart';
import '../../services/chat_service.dart';
import '../../services/update_service.dart';
import '../../widgets/common.dart';
import 'dashboard_tab.dart';
import '../recitations/recitations_tab.dart';
import '../admin/manage_tab.dart';
import '../groups/groups_tab.dart';
import '../certificates/certificates_tab.dart';
import '../profile/profile_tab.dart';

/// الواجهة الرئيسية — تبويبات حسب دور المستخدم
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    // تحديث عدّاد الإشعارات عند الدخول + تهيئة المحادثات لعرض شارة غير المقروء
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<NotificationProvider>().refreshUnreadCount();
      ChatService.instance.init().then((ok) {
        if (ok && mounted) setState(() {});
      });
      // «يوجد تحديث» — تُسأل مرّةً عند فتح التطبيق. وهنا لا في الرئيسية
      // لأنها تظهر مهما كان التبويب الذي فُتح عليه
      UpdateService.instance.promptIfNeeded(context);
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.user;
    if (user == null) return const SizedBox.shrink();

    // التبويب الثالث حسب الدور
    late final Widget thirdTab;
    late final BottomNavigationBarItem thirdItem;

    if (user.canManage) {
      thirdTab = const ManageTab();
      thirdItem = const BottomNavigationBarItem(
        icon: Icon(Icons.admin_panel_settings_outlined),
        label: 'الإدارة',
      );
    } else if (user.isTeacher) {
      thirdTab = const GroupsTab();
      thirdItem = const BottomNavigationBarItem(
        icon: Icon(Icons.groups_outlined),
        label: 'الحلقات',
      );
    } else {
      thirdTab = const CertificatesTab();
      thirdItem = const BottomNavigationBarItem(
        icon: Icon(Icons.workspace_premium_outlined),
        label: 'الشهادات',
      );
    }

    final tabs = [
      const DashboardTab(),
      const RecitationsTab(),
      thirdTab,
      const ProfileTab(),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            if (user.instituteName != null) ...[
              AppAvatar(
                name: user.instituteName!,
                imageData: user.instituteLogo,
                radius: 16,
              ),
              const SizedBox(width: 10),
            ],
            Expanded(
              child: Text(
                user.instituteName ?? 'تطبيق شيخي',
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
        actions: [
          // الوضع النهاري/الليلي: شمس أو هلال حسب الوضع القائم
          Consumer<SettingsProvider>(
            builder: (context, settings, _) => IconButton(
              tooltip: settings.isDark ? 'الوضع النهاري' : 'الوضع الليلي',
              icon: Icon(settings.isDark
                  ? Icons.wb_sunny_outlined
                  : Icons.nightlight_round),
              onPressed: settings.toggleTheme,
            ),
          ),
          StreamBuilder<int>(
            // مفتاحٌ بالملف المفتوح: بلا هذا يبقى بثّ الملف السابق بعد
            // التبديل، فتعرض الشارة رقم غيره
            key: ValueKey('chat-badge-${user.id}'),
            stream: ChatService.instance.unreadCountStream(),
            builder: (context, snap) {
              // خطأ في البثّ لا يُترك ليُبقي آخر رقم عالقاً
              final count = snap.hasError ? 0 : (snap.data ?? 0);
              return Stack(
                alignment: Alignment.center,
                children: [
                  IconButton(
                    tooltip: 'المحادثات',
                    icon: const Icon(Icons.forum_outlined),
                    onPressed: () => context.push('/chats'),
                  ),
                  // الشارة فوق الأيقونة كانت تبتلع اللمسة (نصّ الرقم
                  // يستقبل اللمس)، فيلزم الضغط أكثر من مرة لفتح المحادثات
                  if (count > 0)
                    Positioned(
                      top: 8,
                      left: 8,
                      child: IgnorePointer(
                          child: Container(
                        padding: const EdgeInsets.all(4),
                        decoration: const BoxDecoration(
                            color: Colors.red, shape: BoxShape.circle),
                        constraints: const BoxConstraints(
                            minWidth: 18, minHeight: 18),
                        child: Text(
                          count > 99 ? '99+' : '$count',
                          style: const TextStyle(
                              color: Colors.white,
                              fontSize: 10,
                              fontWeight: FontWeight.bold),
                          textAlign: TextAlign.center,
                        ),
                      )),
                    ),
                ],
              );
            },
          ),
          Consumer<NotificationProvider>(
            builder: (context, notifications, child) {
              return Stack(
                alignment: Alignment.center,
                children: [
                  IconButton(
                    icon: const Icon(Icons.notifications_outlined),
                    onPressed: () => context.push('/notifications'),
                  ),
                  if (notifications.unreadCount > 0)
                    Positioned(
                      top: 8,
                      left: 8,
                      child: IgnorePointer(
                          child: Container(
                        padding: const EdgeInsets.all(4),
                        decoration: const BoxDecoration(
                          color: Colors.red,
                          shape: BoxShape.circle,
                        ),
                        constraints:
                            const BoxConstraints(minWidth: 18, minHeight: 18),
                        child: Text(
                          notifications.unreadCount > 99
                              ? '99+'
                              : '${notifications.unreadCount}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 10,
                            fontWeight: FontWeight.bold,
                          ),
                          textAlign: TextAlign.center,
                        ),
                      )),
                    ),
                ],
              );
            },
          ),
        ],
      ),
      body: IndexedStack(
        index: _selectedIndex,
        children: tabs,
      ),
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: _selectedIndex,
        onTap: (index) => setState(() => _selectedIndex = index),
        items: [
          const BottomNavigationBarItem(
            icon: Icon(Icons.home_outlined),
            label: 'الرئيسية',
          ),
          const BottomNavigationBarItem(
            icon: Icon(Icons.menu_book_outlined),
            label: 'التسميعات',
          ),
          thirdItem,
          const BottomNavigationBarItem(
            icon: Icon(Icons.person_outline),
            label: 'حسابي',
          ),
        ],
      ),
    );
  }
}
