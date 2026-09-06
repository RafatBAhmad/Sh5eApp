import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/dhikr.dart';
import '../../providers/dhikr_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// أذكارُ بابٍ واحد، ولكلِّ ذكرٍ مسبحتُه.
///
/// والبطاقةُ كلُّها زرُّ العدّ — لا زرٌّ صغير في زاويتها: القارئ يُسبّح
/// وعينُه على النصّ لا على موضع إصبعه، فمساحةُ الكبس تكون النصَّ نفسه.
class DhikrItemsScreen extends StatefulWidget {
  final String categoryKey;
  final String categoryName;

  const DhikrItemsScreen({
    super.key,
    required this.categoryKey,
    this.categoryName = '',
  });

  @override
  State<DhikrItemsScreen> createState() => _DhikrItemsScreenState();
}

class _DhikrItemsScreenState extends State<DhikrItemsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DhikrProvider>().load();
    });
  }

  Future<void> _resetAll() async {
    final ok = await showConfirmDialog(
      context,
      title: 'إعادة العدّ',
      message: 'هل تريد إعادة عدّاد هذا الباب إلى الصفر؟',
      confirmText: 'إعادة',
    );
    if (!ok || !mounted) return;
    context.read<DhikrProvider>().resetCategory(widget.categoryKey);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Text(widget.categoryName.isEmpty
            ? 'الأذكار'
            : widget.categoryName),
        actions: [
          IconButton(
            tooltip: 'إعادة العدّ',
            icon: const Icon(Icons.restart_alt),
            onPressed: _resetAll,
          ),
        ],
      ),
      body: Consumer<DhikrProvider>(
        builder: (context, provider, _) {
          final items = provider.bundle.itemsOf(widget.categoryKey);
          if (provider.isLoading && items.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          if (items.isEmpty) {
            return const EmptyState(
              icon: Icons.auto_awesome_outlined,
              message: 'لا أذكار في هذا الباب بعد.',
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.fromLTRB(12, 12, 12, 28),
            itemCount: items.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (_, i) => _DhikrCard(
              dhikr: items[i],
              count: provider.countOf(items[i].key),
              onTap: () => provider.tap(items[i]),
              onReset: () => provider.resetOne(items[i].key),
            ),
          );
        },
      ),
    );
  }
}

class _DhikrCard extends StatelessWidget {
  final Dhikr dhikr;
  final int count;
  final VoidCallback onTap;
  final VoidCallback onReset;

  const _DhikrCard({
    required this.dhikr,
    required this.count,
    required this.onTap,
    required this.onReset,
  });

  @override
  Widget build(BuildContext context) {
    final done = count >= dhikr.repeat;
    final color = done ? AppTheme.successColor : AppTheme.primaryColor;
    final dark = Theme.of(context).brightness == Brightness.dark;

    return Material(
      color: done
          ? AppTheme.successColor.withValues(alpha: dark ? 0.16 : 0.08)
          : Theme.of(context).cardColor,
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: done
            ? null
            : () {
                // نبضةٌ خفيفة مع كل عدّة: المسبحة تُحسّ ولا تُقرأ
                HapticFeedback.selectionClick();
                onTap();
              },
        child: Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: color.withValues(alpha: done ? 0.5 : 0.2)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (dhikr.title.isNotEmpty) ...[
                Text(dhikr.title,
                    style: TextStyle(
                        fontWeight: FontWeight.bold,
                        fontSize: 13,
                        color: color)),
                const SizedBox(height: 6),
              ],
              Text(
                dhikr.text,
                textAlign: TextAlign.justify,
                style: const TextStyle(fontSize: 17, height: 1.9),
              ),
              if (dhikr.virtue.isNotEmpty) ...[
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: AppTheme.secondaryColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(dhikr.virtue,
                      style: const TextStyle(fontSize: 12, height: 1.6)),
                ),
              ],
              const SizedBox(height: 12),
              Row(
                children: [
                  if (dhikr.source.isNotEmpty)
                    Expanded(
                      child: Text(
                        dhikr.source,
                        style: TextStyle(
                            fontSize: 11, color: Colors.grey[600]),
                      ),
                    )
                  else
                    const Spacer(),
                  if (count > 0)
                    IconButton(
                      visualDensity: VisualDensity.compact,
                      tooltip: 'إعادة العدّ',
                      icon: const Icon(Icons.refresh, size: 18),
                      onPressed: onReset,
                    ),
                  const SizedBox(width: 4),
                  _Counter(count: count, total: dhikr.repeat, color: color),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// عدّادُ الذكر: «٣ / ١٠٠»، وعلامةُ إتمامٍ حين يكتمل
class _Counter extends StatelessWidget {
  final int count;
  final int total;
  final Color color;

  const _Counter({
    required this.count,
    required this.total,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    if (total <= 1) {
      return Icon(
        count > 0 ? Icons.check_circle : Icons.radio_button_unchecked,
        color: count > 0 ? AppTheme.successColor : Colors.grey,
        size: 24,
      );
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        '$count / $total',
        style: TextStyle(
            fontWeight: FontWeight.bold, fontSize: 13, color: color),
      ),
    );
  }
}
