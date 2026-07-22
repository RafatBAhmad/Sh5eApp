import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/press_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة إدارة ارتباط الدار بمطبعة (لمدير/مشرف الدار):
/// إدخال رمز الربط للارتباط، وعرض المطبعة المرتبطة مع إمكانية فك الارتباط.
class DarPressScreen extends StatefulWidget {
  const DarPressScreen({super.key});

  @override
  State<DarPressScreen> createState() => _DarPressScreenState();
}

class _DarPressScreenState extends State<DarPressScreen> {
  final _code = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => context.read<PressProvider>().loadDarPress());
  }

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _link() async {
    final code = _code.text.trim();
    if (code.isEmpty) return;
    final p = context.read<PressProvider>();
    final ok = await p.linkToPress(code);
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم الارتباط بالمطبعة' : (p.error ?? 'حدث خطأ'),
        isError: !ok);
    if (ok) _code.clear();
  }

  @override
  Widget build(BuildContext context) {
    final p = context.watch<PressProvider>();
    final press = p.darPress;

    return Scaffold(
      appBar: AppBar(title: const Text('مطبعة الدار')),
      body: ResponsiveCenter(
        child: p.isLoading && press == null
            ? const Center(child: CircularProgressIndicator())
            : ListView(
                padding: const EdgeInsets.all(20),
                children: [
                  if (press != null) ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          children: [
                            AppAvatar(
                                name: press['name'] ?? 'مطبعة',
                                imageData: press['logo'],
                                radius: 32),
                            const SizedBox(height: 12),
                            Text(press['name'] ?? '',
                                style: const TextStyle(
                                    fontSize: 18,
                                    fontWeight: FontWeight.bold)),
                            if ((press['description'] ?? '')
                                .toString()
                                .isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(press['description'],
                                  textAlign: TextAlign.center,
                                  style: TextStyle(color: Colors.grey[600])),
                            ],
                            const SizedBox(height: 8),
                            const Text(
                              'شهاداتك تُرسل إلى هذه المطبعة للطباعة',
                              style: TextStyle(fontSize: 12),
                              textAlign: TextAlign.center,
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                          foregroundColor: Colors.red),
                      icon: const Icon(Icons.link_off),
                      label: const Text('فك الارتباط بالمطبعة'),
                      onPressed: () async {
                        final ok = await showConfirmDialog(context,
                            title: 'فك الارتباط',
                            message:
                                'فك ارتباط دارك بمطبعة «${press['name']}»؟',
                            isDestructive: true);
                        if (!ok || !mounted) return;
                        final done = await context
                            .read<PressProvider>()
                            .unlinkFromPress();
                        if (mounted) {
                          showAppSnackBar(
                              context,
                              done ? 'تم فك الارتباط' : 'تعذّر فك الارتباط',
                              isError: !done);
                        }
                      },
                    ),
                  ] else ...[
                    const Icon(Icons.print_disabled_outlined,
                        size: 64, color: Colors.grey),
                    const SizedBox(height: 12),
                    const Text(
                      'دارك غير مرتبطة بأي مطبعة',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 16),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'اطلب رمز الربط من المطبعة وأدخله هنا لتتمكن من إرسال الشهادات إليها',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 12, color: Colors.grey[600]),
                    ),
                    const SizedBox(height: 20),
                    TextField(
                      controller: _code,
                      textCapitalization: TextCapitalization.characters,
                      decoration: const InputDecoration(
                        labelText: 'رمز الربط',
                        hintText: 'مثال: A1B2C3D4',
                        prefixIcon: Icon(Icons.qr_code),
                      ),
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton(
                      onPressed: p.isLoading ? null : _link,
                      child: const Padding(
                        padding: EdgeInsets.all(12),
                        child: Text('ربط بالمطبعة',
                            style: TextStyle(fontSize: 16)),
                      ),
                    ),
                  ],
                ],
              ),
      ),
    );
  }
}
