import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../models/dhikr.dart';
import '../../providers/dhikr_provider.dart';
import 'dhikr_items_screen.dart';
import 'dhikr_reader_screen.dart';

/// موزِّعٌ على شاشتَي البابِ الواحد: قائمةً تُمرَّر أم صفحةً صفحة.
///
/// **والحكمُ من البابِ نفسِه** (`layout`) لا من رابطٍ يُمرَّر: من فتح
/// `/dhikr/nawawi40` من إشعارٍ أو من رابطٍ خارجيّ يجد ما يجده من فتحه
/// من الشبكة — ولو عُلّق الأمرُ على مُعامِلٍ في الرابط لَاختلف البابُ
/// باختلاف الطريق إليه.
class DhikrCategoryScreen extends StatefulWidget {
  final String categoryKey;
  final String categoryName;

  const DhikrCategoryScreen({
    super.key,
    required this.categoryKey,
    this.categoryName = '',
  });

  @override
  State<DhikrCategoryScreen> createState() => _DhikrCategoryScreenState();
}

class _DhikrCategoryScreenState extends State<DhikrCategoryScreen> {
  @override
  void initState() {
    super.initState();
    // الأصلُ مرفقٌ في التطبيق فيصل في إطارٍ أو إطارين — والشاشتان
    // تُحمّلان بأنفسهما أيضاً، فلا يُنتظَر هنا إلا لمعرفة الشكل
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DhikrProvider>().load();
    });
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<DhikrProvider>();
    final categories = provider.bundle.categories;
    final known = categories.any((c) => c.key == widget.categoryKey);

    if (!known && provider.isLoading) {
      return Scaffold(
        appBar: AppBar(title: Text(widget.categoryName)),
        body: const Center(child: CircularProgressIndicator()),
      );
    }

    final category = categories.firstWhere(
      (c) => c.key == widget.categoryKey,
      orElse: () => DhikrCategory(key: widget.categoryKey, title: ''),
    );

    return category.isPaged
        ? DhikrReaderScreen(
            categoryKey: widget.categoryKey,
            categoryName: widget.categoryName,
          )
        : DhikrItemsScreen(
            categoryKey: widget.categoryKey,
            categoryName: widget.categoryName,
          );
  }
}
