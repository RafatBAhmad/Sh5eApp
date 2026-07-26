import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';

/// شاشة المستحقات المالية للطالب — تعرض المبلغ المستحق وحالة التجميد
class DuesScreen extends StatelessWidget {
  const DuesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final user = context.watch<AuthProvider>().user;
    final amount = user?.duesAmount ?? 0;
    final frozen = user?.accountFrozen ?? false;
    final note = user?.duesNote ?? '';
    final hasDues = amount > 0 || frozen;

    return Scaffold(
      appBar: AppBar(title: const Text('المستحقات المالية')),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                hasDues
                    ? (frozen ? Icons.lock_outline : Icons.account_balance_wallet_outlined)
                    : Icons.check_circle_outline,
                size: 72,
                color: hasDues
                    ? (frozen ? Colors.red : Colors.orange)
                    : Colors.green,
              ),
              const SizedBox(height: 16),
              Text(
                hasDues
                    ? (frozen ? 'حسابك مجمّد' : 'عليك مستحقات مالية')
                    : 'لا مستحقات عليك',
                style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
              ),
              if (hasDues) ...[
                const SizedBox(height: 12),
                Text('المبلغ المستحق: $amount',
                    style: const TextStyle(fontSize: 18)),
                if (note.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(note,
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.grey[700])),
                ],
                const SizedBox(height: 16),
                Text(
                  frozen
                      ? 'يرجى سداد المبلغ ومراجعة إدارة الدار لفك التجميد.'
                      : 'يرجى سداد المبلغ في أقرب وقت.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Colors.grey[600]),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
