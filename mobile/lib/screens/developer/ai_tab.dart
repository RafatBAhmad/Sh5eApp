import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../providers/developer_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// «شيخي AI» في لوحة المطوّر: ما تبيعه، وما يكلّفك.
///
/// **وهذا البابُ لصاحب التطبيق لا للطالب.** الطالبُ يرى رصيدَه، وصاحبُ
/// التطبيق يرى الفاتورة: كم دقيقةً أنفقها الناسُ هذا الشهر، وكم تُقدَّر
/// بالدولار، ومن أكثرُهم استهلاكاً. ومن باع بلا أن يرى هذا لم يعرف
/// أرابحٌ هو أم خاسرٌ إلّا حين تصله فاتورةُ جوجل.
///
/// والباقاتُ تُعدَّل من هنا لا من إصدارٍ في المتجر: الأسعارُ تتغيّر
/// بالسوق وبسعر الصرف، وما كُتب في التطبيق لا يتغيّر إلا بنسخةٍ جديدة
/// ينتظرها الناسُ أسابيع.
class AiTab extends StatefulWidget {
  const AiTab({super.key});

  @override
  State<AiTab> createState() => _AiTabState();
}

/// باقةٌ قيد التحرير — حقولُها نصّيةٌ حتى تُحفَظ
class _PackDraft {
  final TextEditingController minutes;
  final TextEditingController price;
  final TextEditingController label;
  final TextEditingController currency;
  bool enabled;

  _PackDraft({
    String minutes = '',
    String price = '',
    String label = '',
    String currency = 'USD',
    this.enabled = true,
  })  : minutes = TextEditingController(text: minutes),
        price = TextEditingController(text: price),
        label = TextEditingController(text: label),
        currency = TextEditingController(text: currency);

  void dispose() {
    minutes.dispose();
    price.dispose();
    label.dispose();
    currency.dispose();
  }

  Map<String, dynamic> toJson() => {
        'minutes': int.tryParse(minutes.text.trim()) ?? 0,
        'price': num.tryParse(price.text.trim()) ?? 0,
        'currency':
            currency.text.trim().isEmpty ? 'USD' : currency.text.trim(),
        'label': label.text.trim(),
        'enabled': enabled,
      };
}

class _AiTabState extends State<AiTab> {
  final List<_PackDraft> _packs = [];
  final _costC = {
    'recite': TextEditingController(),
    'talk': TextEditingController(),
    'tajweed': TextEditingController(),
  };
  final _noteC = TextEditingController();

  bool _loading = true;
  bool _saving = false;
  String? _usageError;

  static const _costLabels = {
    'recite': 'التسميع والتصحيح',
    'talk': 'المحادثة الصوتية',
    'tajweed': 'تحليل المدود',
  };

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    for (final p in _packs) {
      p.dispose();
    }
    for (final c in _costC.values) {
      c.dispose();
    }
    _noteC.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final provider = context.read<DeveloperProvider>();
    await provider.fetchSettings();
    final err = await provider.fetchAiUsage();
    if (!mounted) return;

