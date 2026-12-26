import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../providers/auth_provider.dart';
import '../../providers/fee_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// **رسومُ الطلاب — شاشةُ الشهر.**
///
/// «يظهر للشيخ من لم يدفع ومن دفع وكم باقٍ كإحصائية، ومن هم
/// المتأخّرون، وإرسالُ تنبيهٍ لهم.»
///
/// والشيخُ يرى طلابَ حلقاته والإدارةُ كلَّ الدار — **والقصرُ في
/// الخادم** لا ههنا، فالشاشةُ تعرض ما وصلها.
class FeesScreen extends StatefulWidget {
  const FeesScreen({super.key});

  @override
  State<FeesScreen> createState() => _FeesScreenState();
}

class _FeesScreenState extends State<FeesScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => context.read<FeeProvider>().load());
  }

  /// شهرٌ يُقرأ: «كانون الأول ٢٠٢٦»
  static const _months = [
    'كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران',
    'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'
  ];

  /// **والتنقّلُ بالشهر لا بالثلاثين يوماً**: كانونُ الثاني يسبقه
  /// كانونُ الأول من السنة التي قبلها
  void _shift(int by) {
    final p = context.read<FeeProvider>();
    final ord = p.year * 12 + (p.month - 1) + by;
    p.load(year: ord ~/ 12, month: (ord % 12) + 1);
  }

  Future<void> _payDialog(Map<String, dynamic> row) async {
    final p = context.read<FeeProvider>();
    final name = '${row['student']?['name'] ?? ''}';
    final remaining = num.tryParse('${row['remaining'] ?? 0}') ?? 0;
    final amountC = TextEditingController(
        text: remaining > 0 ? '${remaining.round()}' : '');
    final noteC = TextEditingController();

    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('دفع رسوم $name'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('عن شهر ${_months[p.month - 1]} ${p.year}',
                style: TextStyle(fontSize: 12, color: Colors.grey[600])),
            Text('الباقي عليه: ${p.money(remaining)}',
                style: TextStyle(fontSize: 12, color: Colors.grey[600])),
            const SizedBox(height: 12),
            TextField(
              controller: amountC,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: InputDecoration(
                labelText: 'المبلغ المقبوض',
                suffixText: p.currency.isEmpty ? null : p.currency,
                isDense: true,
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: noteC,
              decoration: const InputDecoration(
                labelText: 'ملاحظة (اختياري)',
                isDense: true,
              ),
            ),
            const SizedBox(height: 8),
            Text('ويُقبَل الدفعُ على دفعات — تُجمَع في الشهر نفسِه.',
                style: TextStyle(fontSize: 11, color: Colors.grey[600])),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('سجّل الدفع')),
        ],
      ),
    );
    if (go != true || !mounted) return;

    final value = num.tryParse(amountC.text.trim());
    if (value == null || value <= 0) {
      showAppSnackBar(context, 'اكتب مبلغاً أكبر من صفر', isError: true);
      return;
    }
    final ok = await p.pay('${row['student']?['id']}',
        amount: value, note: noteC.text);
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'سُجّلت الدفعة' : (p.error ?? 'تعذّر التسجيل'),
        isError: !ok);
  }

  /// **رسمُ الطالب الخاصّ** — إعفاءٌ أو مبلغٌ يخالف رسمَ الدار
  Future<void> _studentFeeDialog(Map<String, dynamic> row) async {
    final p = context.read<FeeProvider>();
    final name = '${row['student']?['name'] ?? ''}';
    final c = TextEditingController();
    num? picked;

    final choice = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('رسمُ $name'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('رسمُ الدار الآن: ${p.money(p.settings['amount'])}',
                style: TextStyle(fontSize: 12, color: Colors.grey[600])),
            const SizedBox(height: 10),
            TextField(
              controller: c,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: const InputDecoration(
                labelText: 'رسمٌ خاصٌّ به', isDense: true),
            ),
            const SizedBox(height: 10),
            Text(
              'والمعفى لا يُعَدّ متأخّراً ولا يدخل في «كم باقٍ».',
              style: TextStyle(fontSize: 11, color: Colors.grey[600]),
            ),
          ],
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, 'cancel'),
              child: const Text('إلغاء')),
          TextButton(
              onPressed: () => Navigator.pop(ctx, 'default'),
              child: const Text('رسمُ الدار')),
          TextButton(
              onPressed: () => Navigator.pop(ctx, 'exempt'),
              child: const Text('إعفاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, 'custom'),
              child: const Text('حفظ')),
        ],
      ),
    );
    if (choice == null || choice == 'cancel' || !mounted) return;

    if (choice == 'custom') {
      picked = num.tryParse(c.text.trim());
      if (picked == null || picked < 0) {
        showAppSnackBar(context, 'اكتب مبلغاً صحيحاً', isError: true);
        return;
      }
    } else if (choice == 'exempt') {
      picked = 0;
    } else {
      picked = null; // رسمُ الدار
    }

    final ok = await p.setStudentFee('${row['student']?['id']}', picked);
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'حُفظ' : (p.error ?? 'تعذّر الحفظ'),
        isError: !ok);
  }

  Future<void> _remind() async {
    final p = context.read<FeeProvider>();
    final late = p.whereState({'late'}).length;
    if (late == 0) {
      showAppSnackBar(context, 'لا متأخّرين في هذا الشهر');
      return;
    }
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تذكيرُ المتأخّرين'),
        content: Text(
            'يُرسَل تذكيرٌ إلى $late، ومعهم أولياءُ أمورهم — '
            'فالوليُّ هو الذي يدفع.'),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('أرسِل')),
        ],
      ),
    );
    if (go != true || !mounted) return;
    final n = await p.remind();
    if (!mounted) return;
    showAppSnackBar(context,
        n == null ? (p.error ?? 'تعذّر الإرسال') : 'أُرسل التذكيرُ إلى $n',
        isError: n == null);
  }

  @override
  Widget build(BuildContext context) {
    final p = context.watch<FeeProvider>();
    final auth = context.watch<AuthProvider>();
    final manages = const ['super_admin', 'admin'].contains(auth.user?.role);

    return Scaffold(
      appBar: AppBar(
        title: const Text('رسوم الطلاب'),
        actions: [
          if (manages)
            IconButton(
              tooltip: 'إعداد الرسوم',
              icon: const Icon(Icons.settings_outlined),
              onPressed: () => _settingsSheet(p),
            ),
        ],
      ),
      body: p.isLoading && p.rows.isEmpty
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: () => p.load(),
              child: ListView(
                padding: padSafeBottom(context, const EdgeInsets.all(12)),
                children: [
                  _monthBar(p),
                  const SizedBox(height: 12),
                  if (!p.enabled)
                    _notEnabled(manages, p)
                  else ...[
                    _summaryCard(p),
                    const SizedBox(height: 12),
                    if (manages && p.whereState({'late'}).isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: FilledButton.icon(
                          onPressed: _remind,
                          icon: const Icon(Icons.notifications_active_outlined),
                          label: Text(
                              'ذكِّر المتأخّرين (${p.whereState({'late'}).length})'),
                        ),
                      ),
                    _group(p, 'المتأخّرون', {'late'}, Colors.red, manages),
                    _group(p, 'لم يدفعوا بعد', {'due', 'partial'},
                        Colors.orange, manages),
                    _group(p, 'دفعوا', {'paid'}, Colors.green, manages),
                    _group(p, 'معفَون', {'exempt'}, Colors.blueGrey, manages),
                  ],
                  if (p.error != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 16),
                      child: Text(p.error!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Colors.red)),
                    ),
                  const SizedBox(height: 24),
                ],
              ),
            ),
    );
  }

  Widget _monthBar(FeeProvider p) => Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          IconButton(
            icon: const Icon(Icons.chevron_right),
            onPressed: p.isLoading ? null : () => _shift(-1),
            tooltip: 'الشهر السابق',
          ),
          Expanded(
            child: Text('${_months[p.month - 1]} ${p.year}',
                textAlign: TextAlign.center,
                style: const TextStyle(
                    fontSize: 16, fontWeight: FontWeight.bold)),
          ),
          IconButton(
            icon: const Icon(Icons.chevron_left),
            onPressed: p.isLoading ? null : () => _shift(1),
            tooltip: 'الشهر التالي',
          ),
        ],
      );

  Widget _notEnabled(bool manages, FeeProvider p) => Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            children: [
              const Icon(Icons.payments_outlined, size: 40, color: Colors.grey),
              const SizedBox(height: 10),
              const Text('رسومُ الطلاب غير مُفعَّلة في هذه الدار',
                  textAlign: TextAlign.center),
              const SizedBox(height: 6),
              Text(
                manages
                    ? 'فعِّلها من إعداد الرسوم أعلاه، وحدِّد المبلغ ويومَ الاستحقاق.'
                    : 'يُفعِّلها مديرُ الدار أو مشرفُها.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, color: Colors.grey[600]),
              ),
            ],
          ),
        ),
      );

  Widget _summaryCard(FeeProvider p) {
    final s = p.summary;
    Widget tile(String label, String value, Color color) => Expanded(
          child: Column(
            children: [
              Text(value,
                  style: TextStyle(
                      fontSize: 17, fontWeight: FontWeight.bold, color: color)),
              Text(label,
                  style: TextStyle(fontSize: 11, color: Colors.grey[600])),
            ],
          ),
        );

    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 10),
        child: Column(
          children: [
            Row(children: [
              tile('المحصَّل', p.money(s['collected']), Colors.green),
              tile('الباقي', p.money(s['remaining']), Colors.orange),
              tile('المتوقَّع', p.money(s['expected']), AppTheme.primaryColor),
            ]),
            const Divider(height: 22),
            Row(children: [
              tile('دفعوا', '${s['paid'] ?? 0}', Colors.green),
              tile('متأخّرون', '${s['late'] ?? 0}', Colors.red),
              tile('الطلاب', '${s['students'] ?? 0}', Colors.blueGrey),
              tile('معفَون', '${s['exempt'] ?? 0}', Colors.grey),
            ]),
          ],
        ),
      ),
    );
  }

  Widget _group(FeeProvider p, String title, Set<String> states, Color color,
      bool manages) {
    final list = p.whereState(states);
    if (list.isEmpty) return const SizedBox.shrink();
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ExpansionTile(
        initiallyExpanded: states.contains('late') || states.contains('due'),
        title: Row(children: [
          Container(width: 9, height: 9,
              decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
          const SizedBox(width: 8),
          Text(title, style: const TextStyle(fontSize: 14.5)),
          const SizedBox(width: 6),
          Text('(${list.length})',
              style: TextStyle(fontSize: 12.5, color: Colors.grey[600])),
        ]),
        children: list.map((r) {
          final exempt = r['state'] == 'exempt';
          final paidAll = r['state'] == 'paid';
          return ListTile(
            dense: true,
            title: Text('${r['student']?['name'] ?? ''}',
                style: const TextStyle(fontSize: 14)),
            subtitle: Text(
              exempt
                  ? 'معفى من الرسوم'
                  : 'المستحقّ ${p.money(r['due'])} • '
                      'المدفوع ${p.money(r['paid'])} • '
                      'الباقي ${p.money(r['remaining'])}',
              style: const TextStyle(fontSize: 11.5),
            ),
            trailing: Wrap(
              spacing: 4,
              children: [
                if (manages)
                  IconButton(
                    tooltip: 'رسمُه الخاصّ',
                    icon: const Icon(Icons.price_change_outlined, size: 20),
                    onPressed: () => _studentFeeDialog(r),
                  ),
                // **وزرُّ الدفع لمن عليه شيء** — ولا يُعرَض لمعفىً ولا
                // لمن أتمّ، فالكبسُ عليه يُنشئ دفعةً لا معنى لها
                if (!exempt && !paidAll)
                  IconButton(
                    tooltip: 'دفع الرسوم',
                    icon: const Icon(Icons.payments_outlined,
                        size: 20, color: AppTheme.primaryColor),
                    onPressed: () => _payDialog(r),
                  ),
              ],
            ),
          );
        }).toList(),
      ),
    );
  }

  Future<void> _settingsSheet(FeeProvider p) async {
    final amountC =
        TextEditingController(text: '${p.settings['amount'] ?? ''}');
    final currencyC =
        TextEditingController(text: '${p.settings['currency'] ?? ''}');
    final dayC = TextEditingController(text: '${p.settings['dueDay'] ?? 5}');
    bool on = p.enabled;

    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setInner) => AlertDialog(
          title: const Text('إعدادُ الرسوم'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                value: on,
                onChanged: (v) => setInner(() => on = v),
                title: const Text('تفعيل رسوم الطلاب',
                    style: TextStyle(fontSize: 14)),
              ),
              TextField(
                controller: amountC,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                decoration: const InputDecoration(
                    labelText: 'الرسم الشهريّ', isDense: true),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: currencyC,
                decoration: const InputDecoration(
                    labelText: 'العملة', hintText: 'شيكل', isDense: true),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: dayC,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                    labelText: 'يوم الاستحقاق من الشهر', isDense: true),
              ),
              const SizedBox(height: 8),
              Text(
                'ومن مضى يومُ استحقاقِ شهرِه ولم يُتِمَّ فهو متأخّر. '
                'ويُقصَر اليومُ على آخر الشهر فيما لا يبلغه.',
                style: TextStyle(fontSize: 11, color: Colors.grey[600]),
              ),
            ],
          ),
          actions: [
            TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: const Text('إلغاء')),
            ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: const Text('حفظ')),
          ],
        ),
      ),
    );
    if (go != true || !mounted) return;

    final day = int.tryParse(dayC.text.trim()) ?? 5;
    if (day < 1 || day > 31) {
      showAppSnackBar(context, 'يومُ الاستحقاق من ١ إلى ٣١', isError: true);
      return;
    }
    final ok = await p.saveSettings(
      enabled: on,
      amount: num.tryParse(amountC.text.trim()) ?? 0,
      currency: currencyC.text.trim(),
      dueDay: day,
    );
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'حُفظ الإعداد' : (p.error ?? 'تعذّر الحفظ'),
        isError: !ok);
  }
}
