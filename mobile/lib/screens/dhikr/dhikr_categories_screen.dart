import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../models/dhikr.dart';
import '../../providers/dhikr_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// أبوابُ الأذكار — أوّلُ شاشةٍ في الباب المفتوح للناس كافّة.
///
/// تُفتح لمن لم يسجّل دخولاً ولمن لا دارَ له: لا حارسَ عليها في الموجّه،
/// ولا طلبَ شبكةٍ يمنع عرضها — النصوص مرفقةٌ في التطبيق.
class DhikrCategoriesScreen extends StatefulWidget {
  const DhikrCategoriesScreen({super.key});

  @override
  State<DhikrCategoriesScreen> createState() => _DhikrCategoriesScreenState();
}

class _DhikrCategoriesScreenState extends State<DhikrCategoriesScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DhikrProvider>().load();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(title: const Text('الأذكار والأدعية')),
      body: Consumer<DhikrProvider>(
        builder: (context, provider, _) {
          if (provider.isLoading && provider.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          final categories = provider.categories;
          if (categories.isEmpty) {
            return const EmptyState(
              icon: Icons.auto_awesome_outlined,
              message: 'لا أذكار بعد.\nتأكّد من الاتصال ثم أعد المحاولة.',
            );
          }

          return RefreshIndicator(
            onRefresh: provider.refresh,
            child: GridView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(14),
              gridDelegate:
                  const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                crossAxisSpacing: 12,
                mainAxisSpacing: 12,
                childAspectRatio: 0.95,
              ),
              itemCount: categories.length,
              itemBuilder: (_, i) => _CategoryCard(
                category: categories[i],
                total: provider.bundle.countOf(categories[i].key),
                done: provider.doneIn(categories[i].key),
              ),
            ),
          );
        },
      ),
    );
  }
}

/// أيقونةُ الباب.
///
/// جدولٌ ثابت لا `IconData(codePoint)`: فلاتر يقصّ الأيقوناتِ غيرَ
/// المذكورة في الشيفرة عند البناء، فأيقونةٌ تُبنى من رقمٍ جاء من الخادم
/// تظهر مربّعاً فارغاً في نسخة الإصدار وحدها — عطبٌ لا يُرى في التطوير.
IconData dhikrIcon(String name) {
  switch (name) {
    case 'wb_twilight':
      return Icons.wb_twilight;
    case 'nights_stay':
      return Icons.nights_stay;
    case 'mosque':
      return Icons.mosque;
    case 'bedtime':
      return Icons.bedtime;
    case 'help_outline':
      return Icons.help_outline;
    case 'radio_button_checked':
      return Icons.radio_button_checked;
    case 'menu_book':
      return Icons.menu_book;
    case 'auto_stories':
      return Icons.auto_stories;
    case 'favorite':
      return Icons.favorite;
    default:
      return Icons.auto_awesome;
  }
}

class _CategoryCard extends StatelessWidget {
  final DhikrCategory category;
  final int total;
  final int done;

  const _CategoryCard({
    required this.category,
    required this.total,
    required this.done,
  });

  @override
  Widget build(BuildContext context) {
    final complete = !category.isPaged && total > 0 && done >= total;
    final color = complete ? AppTheme.successColor : AppTheme.primaryColor;

    return InkWell(
      borderRadius: BorderRadius.circular(16),
      onTap: () => context.push('/dhikr/${category.key}'
          '?name=${Uri.encodeComponent(category.title)}'),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: color.withValues(alpha: 0.25)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(dhikrIcon(category.icon), color: color, size: 26),
                const Spacer(),
                if (complete)
                  const Icon(Icons.check_circle,
                      color: AppTheme.successColor, size: 20),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              category.title,
              style: const TextStyle(
                  fontWeight: FontWeight.bold, fontSize: 15),
            ),
            if (category.subtitle.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                category.subtitle,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 11, color: Colors.grey[700]),
              ),
            ],
            const Spacer(),
            // ولا مسبحةَ لمتن الحفظ: «٠ من ٤٢» تُقرأ تقصيراً، والمتنُ
            // لا يُعَدّ بل يُحفَظ. فيُقال عددُه وحده
            if (category.isPaged)
              Text('$total نصّاً',
                  style: TextStyle(fontSize: 11, color: Colors.grey[700]))
            else if (total > 0) ...[
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: LinearProgressIndicator(
                  value: total == 0 ? 0 : done / total,
                  minHeight: 5,
                  backgroundColor: Colors.grey.withValues(alpha: 0.2),
                  valueColor: AlwaysStoppedAnimation(color),
                ),
              ),
              const SizedBox(height: 5),
              Text('$done من $total',
                  style: TextStyle(fontSize: 11, color: Colors.grey[700])),
            ],
          ],
        ),
      ),
    );
  }
}