    final s = provider.settings;
    if (s != null) {
      for (final p in _packs) {
        p.dispose();
      }
      _packs
        ..clear()
        ..addAll(((s['aiPacks'] ?? const []) as List).map((raw) {
          final m = Map<String, dynamic>.from(raw as Map);
          return _PackDraft(
            minutes: '${m['minutes'] ?? ''}',
            price: '${m['price'] ?? ''}',
            label: '${m['label'] ?? ''}',
            currency: '${m['currency'] ?? 'USD'}',
            enabled: m['enabled'] != false,
          );
        }));
      final cost = (s['aiCostPerMinute'] ?? const {}) as Map;
      for (final key in _costC.keys) {
        _costC[key]!.text = '${cost[key] ?? ''}';
      }
      _noteC.text = '${((s['aiPricing'] ?? const {}) as Map)['note'] ?? ''}';
    }
    setState(() {
      _loading = false;
      _usageError = err;
    });
  }

  Future<void> _save() async {
    // باقةٌ بلا دقائقَ ليست باقة: تُردّ قبل أن يُرسَل شيء
    for (final p in _packs) {
      final minutes = int.tryParse(p.minutes.text.trim()) ?? 0;
      if (minutes < 1) {
        showAppSnackBar(context, 'اكتبْ دقائقَ كلِّ باقة', isError: true);
        return;
      }
    }

    setState(() => _saving = true);
    final provider = context.read<DeveloperProvider>();
    final err = await provider.updateSettings({
      'aiPacks': _packs.map((p) => p.toJson()).toList(),
      'aiCostPerMinute': {
        for (final key in _costC.keys)
          if (_costC[key]!.text.trim().isNotEmpty)
            key: num.tryParse(_costC[key]!.text.trim()) ?? 0,
      },
      'aiPricing': {'note': _noteC.text.trim()},
    });
    if (!mounted) return;
    setState(() => _saving = false);
    showAppSnackBar(context, err ?? 'حُفظت الباقات', isError: err != null);
    if (err == null) await _load();
  }

  /// ربحُ الباقة: ثمنُها ناقصَ ما تكلّفه دقائقُها لو استُهلكت كلُّها.
  ///
  /// **وبأغلى الأبواب لا بأرخصها**: من حسب بسعر التحليل ثم استهلك
  /// المشتري دقائقَه كلَّها تسميعاً رأى ربحاً ليس له.
  ({double cost, double profit})? _margin(_PackDraft pack) {
    final minutes = int.tryParse(pack.minutes.text.trim());
    final price = num.tryParse(pack.price.text.trim());
    if (minutes == null || price == null || minutes < 1) return null;
    final rates = _costC.values
        .map((c) => num.tryParse(c.text.trim())?.toDouble() ?? 0)
        .toList();
    final worst = rates.isEmpty ? 0.0 : rates.reduce((a, b) => a > b ? a : b);
    final cost = minutes * worst;
    return (cost: cost, profit: price.toDouble() - cost);
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    final usage = context.watch<DeveloperProvider>().aiUsage;

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        children: [
          _UsageSection(usage: usage, error: _usageError),
          const SizedBox(height: 22),

          const _TajweedServiceCard(),
          const SizedBox(height: 22),

          const Text('باقاتُ الدقائق',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 4),
          Text(
            'الدقائقُ تُمنَح للعضو من تبويب «الحسابات» بعد الدفع. وما '
            'تكتبه هنا هو ما يراه الناسُ في بوّابة شيخي AI — والمُطفأةُ '
            'لا تُعرَض أصلاً.',
            style: TextStyle(fontSize: 12, color: Colors.grey[600]),
          ),
          const SizedBox(height: 12),

          ..._packs.asMap().entries.map((e) => _PackCard(
                pack: e.value,
                margin: _margin(e.value),
                onChanged: () => setState(() {}),
                onRemove: () => setState(() {
                  _packs.removeAt(e.key).dispose();
                }),
              )),

          Align(
            alignment: AlignmentDirectional.centerStart,
            child: TextButton.icon(
              onPressed: _packs.length >= 12
                  ? null
                  : () => setState(() => _packs.add(_PackDraft())),
              icon: const Icon(Icons.add, size: 18),
              label: const Text('أضِفْ باقة'),
            ),
          ),

          const SizedBox(height: 10),
          TextField(
            controller: _noteC,
            maxLength: 160,
            decoration: const InputDecoration(
              labelText: 'سطرٌ يُعرَض تحت الباقات',
              hintText: 'مثل: الدقائقُ لا تنتهي صلاحيتُها',
              isDense: true,
            ),
          ),

          const SizedBox(height: 18),
          const Text('ما تكلّفك الدقيقةُ عند المزوّد (بالدولار)',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 4),
          Text(
            'تقديرٌ تُترجَم به الثواني إلى مالٍ في الأعلى. وغيِّرْه كلّما '
            'بدّلتَ النموذجَ أو غيّرت جوجلُ أسعارَها — لا يُحسَب من تلقائه.',
            style: TextStyle(fontSize: 12, color: Colors.grey[600]),
          ),
          const SizedBox(height: 10),
          ..._costC.keys.map((key) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: TextField(
                  controller: _costC[key],
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))
                  ],
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(
                    labelText: '${_costLabels[key]} — دولار للدقيقة',
                    isDense: true,
                  ),
                ),
              )),

          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: _saving ? null : _save,
              icon: _saving
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.save_outlined),
              label: Text(_saving ? 'يُحفَظ…' : 'احفظْ'),
            ),
          ),
          const SizedBox(height: 24),
        ],
      ),
    );
  }
}

/// بطاقةُ باقةٍ واحدة، ومعها ربحُها في أسوأ الأحوال
class _PackCard extends StatelessWidget {
  final _PackDraft pack;
  final ({double cost, double profit})? margin;
  final VoidCallback onChanged;
  final VoidCallback onRemove;

