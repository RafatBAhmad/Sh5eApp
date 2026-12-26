import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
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
  bool _backfilling = false;

  static const _filters = [
    (null, 'الكل'),
    // ولا يُقال «بانتظار الطباعة»: هي حالةُ كلِّ شهادةٍ تُصدَر، ويعود
    // إليها الطلبُ الملغى — فلا تدلّ على إرسالٍ وقع. ولا «لم تُطبع
    // بعد»: تَشمل ما هو تحت المكبس. و«صدرت» تصف ولا تدّعي
    ('requested', 'صدرت ولم تُطبع'),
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
    // والمزوّدان يُلتقطان قبل الفجوة غير المتزامنة، فلا يُسأل `context`
    // بعدها البتّة — أوضحُ من حارسٍ يُقرأ فيُختلَف فيه
    final certificates = context.read<CertificateProvider>();
    final ok = await press.sendCertificate(certificate.id);
    if (!mounted) return;
    showAppSnackBar(
      context,
      ok ? 'تم إرسال الشهادة للمطبعة' : (press.error ?? 'تعذّر الإرسال'),
      isError: !ok,
    );
    // ويُعاد الجلبُ ليظهر خبرُ المطبعة على البطاقة في حينه — ولولاه
    // بقيت كمن لم تُرسَل حتى يُغلَق التبويبُ ويُفتَح.
    //
    // **ويُمرَّر المُرشِّحُ القائم**: `fetchCertificates()` بلا وسيطٍ
    // تكتب `_statusFilter = null`، فينقلب التبويبُ إلى «الكل» تحت يد
    // الشيخ بعد إرسالةٍ واحدة — وهو لم يطلب ذلك
    //
    // **ويُعاد عند الإخفاق أيضاً** — بل هو موضعُ الحاجة: أشيعُ أسبابه
    // «يوجد طلب طباعة قائم لهذه الشهادة»، أي أنّ ما بين يدَي الشيخ
    // قديمٌ لا يعلم به. فلو لم يُعَد بقيت البطاقةُ على كذبها
    await certificates.fetchCertificates(status: _statusFilter);
  }

  /// إصدار ما فات من دروعٍ وشهادات: من أتمّ سرد كتلةٍ قبل إضافة الدرع،
  /// ومن نجح في تسميعه وتعثّر إنشاء شهادته. لا يُكرَّر ما صدر، ولا
  /// يُبعث ما حُذف قصداً
  Future<void> _backfillShields() async {
    setState(() => _backfilling = true);
    final provider = context.read<CertificateProvider>();
    final message = await provider.backfillShields();
    if (!mounted) return;
    setState(() => _backfilling = false);
    showAppSnackBar(
      context,
      message ?? (provider.error ?? 'تعذّر الاستدراك'),
      isError: message == null,
    );
  }

  /// حذف شهادة أو درع بعد تأكيد — سجل التسميع لا يُمَس، وطلب الطباعة
  /// القائم يُلغى معها
  Future<void> _deleteCertificate(Certificate certificate) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(certificate.isShield
            ? 'حذف الدرع من القائمة'
            : 'حذف الشهادة من القائمة'),
        content: Text(
          'ستُحذف ${certificate.isShield ? 'درع' : 'شهادة'} '
          '${certificate.studentName} من القائمة'
          '${certificate.status == 'delivered' ? '' : '، ويُلغى طلب طباعتها '
              'في المطبعة إن كان قائماً'}.\n'
          'سجل التسميع وإحصاءات الطالب تبقى كما هي.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('تراجع'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: TextButton.styleFrom(foregroundColor: Colors.red),
            child: const Text('حذف'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final provider = context.read<CertificateProvider>();
    final err = await provider.deleteCertificate(certificate.id);
    if (!mounted) return;
    showAppSnackBar(context, err ?? 'تم حذف الشهادة من القائمة',
        isError: err != null);
  }

  Future<void> _showCertificateActions(Certificate certificate) async {
    final auth = context.read<AuthProvider>();
    final canManage = auth.user?.canManage == true;

    await showAppSheet(
      context,
      builder: (sheetContext) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: Icon(
                  certificate.isShield
                      ? Icons.shield_moon_outlined
                      : Icons.workspace_premium,
                  color: AppTheme.secondaryColor),
              title: Text(certificate.isShield
                  ? '${certificate.title} — ${certificate.studentName}'
                  : 'شهادة ${certificate.studentName}'),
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
              // **وما هو عند المطبعة لا يُرسَل ثانيةً.** وكان الزرُّ
              // يُعرَض على حاله فيردُّ الخادمُ «يوجد طلب قائم» — خبرٌ
              // يُقال بعد الضغط، وحقُّه أن يُقال قبله
              // **ولا تُعتَّم**: `enabled: false` تُبهت العنوانَ والوصف
              // معاً، والوصفُ هو خبرُ المطبعة — أي الذي قام هذا العملُ
              // لأجله. و`onTap: null` تكفي: لا تُستجيب، ولا تَطمِس
              ListTile(
                leading: Icon(
                  // **ولا يُوضَع لها علامةُ تمام**: `atPress` تعني
                  // «بانتظار أن تبدأ» أو «تُطبع الآن» — لا «فرغت منها».
                  // وصحُّ الإتمام على شيءٍ لم يتمّ هو صنفُ اللبس الذي
                  // قام هذا العملُ لرفعه
                  certificate.atPress
                      ? Icons.hourglass_empty
                      : Icons.local_shipping_outlined,
                  color: certificate.atPress
                      ? Colors.grey.shade700
                      : AppTheme.primaryColor,
                ),
                title: Text(
                    certificate.atPress ? 'عند المطبعة' : 'إرسال للمطبعة'),
                subtitle: Text(
                  certificate.pressNote ?? 'لطباعة الشهادة لدى المطبعة المرتبطة',
                ),
                onTap: certificate.atPress
                    ? null
                    : () async {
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
              // الحذف في كل حال لا بعد التسليم وحده: درعٌ صدر بمدىً
              // خاطئ أو شهادةٌ لغير صاحبها لا يُنتظر بها التسليم
              const Divider(),
              ListTile(
                leading: const Icon(Icons.delete_outline, color: Colors.red),
                title: const Text('حذف من القائمة',
                    style: TextStyle(color: Colors.red)),
                subtitle: Text(
                  certificate.status == 'delivered'
                      ? 'سجل التسميع وإحصاءاته تبقى كما هي'
                      : 'ويُلغى طلب طباعتها في المطبعة',
                ),
                onTap: () async {
                  Navigator.pop(sheetContext);
                  await _deleteCertificate(certificate);
                },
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

  /// لونُ خبر المطبعة — والملغى تحذيرٌ لا خبرٌ عاديّ، فقد ظنّها صاحبُها
  /// ماضيةً وقد رُدَّت
  Color _pressColor(Certificate c) {
    // والمتعذّرُ حالُ خللٍ لا خبرٌ عاديّ — فيُلوَّن بلونه
    if (c.printOrderUnknown) return AppTheme.errorColor;
    switch (c.printOrderStatus) {
      case 'pending':
        return Colors.orange.shade800;
      case 'printing':
        return Colors.blue.shade800;
      case 'completed':
        return Colors.green.shade800;
      case 'cancelled':
        // لونُ السِّمة لا لونٌ مكتوبٌ ههنا وحدَه
        return AppTheme.errorColor;
      default:
        return Colors.grey.shade700;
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
        // شهادة آخر الفصل: تخصّ صاحب الصفحة نفسه، لا الشهادات المطبوعة.
        // ومن يدير الدار يفتحها من تقرير الطالب لا من هنا — هذه صفحته هو
        if (!canManage && auth.user?.id != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            child: OutlinedButton.icon(
              icon: const Icon(Icons.workspace_premium_outlined, size: 18),
              label: const Text('شهادة نهاية الفصل'),
              onPressed: () => context.push(
                  '/reports/student/${auth.user!.id}/term-certificate'),
            ),
          ),
        // الاستدراك: لمن أتمّ سرداً قبل إضافة الدرع فلم ينله، ولمن نجح
        // في تسميعه وتعثّر إنشاء شهادته
        if (canManage)
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
            child: OutlinedButton.icon(
              icon: _backfilling
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.shield_moon_outlined, size: 18),
              label: const Text('استدراك الدروع والشهادات'),
              onPressed: _backfilling ? null : _backfillShields,
            ),
          ),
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
                  padding: padSafeBottom(context, const EdgeInsets.only(top: 4, bottom: 24)),
                  itemCount: provider.certificates.length,
                  itemBuilder: (context, index) {
                    final certificate = provider.certificates[index];
                    final color = _statusColor(certificate.status);
                    return Card(
                      margin: const EdgeInsets.symmetric(
                          horizontal: 12, vertical: 6),
                      child: ListTile(
                        // الدرع يُميَّز عن الشهادة برمزه — فهو على السرد
                        leading: CircleAvatar(
                          backgroundColor:
                              AppTheme.secondaryColor.withOpacity(0.15),
                          child: Icon(
                              certificate.isShield
                                  ? Icons.shield_moon_outlined
                                  : Icons.workspace_premium,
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
                                '${certificate.title} • ${intl.DateFormat('yyyy/MM/dd').format(certificate.issueDate)}'),
                            Text(certificate.certificateNumber,
                                style: TextStyle(
                                    fontSize: 11,
                                    color: Colors.grey[500])),
                            // **خبرُ المطبعة يُقال على البطاقة.** ولولاه
                            // لم يفرّق صاحبُ الدار بين شهادةٍ أرسلها
                            // وأخرى لم يُرسلها: وسمُهما واحد
                            if (certificate.pressNote != null)
                              Padding(
                                padding: const EdgeInsets.only(top: 3),
                                child: Row(
                                  children: [
                                    Icon(Icons.local_shipping_outlined,
                                        size: 12,
                                        color: _pressColor(certificate)),
                                    const SizedBox(width: 4),
                                    Expanded(
                                      child: Text(
                                        certificate.pressNote!,
                                        style: TextStyle(
                                            fontSize: 11,
                                            color: _pressColor(certificate)),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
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
