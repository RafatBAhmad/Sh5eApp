import 'package:flutter/material.dart';

import 'certificates_tab.dart';

/// شاشة الشهادات المستقلة (تُفتح من تبويب الإدارة أو الإشعارات)
class CertificatesScreen extends StatelessWidget {
  const CertificatesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('الشهادات والمطبعة')),
      body: const CertificatesTab(),
    );
  }
}