  const _PackCard({
    required this.pack,
    required this.margin,
    required this.onChanged,
    required this.onRemove,
  });

  @override
  Widget build(BuildContext context) {
    final m = margin;
    final losing = m != null && m.profit < 0;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: pack.label,
                    decoration: const InputDecoration(
                        labelText: 'اسمُ الباقة', isDense: true),
                  ),
                ),
                Switch(
                  value: pack.enabled,
                  onChanged: (v) {
                    pack.enabled = v;
                    onChanged();
                  },
                ),
                IconButton(
                  onPressed: onRemove,
                  icon: const Icon(Icons.delete_outline),
                  tooltip: 'احذِفِ الباقة',
                ),
              ],
            ),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: pack.minutes,
                    keyboardType: TextInputType.number,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    onChanged: (_) => onChanged(),
                    decoration: const InputDecoration(
                        labelText: 'الدقائق', isDense: true),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: pack.price,
                    keyboardType:
                        const TextInputType.numberWithOptions(decimal: true),
                    inputFormatters: [
                      FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))
                    ],
                    onChanged: (_) => onChanged(),
                    decoration: const InputDecoration(
                        labelText: 'الثمن', isDense: true),
                  ),
                ),
                const SizedBox(width: 10),
                SizedBox(
                  width: 78,
                  child: TextField(
                    controller: pack.currency,
                    textAlign: TextAlign.center,
                    decoration: const InputDecoration(
                        labelText: 'العملة', isDense: true),
                  ),
                ),
              ],
            ),
            if (m != null) ...[
              const SizedBox(height: 8),
              Text(
                losing
                    ? 'لو استُهلكت كلُّها بأغلى الأبواب لَكلّفتك '
                        '\$${m.cost.toStringAsFixed(2)} — أي خسارةَ '
                        '\$${(-m.profit).toStringAsFixed(2)}'
                    : 'أسوأُ حالٍ: تكلفةٌ \$${m.cost.toStringAsFixed(2)}، '
                        'وربحٌ \$${m.profit.toStringAsFixed(2)}',
                style: TextStyle(
                  fontSize: 12,
                  color: losing ? AppTheme.errorColor : Colors.grey[700],
                  fontWeight: losing ? FontWeight.bold : FontWeight.normal,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// ما استُهلك: الشهرُ الجاري أوّلاً، ثم ما قبله، ثم أكثرُ الأعضاء
class _UsageSection extends StatelessWidget {
  final Map<String, dynamic>? usage;
  final String? error;

  const _UsageSection({required this.usage, required this.error});

  static String _money(dynamic v) {
    final n = (v as num?)?.toDouble() ?? 0;
    // والكسرُ الصغير يُقال كما هو: من رأى «$0.00» ظنّ أن لا استهلاك
    if (n > 0 && n < 0.01) return '\$${n.toStringAsFixed(4)}';
    return '\$${n.toStringAsFixed(2)}';
  }

  @override
  Widget build(BuildContext context) {
    if (error != null) {
      return Card(
        color: AppTheme.errorColor.withValues(alpha: 0.08),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Text(error!, style: const TextStyle(fontSize: 13)),
        ),
      );
    }

    final months = (usage?['months'] ?? const []) as List;
    final top = (usage?['top'] ?? const []) as List;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('ما استهلكه شيخي AI',
            style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 4),
        Text(
          'بالدقائق، والمالُ تقديرٌ بأسعار المزوّد المكتوبة أدناه — لا '
          'فاتورةٌ. والشهرُ بتوقيت غرينتش كما تُصدر جوجلُ فواتيرَها.',
          style: TextStyle(fontSize: 12, color: Colors.grey[600]),
        ),
        const SizedBox(height: 10),

        if (months.isEmpty)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Text(
                'لا استهلاكَ بعد — لم تُفتَح جلسةٌ ولم يُطلَب تحليل.',
                style: TextStyle(fontSize: 13, color: Colors.grey[700]),
              ),
            ),
          ),

        ...months.map((raw) {
          final m = Map<String, dynamic>.from(raw as Map);
          final minutes = Map<String, dynamic>.from(m['minutes'] as Map);
          final cost = Map<String, dynamic>.from(m['cost'] as Map);
          final current = m['current'] == true;
          return Card(
            color: current
                ? AppTheme.primaryColor.withValues(alpha: 0.06)
                : null,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          current ? '${m['month']} (الجاري)' : '${m['month']}',
                          style: const TextStyle(
                              fontWeight: FontWeight.bold, fontSize: 15),
                        ),
                      ),
                      Text(
                        _money(cost['total']),
                        style: const TextStyle(
                            fontWeight: FontWeight.bold, fontSize: 16),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'تسميع ${minutes['recite'] ?? 0} د · '
                    'محادثة ${minutes['talk'] ?? 0} د · '
                    'تحليل ${minutes['tajweed'] ?? 0} د '
                    '(${m['tajweedCalls'] ?? 0} مرّة)',
                    style: TextStyle(fontSize: 12, color: Colors.grey[700]),
                  ),
                  Text(
                    '${m['users'] ?? 0} عضواً استعملوه',
                    style: TextStyle(fontSize: 12, color: Colors.grey[600]),
                  ),
                ],
              ),
            ),
          );
        }),

        if (top.isNotEmpty) ...[
          const SizedBox(height: 14),
          const Text('أكثرُ الأعضاء استهلاكاً هذا الشهر',
              style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
          const SizedBox(height: 6),
          ...top.map((raw) {
            final t = Map<String, dynamic>.from(raw as Map);
            return ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text('${t['name']}', style: const TextStyle(fontSize: 14)),
              subtitle: Text('${t['minutes'] ?? 0} دقيقة',
                  style: const TextStyle(fontSize: 12)),
              trailing: Text(_money(t['cost']),
                  style: const TextStyle(fontWeight: FontWeight.bold)),
            );
          }),
        ],
      ],
    );
  }
}

