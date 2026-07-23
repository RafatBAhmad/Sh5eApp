import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تُعرض عندما تكون دار المستخدم بانتظار موافقة إدارة التطبيق.
class PendingApprovalScreen extends StatelessWidget {
  const PendingApprovalScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    return Scaffold(
      appBar: AppBar(
        title: const Text('بانتظار الموافقة'),
        actions: [
          IconButton(
            tooltip: 'تسجيل الخروج',
            icon: const Icon(Icons.logout),
            onPressed: () => auth.logout(),
          ),
        ],
      ),
      body: ResponsiveCenter(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(Icons.hourglass_top_rounded,
                  size: 84, color: AppTheme.primaryColor),
              const SizedBox(height: 24),
              Text(
                'طلب إنشاء دارك قيد المراجعة',
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
              ),
              const SizedBox(height: 12),
              Text(
                'أرسلنا طلبك إلى إدارة التطبيق للموافقة عليه. ستصلك رسالة فور القبول، وحينها تبدأ بإدارة دارك مباشرةً.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.grey[700], height: 1.6),
              ),
              const SizedBox(height: 32),
              ElevatedButton.icon(
                onPressed: () =>
                    context.read<AuthProvider>().getCurrentUser(),
                icon: const Icon(Icons.refresh),
                label: const Padding(
                  padding: EdgeInsets.symmetric(vertical: 8),
                  child: Text('تحديث الحالة'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
