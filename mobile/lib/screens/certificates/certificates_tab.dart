import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:intl/intl.dart' as intl;

import '../../models/certificate_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/certificate_provider.dart';
import '../../providers/press_provider.dart';
import '../../services/certificate_pdf_service.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// قائمة الشهادات — تُستخدم كتبويب (للطالب) وداخل شاشة المطبعة (للمشرف)
class CertificatesTab extends StatefulWidget {
  const CertificatesTab({super.key});

  @override
  State<CertificatesTab> createState() => _CertificatesTabState();
}

class _CertificatesTabState extends State<CertificatesTab> {
  String? _statusFilter;

  static const _filters = [
    (null, 'الكل'),
    ('requested', 'بانتظار الطباعة'),
    ('in_printing', 'قيد الطباعة'),
    ('printed', 'مطبوعة'),
    ('delivered', 'مسلّمة'),
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<CertificateProvider>().fetchCertificates();
    });
  }

  Future<void> _sendToPress(Certificate certificate) async {
    final press = context.read<PressProvider>();
    final ok = await press.sendCertificate(certificate.id);
    if (!mounted) return;
    showAppSnackBar(
      context,
      ok ? 'تم إرسال الشهادة للمطبعة' : (press.error ?? 'تعذّر الإرسال'),
      isError: !ok,
    );
  }

  Future<void> _showCertificateActions(Certificate certificate) async {
    final auth = context.read<AuthProvider>();
    final canManage = auth.user?.canManage == true;

    await showModalBottomSheet(
      context: context,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.workspace_premium,
                  color: AppTheme.secondaryColor),
              title: Text('شهادة ${certificate.studentName}'),
              subtitle: Text(
                  '${certificate.certificateNumber} • ${certificate.statusArabic}'),
            ),
            const Divider(),
            ListTile(
              leading: const Icon(Icons.print_outlined),
              title: const Text('طباعة / معاينة PDF'),
              onTap: () async {
                Navigator.pop(sheetContext);
                await _printPdf(certificate);
              },
            ),
            ListTile(
              leading: const Icon(Icons.share_outlined),
              title: const Text('مشاركة PDF'),
              onTap: () async {
                Navigator.pop(sheetContext);
                await _sharePdf(certificate);
              },
            ),
            if (canManage) ...[
              const Divider(),
              ListTile(
                leading: const Icon(Icons.local_shipping_outlined,
                    color: AppTheme.primaryColor),
                title: const Text('إرسال للمطبعة'),
                subtitle: const Text('لطباعة الشهادة لدى المطبعة المرتبطة'),
                onTap: () async {
                  Navigator.pop(sheetContext);
                  await _sendToPress(certificate);
                },
              ),
              ..._nextStatuses(certificate.status).map(
                (next) => ListTile(
                  leading: const Icon(Icons.arrow_circle_left_outlined),
                  title: Text(
                      'تحديث إلى: ${AppConstants.certificateStatusName(next)}'),
                  onTap: () async {
                    Navigator.pop(sheetContext);
                    final provider = context.read<CertificateProvider>();
                    final success =
                        await provider.updateStatus(certificate.id, next);
                    if (!mounted) return;
                    showAppSnackBar(
                      context,
                      success
                          ? 'تم تحديث حالة الشهادة'
                          : provider.error ?? 'حدث خطأ',
                      isError: !success,
                    );
                  },
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  List<String> _nextStatuses(String current) {
    switch (current) {
      case 'requested':
        return ['in_printing', 'printed'];
      case 'in_printing':
        return ['printed'];
      case 'printed':
        return ['delivered'];
      default:
        return [];
    }
  }

  Future<void> _printPdf(Certificate certificate) async {
    try {
      // جلب التفاصيل الكاملة (اسم الدار والشيخ والتقدير)
      final full = await context
          .read<CertificateProvider>()
          .fetchCertificate(certificate.id);
      await CertificatePdfService.printCertificate(full ?? certificate);
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذر توليد الشهادة', isError: true);
      }
    }
  }

  Future<void> _sharePdf(Certificate certificate) async {
    try {
      final full = await context
          .read<CertificateProvider>()
          .fetchCertificate(certificate.id);
      await CertificatePdfService.shareCertificate(full ?? certificate);
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذر مشاركة الشهادة', isError: true);
      }
    }
  }

  Color _statusColor(String status) {
    switch (status) {
      case 'requested':
        return Colors.orange;
      case 'in_printing':
        return Colors.blue;
      case 'printed':
        return Colors.green;
      case 'delivered':
        return Colors.teal;
      default:
        return Colors.grey;
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final canManage = auth.user?.canManage == true;

    return Column(
      children: [
        // فلاتر الحالة (للمشرفين)
        if (canManage)
          SizedBox(
            height: 56,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding:
                  const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              children: _filters.map((filter) {
                final selected = _statusFilter == filter.$1;
                return Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: FilterChip(
                    label: Text(filter.$2),
                    selected: selected,
                    onSelected: (_) {
                      setState(() => _statusFilter = filter.$1);
                      context
                          .read<CertificateProvider>()
                          .fetchCertificates(status: filter.$1);
                    },
                    selectedColor: AppTheme.primaryColor.withOpacity(0.15),
                    checkmarkColor: AppTheme.primaryColor,
                  ),
                );
              }).toList(),
            ),
          ),
        Expanded(
          child: Consumer<CertificateProvider>(
            builder: (context, provider, child) {
              if (provider.isLoading && provider.certificates.isEmpty) {
                return const Center(child: CircularProgressIndicator());
              }

              if (provider.certificates.isEmpty) {
                return const EmptyState(
                  icon: Icons.workspace_premium_outlined,
                  message: 'لا توجد شهادات بعد',
                );
              }

              return RefreshIndicator(
                onRefresh: () =>
                    provider.fetchCertificates(status: _statusFilter),
                child: ListView.builder(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.only(top: 4, bottom: 24),
                  itemCount: provider.certificates.length,
                  itemBuilder: (context, index) {
                    final certificate = provider.certificates[index];
                    final color = _statusColor(certificate.status);
                    return Card(
                      margin: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 6),
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor:
                              AppTheme.secondaryColor.withOpacity(0.15),
                          child: const Icon(Icons.workspace_premium,
                              color: AppTheme.secondaryColor),
                        ),
                        title: Text(
                          certificate.studentName,
                          style:
                              const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        subtitle: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                                '${certificate.partsCompleted.length} جزء • ${intl.DateFormat('yyyy/MM/dd').format(certificate.issueDate)}'),
                            Text(certificate.certificateNumber,
                                style: TextStyle(
                                    fontSize: 11,
                                    color: Colors.grey[500])),
                          ],
                        ),
                        trailing: Chip(
                          label: Text(
                            certificate.statusArabic,
                            style: TextStyle(fontSize: 11, color: color),
                          ),
                          backgroundColor: color.withOpacity(0.1),
                          side: BorderSide.none,
                        ),
                        onTap: () => _showCertificateActions(certificate),
                      ),
                    );
                  },
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}