/// فحصُ الوصل بخدمة تصحيح التجويد.
///
/// **بُني بعد عطلٍ ضاع فيه وقتٌ طويل**: كانت المتغيّراتُ كلُّها
/// مضبوطةً والميزةُ تقول «تعذّر الوصول»، ولا سبيلَ إلى السبب إلّا
/// بتسميعٍ ثم قراءةِ سجلّ الخادم. فصار يُعرَف السببُ من هنا بضغطة:
/// أمضبوطٌ العنوان، وأتردّ الخدمة، وإن لم تردّ فلِمَ.
class _TajweedServiceCard extends StatefulWidget {
  const _TajweedServiceCard();

  @override
  State<_TajweedServiceCard> createState() => _TajweedServiceCardState();
}

class _TajweedServiceCardState extends State<_TajweedServiceCard> {
  bool _busy = false;

  Future<void> _check() async {
    setState(() => _busy = true);
    final error = await context.read<DeveloperProvider>().checkTajweedService();
    if (!mounted) return;
    setState(() => _busy = false);
    if (error != null) showAppSnackBar(context, error, isError: true);
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<DeveloperProvider>().tajweedService;
    final ok = state?['ok'] == true;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('خدمةُ تصحيح التجويد',
                style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            const SizedBox(height: 4),
            Text(
              'النموذجُ يعمل خدمةً على حدة. وما لم يُضبَط MUAALEM_URL '
              'رجع التحليلُ إلى قياس المدود بالزمن.',
              style: TextStyle(fontSize: 12, color: Colors.grey[700]),
            ),
            const SizedBox(height: 10),
            if (state != null) ...[
              Row(
                children: [
                  Icon(
                    ok ? Icons.check_circle : Icons.error_outline,
                    size: 18,
                    color: ok ? Colors.green[700] : Colors.red[700],
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '${state['message'] ?? ''}',
                      style: const TextStyle(fontSize: 13),
                    ),
                  ),
                ],
              ),
              if (state['code'] != null || state['ms'] != null) ...[
                const SizedBox(height: 4),
                Text(
                  [
                    if (state['code'] != null) '${state['code']}',
                    if (state['ms'] != null) '${state['ms']} ملّي ثانية',
                  ].join(' · '),
                  style: TextStyle(fontSize: 11, color: Colors.grey[600]),
                ),
              ],
              const SizedBox(height: 8),
            ],
            OutlinedButton.icon(
              onPressed: _busy ? null : _check,
              icon: _busy
                  ? const SizedBox(
                      width: 15,
                      height: 15,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.network_check, size: 18),
              label: Text(_busy ? 'يُفحَص…' : 'افحصِ الاتصال'),
            ),
          ],
        ),
      ),
    );
  }
}
