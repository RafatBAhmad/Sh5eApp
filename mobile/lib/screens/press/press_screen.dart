import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../providers/press_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// لوحة المطبعة (لمالك المطبعة): معلومات المطبعة ورمز الربط،
/// الدور المرتبطة، وطلبات الطباعة الواردة مع متابعة حالتها.
class PressScreen extends StatefulWidget {
  const PressScreen({super.key});

  @override
  State<PressScreen> createState() => _PressScreenState();
}

class _PressScreenState extends State<PressScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<PressProvider>().loadMyPress();
    });
  }

  @override
  Widget build(BuildContext context) {
    final press = context.watch<PressProvider>();

    if (press.isLoading && press.myPress == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    // لا يملك مطبعة بعد → نموذج الإنشاء
    if (press.myPress == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('المطبعة')),
        body: const ResponsiveCenter(child: _CreatePressForm()),
      );
    }

    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: Text(press.myPress!['name'] ?? 'مطبعتي'),
          // **والوسومُ تُقرأ على الأخضر الداكن.** كانت تأخذ ألوانَها من
          // السِّمة، فيخرج غيرُ المختار رمادياً باهتاً على داكنٍ —
          // لا يكاد يُرى، ولا يبلغ أدنى ما يُشترَط من التباين.
          bottom: const TabBar(
            labelColor: Colors.white,
            unselectedLabelColor: Colors.white70,
            indicatorColor: Colors.white,
            indicatorWeight: 3,
            labelStyle: TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
            unselectedLabelStyle: TextStyle(fontSize: 15),
            tabs: [
              Tab(text: 'المطبعة'),
              Tab(text: 'الدور'),
              Tab(text: 'الطلبات'),
            ],
          ),
        ),
        body: const TabBarView(
          children: [_PressInfoTab(), _LinkedDarsTab(), _OrdersTab()],
        ),
      ),
    );
  }
}

// ---------------- إنشاء مطبعة ----------------
class _CreatePressForm extends StatefulWidget {
  const _CreatePressForm();
  @override
  State<_CreatePressForm> createState() => _CreatePressFormState();
}

class _CreatePressFormState extends State<_CreatePressForm> {
  final _formKey = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _desc = TextEditingController();

  @override
  void dispose() {
    _name.dispose();
    _desc.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final p = context.read<PressProvider>();
    final ok = await p.createPress(
        name: _name.text.trim(), description: _desc.text.trim());
    if (!mounted) return;
    showAppSnackBar(context, ok ? 'تم إنشاء المطبعة' : (p.error ?? 'حدث خطأ'),
        isError: !ok);
  }

