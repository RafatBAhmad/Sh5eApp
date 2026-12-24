import 'dart:io' show Platform;

import 'package:flutter/material.dart';

import '../../services/api_service.dart';
import '../../utils/theme.dart';
import '../../utils/whatsapp.dart';
import '../../widgets/common.dart';

/// حالة اشتراك الدار لمديرها/مشرفيها: الباقة الحالية، تاريخ البداية والنهاية،
/// عدّاد الأيام المتبقية، وأسعار الباقات مع زر تواصل واتساب للتجديد.
class SubscriptionScreen extends StatefulWidget {
  const SubscriptionScreen({super.key});

  @override
  State<SubscriptionScreen> createState() => _SubscriptionScreenState();
}

class _SubscriptionScreenState extends State<SubscriptionScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  String? _error;

  static const _planNames = {
    'trial': 'فترة تجريبية',
    'free': 'مجانية (منحة)',
    'monthly': 'شهرية',
    'semiannual': 'نصف سنوية (6 أشهر)',
    'yearly': 'سنوية',
    'lifetime': 'مدى الحياة',
    'paid': 'مدفوعة',
  };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await ApiService()
          .get('/institutes/me/subscription', requiresAuth: true);
      if (!mounted) return;
      if (res['success'] == true) {
        setState(() {
          _data = Map<String, dynamic>.from(res['data'] as Map);
          _loading = false;
        });
      } else {
        setState(() {
          _error = res['message']?.toString() ?? 'تعذّر جلب حالة الاشتراك';
          _loading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذّر جلب حالة الاشتراك';
        _loading = false;
      });
    }
  }

  String _fmt(dynamic iso) {
    final d = DateTime.tryParse(iso?.toString() ?? '')?.toLocal();
    if (d == null) return '—';
    return '${d.year}/${d.month.toString().padLeft(2, '0')}/${d.day.toString().padLeft(2, '0')}';
  }

  /// لون وأيقونة ونص حسب حالة الاشتراك
  (Color, IconData, String) _statusVisual(Map sub) {
    final status = '${sub['status']}';
    final days = sub['daysRemaining'];
    if (sub['pendingDeletion'] == true) {
      return (Colors.red, Icons.delete_forever, 'مجمّدة بداعي الحذف');
    }
    if (status == 'suspended') {
      return (Colors.red, Icons.lock_outline, 'مجمّدة');
    }
    if (status == 'grace') {
      return (Colors.orange, Icons.timer_outlined, 'انتهى — مهلة سماح');
    }
    if (days != null && days is num && days <= 3) {
      return (Colors.orange, Icons.warning_amber_rounded, 'ينتهي قريباً');
    }
    return (Colors.green, Icons.verified_outlined, 'نشِط');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(title: const Text('اشتراك الدار')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _data == null
              ? ErrorRetry(
                  message: _error ?? 'تعذّر جلب حالة الاشتراك',
                  onRetry: _load,
                )
              : RefreshIndicator(onRefresh: _load, child: _body()),
    );
  }

  Widget _body() {
    final d = _data!;
    final sub = (d['subscription'] ?? const {}) as Map;
    final quotes = (d['quotes'] ?? const {}) as Map;
    final activeMembers = d['activeMembers'] ?? 0;
    final whatsapp = '${d['contactWhatsapp'] ?? ''}';
    final (color, icon, statusText) = _statusVisual(sub);
    // سياسة App Store تمنع عرض الأسعار أو التوجيه لدفع خارج التطبيق.
    // الاشتراك مؤسسي تشتريه الدار مباشرة منّا، والمستخدم هنا يرى حالته فقط.
    final hidePurchase = Platform.isIOS;
    final days = sub['daysRemaining'];

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: padSafeBottom(context, const EdgeInsets.all(16)),
      children: [
        // ===== بطاقة الحالة =====
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: [color.withValues(alpha: 0.9), color],
              begin: Alignment.topRight,
              end: Alignment.bottomLeft,
            ),
            borderRadius: BorderRadius.circular(AppTheme.radiusXl),
          ),
          child: Column(
            children: [
              Icon(icon, color: Colors.white, size: 40),
              const SizedBox(height: 10),
              Text(statusText,
                  style: const TextStyle(
                      color: Colors.white,
                      fontSize: 18,
                      fontWeight: FontWeight.bold)),
              const SizedBox(height: 4),
              Text(
                'الباقة: ${_planNames['${sub['plan']}'] ?? sub['plan']}',
                style: const TextStyle(color: Colors.white70),
              ),
              if (days != null && days is num) ...[
                const SizedBox(height: 14),
                Text(
                  days >= 0
                      ? '$days ${days == 1 ? 'يوم' : 'يوماً'} متبقٍّ'
                      : 'انتهى قبل ${days.abs()} يوماً',
                  style: const TextStyle(
                      color: Colors.white,
                      fontSize: 26,
                      fontWeight: FontWeight.bold),
                ),
              ],
              if (sub['expiresAt'] == null &&
                  ('${sub['plan']}' == 'lifetime' || '${sub['plan']}' == 'free'))
                const Padding(
                  padding: EdgeInsets.only(top: 12),
                  child: Text('بلا تاريخ انتهاء',
                      style: TextStyle(
                          color: Colors.white, fontWeight: FontWeight.bold)),
                ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // ===== التواريخ =====
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Row(
                  children: [
                    Icon(Icons.event_outlined,
                        color: AppTheme.primaryColor, size: 20),
                    SizedBox(width: 8),
                    Text('مدة الاشتراك',
                        style: TextStyle(
                            fontWeight: FontWeight.bold, fontSize: 15)),
                  ],
                ),
                const SizedBox(height: 12),
                _row('من', _fmt(sub['startedAt'])),
                _row('إلى',
                    sub['expiresAt'] == null ? 'بلا انتهاء' : _fmt(sub['expiresAt'])),
                if (sub['graceUntil'] != null)
                  _row('مهلة السماح حتى', _fmt(sub['graceUntil']),
                      color: Colors.orange),
                if (sub['pendingDeletion'] == true)
                  _row('حذف نهائي بتاريخ',
                      _fmt(sub['deletionScheduledFor']),
                      color: Colors.red),
              ],
            ),
          ),
        ),

        // ===== تنبيه عند الحاجة للتجديد =====
        if ('${sub['status']}' != 'active' ||
            (days != null && days is num && days <= 3))
          Card(
            color: Colors.orange.withValues(alpha: 0.12),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  const Icon(Icons.info_outline, color: Colors.orange),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      hidePurchase
                          ? 'اشتراك الدار تديره مؤسستكم مع إدارة التطبيق '
                              'خارج التطبيق. راجع مسؤول الدار لتجديده.'
                          : 'للتجديد أو التفعيل تواصل مع إدارة التطبيق عبر '
                              'واتساب، وسيُفعَّل اشتراكك فوراً بعد الدفع.',
                      style: const TextStyle(fontSize: 13),
                    ),
                  ),
                ],
              ),
            ),
          ),

        // ===== الباقات والأسعار (مخفية على iOS بحكم سياسة App Store) =====
        if (!hidePurchase) ...[
        const Padding(
          padding: EdgeInsets.fromLTRB(4, 18, 4, 8),
          child: Row(
            children: [
              Icon(Icons.workspace_premium_outlined,
                  color: AppTheme.primaryColor, size: 20),
              SizedBox(width: 8),
              Text('الباقات المتاحة',
                  style:
                      TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
            ],
          ),
        ),
        // عدد الأعضاء الذي تُحسب عليه الفاتورة
        Card(
          color: AppTheme.primaryColor.withValues(alpha: 0.07),
          child: ListTile(
            leading: const Icon(Icons.people_outline,
                color: AppTheme.primaryColor),
            title: Text('$activeMembers عضواً في دارك'),
            subtitle: const Text(
                'الفاتورة تُحسب على كل الأعضاء: المدير والمشرف والشيخ '
                'وولي الأمر والطالب',
                style: TextStyle(fontSize: 12)),
          ),
        ),
        const SizedBox(height: 4),

        ...['monthly', 'semiannual', 'yearly'].map((key) {
          final p = (quotes[key] ?? const {}) as Map;
          if (p['enabled'] == false) return const SizedBox.shrink();
          final per = p['pricePerMember'] ?? 0;
          final months = p['months'] ?? 1;
          final total = p['total'] ?? 0;
          final cur = p['currency'] ?? '';
          return Card(
            margin: const EdgeInsets.only(bottom: 8),
            child: ListTile(
              leading: const Icon(Icons.local_offer_outlined,
                  color: AppTheme.secondaryColor),
              title: Text('${p['label'] ?? _planNames[key]}',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              subtitle: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                      '$per $cur للعضو/شهر × $activeMembers عضواً'
                      '${months == 1 ? '' : ' × $months أشهر'}',
                      style: const TextStyle(fontSize: 12)),
                  Text('الإجمالي: $total $cur',
                      style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          color: AppTheme.primaryColor)),
                  if (p['minimumApplied'] == true)
                    const Text('(طُبِّق الحد الأدنى)',
                        style: TextStyle(fontSize: 11, color: Colors.orange)),
                ],
              ),
              trailing: whatsapp.isEmpty
                  ? null
                  : FilledButton.icon(
                      icon: const Icon(Icons.chat, size: 18),
                      label: const Text('اطلب'),
                      onPressed: () => openWhatsApp(
                        context,
                        whatsapp,
                        message: 'السلام عليكم، أرغب بتفعيل الباقة '
                            '"${p['label'] ?? _planNames[key]}" '
                            'لدار «${d['institute']?['name'] ?? ''}» '
                            '($activeMembers عضواً — ${p['total'] ?? 0} ${p['currency'] ?? ''}).',
                      ),
                    ),
            ),
          );
        }),
        ],

        // ===== زر تواصل عام (مخفي على iOS) =====
        if (!hidePurchase && whatsapp.isNotEmpty) ...[
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              icon: const Icon(Icons.support_agent),
              label: const Text('تواصل مع إدارة التطبيق'),
              onPressed: () => openWhatsApp(
                context,
                whatsapp,
                message: 'السلام عليكم، بخصوص اشتراك دار '
                    '«${d['institute']?['name'] ?? ''}».',
              ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _row(String label, String value, {Color? color}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(label, style: const TextStyle(fontSize: 13)),
            Text(value,
                style: TextStyle(
                    fontWeight: FontWeight.bold, fontSize: 13, color: color)),
          ],
        ),
      );
}
