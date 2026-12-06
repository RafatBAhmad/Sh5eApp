import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../utils/theme.dart';
import '../groups/groups_tab.dart';

/// تبويب الإدارة (للمشرفين) — بوابة لإدارة الأعضاء والحلقات والشهادات
class ManageTab extends StatelessWidget {
  const ManageTab({super.key});

  @override
  Widget build(BuildContext context) {
    final items = [
      _ManageItem(
        icon: Icons.people_outline,
        title: 'الأعضاء',
        subtitle: 'الطلاب والمشايخ والمشرفون',
        color: AppTheme.primaryColor,
        onTap: () => context.push('/members'),
      ),
      _ManageItem(
        icon: Icons.groups_outlined,
        title: 'الحلقات',
        subtitle: 'إدارة الحلقات والحضور',
        color: AppTheme.accentColor,
        onTap: () => Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => Scaffold(
              appBar: AppBar(title: const Text('الحلقات')),
              body: const GroupsTab(),
            ),
          ),
        ),
      ),
      _ManageItem(
        icon: Icons.workspace_premium_outlined,
        title: 'الشهادات والمطبعة',
        subtitle: 'متابعة طلبات طباعة الشهادات',
        color: Colors.purple,
        onTap: () => context.push('/certificates'),
      ),
      _ManageItem(
        icon: Icons.assignment_outlined,
        title: 'الخطط الدراسية',
        subtitle: 'مدّة الفصل وأهدافه، تُعمَّم حسب فصل الطالب',
        color: AppTheme.secondaryColor,
        onTap: () => context.push('/study-plans'),
      ),
      _ManageItem(
        icon: Icons.payments_outlined,
        title: 'رسوم الطلاب',
        subtitle: 'من دفع ومن تأخّر وكم بقي، وتذكيرُ المتأخّرين',
        color: Colors.teal,
        onTap: () => context.push('/fees'),
      ),
      _ManageItem(
        icon: Icons.card_membership_outlined,
        title: 'اشتراك الدار',
        subtitle: 'الباقة الحالية والمدة المتبقية والتجديد',
        color: Colors.indigo,
        onTap: () => context.push('/subscription'),
      ),
    ];

    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: items.length,
      itemBuilder: (context, index) {
        final item = items[index];
        return Card(
          child: ListTile(
            contentPadding:
                const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            leading: Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: item.color.withOpacity(0.1),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(item.icon, color: item.color, size: 28),
            ),
            title: Text(
              item.title,
              style: const TextStyle(fontWeight: FontWeight.bold),
            ),
            subtitle: Text(item.subtitle),
            trailing: const Icon(Icons.chevron_left),
            onTap: item.onTap,
          ),
        );
      },
    );
  }
}

class _ManageItem {
  final IconData icon;
  final String title;
  final String subtitle;
  final Color color;
  final VoidCallback onTap;

  _ManageItem({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.color,
    required this.onTap,
  });
}