  @override
  Widget build(BuildContext context) {
    final loading = context.watch<PressProvider>().isLoading;
    return SingleChildScrollView(
      padding: padSafeBottom(context, const EdgeInsets.all(24)),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SizedBox(height: 12),
            const Icon(Icons.print_rounded,
                size: 64, color: AppTheme.primaryColor),
            const SizedBox(height: 16),
            Text('أنشئ مطبعتك لتستقبل شهادات الدور وتطبعها',
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodyLarge),
            const SizedBox(height: 24),
            TextFormField(
              controller: _name,
              decoration: const InputDecoration(
                labelText: 'اسم المطبعة',
                prefixIcon: Icon(Icons.print_outlined),
              ),
              validator: (v) =>
                  (v == null || v.trim().isEmpty) ? 'اسم المطبعة مطلوب' : null,
            ),
            const SizedBox(height: 16),
            TextFormField(
              controller: _desc,
              decoration: const InputDecoration(
                labelText: 'وصف / بيانات تواصل (اختياري)',
                prefixIcon: Icon(Icons.info_outline),
              ),
              maxLines: 2,
            ),
            const SizedBox(height: 24),
            ElevatedButton(
              onPressed: loading ? null : _submit,
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: loading
                    ? const SizedBox(
                        height: 22,
                        width: 22,
                        child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            valueColor:
                                AlwaysStoppedAnimation<Color>(Colors.white)),
                      )
                    : const Text('إنشاء المطبعة',
                        style: TextStyle(fontSize: 16)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ---------------- تبويب معلومات المطبعة ورمز الربط ----------------
class _PressInfoTab extends StatelessWidget {
  const _PressInfoTab();

  @override
  Widget build(BuildContext context) {
    final p = context.watch<PressProvider>();
    final press = p.myPress!;
    final valid = press['linkCodeValid'] == true;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            _StatCard(
                label: 'الدور المرتبطة',
                value: '${press['darsCount'] ?? 0}',
                icon: Icons.mosque_outlined),
            const SizedBox(width: 12),
            _StatCard(
                label: 'طلبات معلّقة',
                value: '${press['pendingOrders'] ?? 0}',
                icon: Icons.pending_actions),
          ],
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('رمز ربط الدور',
                    style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 4),
                // وانتهاءُ الصلاحية حالٌ تستدعي عملاً، لا تلميحٌ رمادي
                Text(
                  valid
                      ? 'أعطِ هذا الرمز لمدير الدار ليربط داره بمطبعتك (صالح 24 ساعة)'
                      : 'انتهت صلاحية الرمز — ولّد رمزاً جديداً',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: valid ? FontWeight.normal : FontWeight.bold,
                    color: valid ? Colors.grey[700] : AppTheme.errorColor,
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: SelectableText(
                        press['linkCode'] ?? '——',
                        style: TextStyle(
                          fontSize: 26,
                          fontWeight: FontWeight.bold,
                          letterSpacing: 3,
                          // والرمزُ المنتهي يُقرأ ولا يُطمَس: الرماديُّ
                          // الفاتح على الأبيض لا يبلغ أدنى التباين
                          color: valid
                              ? AppTheme.primaryColor
                              : Colors.grey.shade700,
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.copy),
                      tooltip: 'نسخ',
                      onPressed: () {
                        Clipboard.setData(
                            ClipboardData(text: press['linkCode'] ?? ''));
                        showAppSnackBar(context, 'تم نسخ الرمز');
                      },
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: () async {
                    final ok = await context.read<PressProvider>().regenerateLink();
                    if (context.mounted) {
                      showAppSnackBar(context,
                          ok ? 'تم توليد رمز جديد' : 'تعذّر التوليد',
                          isError: !ok);
                    }
                  },
                  icon: const Icon(Icons.refresh),
                  label: const Text('توليد رمز جديد'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

// ---------------- تبويب الدور المرتبطة ----------------
class _LinkedDarsTab extends StatefulWidget {
  const _LinkedDarsTab();
  @override
  State<_LinkedDarsTab> createState() => _LinkedDarsTabState();
}

class _LinkedDarsTabState extends State<_LinkedDarsTab> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => context.read<PressProvider>().loadLinkedDars());
  }

  @override
  Widget build(BuildContext context) {
    final p = context.watch<PressProvider>();
    if (p.isLoading && p.linkedDars.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (p.linkedDars.isEmpty) {
      return const Center(child: Text('لا توجد دور مرتبطة بعد'));
    }
    return RefreshIndicator(
      onRefresh: () => context.read<PressProvider>().loadLinkedDars(),
      child: ListView.builder(
        padding: const EdgeInsets.all(12),
        itemCount: p.linkedDars.length,
        itemBuilder: (context, i) {
          final d = p.linkedDars[i];
          return Card(
            child: ListTile(
              leading: AppAvatar(name: d['name'] ?? 'دار', imageData: d['logo']),
              title: Text(d['name'] ?? ''),
              subtitle: Text('طلبات معلّقة: ${d['pendingOrders'] ?? 0}'),
              trailing: IconButton(
                icon: const Icon(Icons.link_off, color: Colors.red),
                tooltip: 'فك الارتباط',
                onPressed: () async {
                  final ok = await showConfirmDialog(context,
                      title: 'فك الارتباط',
                      message: 'فك ارتباط دار «${d['name']}» بمطبعتك؟',
                      isDestructive: true);
                  if (!ok || !context.mounted) return;
                  final done =
                      await context.read<PressProvider>().unlinkDar(d['id']);
                  if (context.mounted) {
                    showAppSnackBar(context,
                        done ? 'تم فك الارتباط' : 'تعذّر فك الارتباط',
                        isError: !done);
                  }
                },
              ),
            ),
          );
        },
      ),
    );
  }
}

// ---------------- تبويب الطلبات ----------------
class _OrdersTab extends StatefulWidget {
  const _OrdersTab();
  @override
  State<_OrdersTab> createState() => _OrdersTabState();
}

class _OrdersTabState extends State<_OrdersTab> {
  String? _filter;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => context.read<PressProvider>().loadOrders());
  }

  static const _statusText = {
    'pending': 'بانتظار',
    'printing': 'قيد الطباعة',
    'completed': 'مكتمل',
    'cancelled': 'ملغى',
  };
  static const _statusColor = {
    'pending': Colors.orange,
    'printing': Colors.blue,
    'completed': Colors.green,
    'cancelled': Colors.grey,
  };

  @override
  Widget build(BuildContext context) {
    final p = context.watch<PressProvider>();
    return Column(
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            children: [
              _chip('الكل', null),
              _chip('بانتظار', 'pending'),
              _chip('قيد الطباعة', 'printing'),
              _chip('مكتمل', 'completed'),
            ],
          ),
        ),
        Expanded(
          child: p.isLoading && p.orders.isEmpty
              ? const Center(child: CircularProgressIndicator())
              : p.orders.isEmpty
                  ? const Center(child: Text('لا توجد طلبات'))
                  : RefreshIndicator(
                      onRefresh: () => context
                          .read<PressProvider>()
                          .loadOrders(status: _filter),
                      child: ListView.builder(
                        padding: const EdgeInsets.all(12),
                        itemCount: p.orders.length,
                        itemBuilder: (context, i) =>
                            _orderCard(context, p.orders[i]),
                      ),
                    ),
        ),
      ],
    );
  }

  Widget _chip(String label, String? value) {
    final selected = _filter == value;
    return Padding(
      padding: const EdgeInsets.only(left: 8),
      child: ChoiceChip(
        label: Text(label),
        selected: selected,
        onSelected: (_) {
          setState(() => _filter = value);
          context.read<PressProvider>().loadOrders(status: value);
        },
      ),
    );
  }

  Widget _orderCard(BuildContext context, dynamic o) {
    final status = o['status'] ?? 'pending';
    final cert = o['certificate'] ?? {};
    final inst = o['institute'] ?? {};
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  // الوصف يحسمه الخادم — والبناء من الشهادة وحدها كان
                  // يُخرج «— شهادة» بلا اسمٍ ولا رقم متى حُذفت من الدار.
                  // والسطر الثاني لخادمٍ لم يُحدَّث بعد
                  child: Text(
                    '${o['label'] ?? ''}'.trim().isNotEmpty
                        ? '${o['label']}'
                        : '${cert['studentName'] ?? ''} — '
                            '${cert['title'] ?? 'شهادة'}',
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                ),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: (_statusColor[status] ?? Colors.grey)
                        .withOpacity(0.15),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(_statusText[status] ?? status,
                      style: TextStyle(
                          fontSize: 12,
                          color: _statusColor[status] ?? Colors.grey)),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              'الدار: ${inst['name'] ?? ''}'
              '${'${cert['certificateNumber'] ?? ''}'.isEmpty ? '' : ' • رقم: ${cert['certificateNumber']}'}',
              style: TextStyle(fontSize: 12, color: Colors.grey[600]),
            ),
            // حُذفت من الدار بعد إرسال طلبها: تُعرَّف ولا تُترك للناقش
            // يظنّها طلباً قائماً
            if (o['certificateMissing'] == true)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(
                  children: [
                    const Icon(Icons.warning_amber_rounded,
                        size: 14, color: Colors.orange),
                    const SizedBox(width: 4),
                    Expanded(
                      child: Text(
                        'حُذفت هذه الشهادة من الدار — راجعها قبل النقش',
                        style: TextStyle(
                            fontSize: 11, color: Colors.orange[800]),
                      ),
                    ),
                  ],
                ),
              ),
            if (status == 'pending' || status == 'printing') ...[
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  if (status == 'pending')
                    TextButton(
                      onPressed: () => _update(context, o['id'], 'printing'),
                      child: const Text('بدء الطباعة'),
                    ),
                  TextButton(
                    onPressed: () => _update(context, o['id'], 'completed'),
                    child: const Text('اكتمل'),
                  ),
                  TextButton(
                    style: TextButton.styleFrom(foregroundColor: Colors.red),
                    onPressed: () => _update(context, o['id'], 'cancelled'),
                    child: const Text('إلغاء'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _update(BuildContext context, String id, String status) async {
    final ok =
        await context.read<PressProvider>().updateOrderStatus(id, status);
    if (context.mounted) {
      showAppSnackBar(context, ok ? 'تم التحديث' : 'تعذّر التحديث',
          isError: !ok);
    }
  }
}

class _StatCard extends StatelessWidget {
  final String label;
  final String value;
  final IconData icon;
  const _StatCard(
      {required this.label, required this.value, required this.icon});

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            children: [
              Icon(icon, color: AppTheme.primaryColor),
              const SizedBox(height: 8),
              Text(value,
                  style: const TextStyle(
                      fontSize: 22, fontWeight: FontWeight.bold)),
              // grey[600] على البطاقة الفاتحة دون أدنى التباين المطلوب
              Text(label,
                  style: TextStyle(fontSize: 12, color: Colors.grey[800])),
            ],
          ),
        ),
      ),
    );
  }
}
