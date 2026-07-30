import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../widgets/common.dart';

/// يفتح محادثة واتساب مع الرقم (أرقام فقط، بصيغة دولية بلا +).
/// [message] رسالة تُكتب مسبقاً في المحادثة (اختيارية).
Future<void> openWhatsApp(BuildContext context, String? number,
    {String? message}) async {
  final digits = (number ?? '').replaceAll(RegExp(r'[^\d]'), '');
  if (digits.isEmpty) return;
  final uri = Uri.parse('https://wa.me/$digits'
      '${(message != null && message.isNotEmpty) ? '?text=${Uri.encodeComponent(message)}' : ''}');
  final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) {
    showAppSnackBar(context, 'تعذّر فتح واتساب', isError: true);
  }
}

/// أيقونة واتساب صغيرة قابلة للضغط (تظهر فقط عند وجود رقم).
class WhatsAppButton extends StatelessWidget {
  final String? number;
  final double size;
  const WhatsAppButton({super.key, required this.number, this.size = 20});

  @override
  Widget build(BuildContext context) {
    if (number == null || number!.isEmpty) return const SizedBox.shrink();
    return InkWell(
      onTap: () => openWhatsApp(context, number),
      borderRadius: BorderRadius.circular(20),
      child: Padding(
        padding: const EdgeInsets.all(4),
        child: Icon(Icons.chat, size: size, color: const Color(0xFF25D366)),
      ),
    );
  }
}
