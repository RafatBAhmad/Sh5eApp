import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/dhikr.dart';
import '../../providers/dhikr_provider.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// قارئُ المتون: **صفحةٌ لكلِّ نصّ** — حديثٍ أو بيت.
///
/// والقائمةُ التي تُمرَّر لا تصلح للحفظ: الحافظُ يريد نصَّه وحده أمام
/// عينيه لا يزاحمه ما قبله وما بعده، ويريد أن يعود إلى ما حفظ بكبسةٍ
/// لا بتمريرٍ يبحث فيه عن موضعه.
///
/// **والاتجاه اتجاهُ المصحف**: السهمُ إلى اليمين يرجع إلى ما قبل،
/// وإلى اليسار يتقدّم إلى ما بعد. و`PageView` في واجهةٍ عربية يقلب
/// اتجاهه بنفسه (`Directionality` من التطبيق)، فالتمريرُ يوافق الأزرار
/// ولا يخالفها.
class DhikrReaderScreen extends StatefulWidget {
  final String categoryKey;
  final String categoryName;

  const DhikrReaderScreen({
    super.key,
    required this.categoryKey,
    this.categoryName = '',
  });

  @override
  State<DhikrReaderScreen> createState() => _DhikrReaderScreenState();
}

class _DhikrReaderScreenState extends State<DhikrReaderScreen> {
  final _controller = PageController();
  int _at = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DhikrProvider>().load();
    });
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _go(int to, int count) {
    if (to < 0 || to >= count) return;
    HapticFeedback.selectionClick();
    _controller.animateToPage(
      to,
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOut,
    );
  }

  /// القفزُ إلى نصٍّ بعينه — ومن حفظ ثلاثين حديثاً لا يُمرَّر إليها
  Future<void> _jump(List<Dhikr> items) async {
    final picked = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (c) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Padding(
              padding: EdgeInsets.all(14),
              child: Text('انتقل إلى',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            ),
            const Divider(height: 1),
            Flexible(
              child: ListView.builder(
                itemCount: items.length,
                itemBuilder: (_, i) => ListTile(
                  dense: true,
                  selected: i == _at,
                  leading: CircleAvatar(
                    radius: 14,
                    backgroundColor:
                        AppTheme.primaryColor.withValues(alpha: 0.12),
                    child: Text('${i + 1}',
                        style: const TextStyle(fontSize: 12)),
                  ),
                  title: Text(
                    items[i].title.isEmpty
                        ? items[i].text
                        : items[i].title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  subtitle: items[i].title.isEmpty
                      ? null
                      : Text(items[i].text,
                          maxLines: 1, overflow: TextOverflow.ellipsis),
                  onTap: () => Navigator.pop(c, i),
                ),
              ),
            ),
          ],
        ),
      ),
    );
    if (picked != null && mounted) {
      _controller.jumpToPage(picked);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        title: Text(widget.categoryName.isEmpty
            ? 'المتن'
            : widget.categoryName),
      ),
      body: Consumer<DhikrProvider>(
        builder: (context, provider, _) {
          final items = provider.bundle.itemsOf(widget.categoryKey);
          if (provider.isLoading && items.isEmpty) {
            return const Center(child: CircularProgressIndicator());
          }
          if (items.isEmpty) {
            return const EmptyState(
              icon: Icons.menu_book_outlined,
              message: 'لا نصوص في هذا الباب بعد.',
            );
          }
          final at = _at.clamp(0, items.length - 1);
          // النظمُ يُوسَّط والنثرُ تُسوَّى أطرافُه — والحكمُ من البابِ
          // نفسِه، فلا يُخمَّن من النصّ ولا يُمرَّر في الرابط
          final verse = provider.bundle.categoryOf(widget.categoryKey)?.isVerse
              ?? false;

          return Column(
            children: [
              Expanded(
                child: PageView.builder(
                  controller: _controller,
                  itemCount: items.length,
                  onPageChanged: (i) => setState(() => _at = i),
                  itemBuilder: (_, i) => _Page(dhikr: items[i], verse: verse),
                ),
              ),
              _Bar(
                at: at,
                count: items.length,
                onPrev: () => _go(at - 1, items.length),
                onNext: () => _go(at + 1, items.length),
                onJump: () => _jump(items),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// صفحةُ نصٍّ واحد — يُمرَّر داخلها إن طال، ولا يُقصّ
class _Page extends StatelessWidget {
  final Dhikr dhikr;

  /// **الشعرُ يُوسَّط ولا تُسوَّى أطرافُه.** فالتسويةُ تمطّ الشطرَ القصير
  /// حتى يبلغ الطويلَ فتتباعد كلماتُه، فينكسر ميزانُ البيت في العين وهو
  /// ما يُستعان به على الحفظ. وشطرا البيت إنّما يُقرآن متقابلَين.
  final bool verse;

  const _Page({required this.dhikr, this.verse = false});

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(18, 18, 18, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (dhikr.title.isNotEmpty) ...[
            Text(
              dhikr.title,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.bold,
                color: AppTheme.primaryColor,
              ),
            ),
            const SizedBox(height: 14),
          ],
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: Theme.of(context).cardColor,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(
                color: AppTheme.primaryColor.withValues(alpha: dark ? .22 : .12),
              ),
            ),
            child: Text(
              dhikr.text,
              textAlign: verse ? TextAlign.center : TextAlign.justify,
              // الحفظُ يُقرأ بخطٍّ فسيح: السطرُ المزدحم يُخطئ فيه البصر
              style: TextStyle(fontSize: verse ? 18 : 19, height: 2.1),
            ),
          ),
          if (dhikr.source.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              dhikr.source,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 12,
                color: Colors.grey[dark ? 400 : 600],
              ),
            ),
          ],
          if (dhikr.virtue.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              dhikr.virtue,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 12.5,
                color: Colors.grey[dark ? 400 : 700],
                height: 1.7,
              ),
            ),
          ],
          const SizedBox(height: 8),
        ],
      ),
    );
  }
}

/// شريطُ التنقّل: سابقٌ ولاحقٌ وموضعٌ يُكبَس فيُقفَز منه
class _Bar extends StatelessWidget {
  final int at;
  final int count;
  final VoidCallback onPrev;
  final VoidCallback onNext;
  final VoidCallback onJump;

  const _Bar({
    required this.at,
    required this.count,
    required this.onPrev,
    required this.onNext,
    required this.onJump,
  });

  @override
  Widget build(BuildContext context) {
    final first = at == 0;
    final last = at >= count - 1;
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(10, 4, 10, 8),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // شريطُ تقدّمٍ رفيع: يُرى منه كم قطع وكم بقي بلا حساب
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: count == 0 ? 0 : (at + 1) / count,
                minHeight: 4,
                backgroundColor:
                    AppTheme.primaryColor.withValues(alpha: 0.12),
              ),
            ),
            const SizedBox(height: 6),
            Row(
              children: [
                // إلى اليمين: السابق — كما يُقلَب المصحف
                IconButton.filledTonal(
                  tooltip: 'السابق',
                  onPressed: first ? null : onPrev,
                  icon: const Icon(Icons.chevron_right),
                ),
                Expanded(
                  child: TextButton(
                    onPressed: onJump,
                    child: Text(
                      '${at + 1} من $count',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                  ),
                ),
                IconButton.filledTonal(
                  tooltip: 'التالي',
                  onPressed: last ? null : onNext,
                  icon: const Icon(Icons.chevron_left),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
