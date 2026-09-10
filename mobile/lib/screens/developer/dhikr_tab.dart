import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';

import '../../models/dhikr.dart';
import '../../providers/dhikr_admin_provider.dart';
import '../../utils/theme.dart';
import '../dhikr/dhikr_categories_screen.dart' show dhikrIcon, dhikrIconNames;
import '../../widgets/common.dart';

/// **تحريرُ الأذكار من اللوحة**: بابٌ يُضاف ويُعدَّل ويُرتَّب، وذكرٌ مثلُه.
///
/// وكانت تُزرَع بيدٍ في بذرةٍ على الخادم، فتصحيحُ حرفٍ في نصّ يقرؤه
/// الناسُ كلَّ صباحٍ ومساء يحتاج نشرَ إصدار.
///
/// ## والحذفُ هنا إخفاء
///
/// يُقال ذلك في الشاشة صراحةً ولا يُكتَم: التطبيق يعمل بلا شبكة، ونصوصُه
/// مرفقةٌ فيه، ويسأل الخادمَ عمّا **تغيّر** بعد آخر مزامنة. فالمحوُ لا
/// يمرّ في المزامنة أصلاً فيبقى في أجهزة الناس؛ والإخفاءُ يمرّ. ولذلك
/// يبقى المخفيُّ ظاهراً في هذه اللوحة وحدَها — باهتاً موسوماً — ليُردّ
/// إن أُخفي خطأً.
class DhikrTab extends StatefulWidget {
  const DhikrTab({super.key});

  @override
  State<DhikrTab> createState() => _DhikrTabState();
}

class _DhikrTabState extends State<DhikrTab> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<DhikrAdminProvider>().fetchAll();
    });
  }

  @override
  Widget build(BuildContext context) {
    return Consumer<DhikrAdminProvider>(
      builder: (context, provider, _) {
        if (provider.isLoading && provider.categories.isEmpty) {
          return const Center(child: CircularProgressIndicator());
        }
        if (provider.categories.isEmpty && provider.error != null) {
          return ErrorRetry(
            message: provider.error!,
            onRetry: provider.fetchAll,
          );
        }

        return Scaffold(
          body: RefreshIndicator(
            onRefresh: provider.fetchAll,
            child: _CategoryList(provider: provider),
          ),
          floatingActionButton: FloatingActionButton.extended(
            onPressed: () => _editCategory(context, provider, null),
            icon: const Icon(Icons.add),
            label: const Text('باب جديد'),
          ),
        );
      },
    );
  }
}

// ============================ الأبواب ============================

class _CategoryList extends StatelessWidget {
  const _CategoryList({required this.provider});

  final DhikrAdminProvider provider;

  @override
  Widget build(BuildContext context) {
    final categories = provider.categories;
    if (categories.isEmpty) {
      return ListView(
        // ولا بدّ من قائمةٍ تُمرَّر ليعمل السحبُ للتحديث على الفراغ
        physics: const AlwaysScrollableScrollPhysics(),
        children: const [
          SizedBox(height: 120),
          Center(child: Text('لا أبواب بعد — أضِف بابك الأول')),
        ],
      );
    }

    // والترتيبُ بالسحب: تُرسَل المفاتيحُ كلُّها بترتيبها الجديد فيكتب
    // الخادمُ أرقامَها عشرةً عشرة. وأرقامُ القديم قد تتساوى (كلُّها ١٠٠
    // في الأصل) فلا يُصلح فيها تبديلُ رقمين
    return ReorderableListView.builder(
      padding: const EdgeInsets.fromLTRB(8, 8, 8, 96),
      itemCount: categories.length,
      onReorder: (oldIndex, newIndex) async {
        final keys = categories.map((c) => c.key).toList();
        if (newIndex > oldIndex) newIndex -= 1;
        keys.insert(newIndex, keys.removeAt(oldIndex));
        final error = await provider.reorderCategories(keys);
        if (context.mounted && error != null) _toast(context, error);
      },
      itemBuilder: (context, index) {
        final c = categories[index];
        return _CategoryCard(
          key: ValueKey(c.key),
          category: c,
          index: index,
          provider: provider,
        );
      },
    );
  }
}

class _CategoryCard extends StatelessWidget {
  const _CategoryCard({
    super.key,
    required this.category,
    required this.index,
    required this.provider,
  });

  final DhikrCategory category;
  final int index;
  final DhikrAdminProvider provider;

  @override
  Widget build(BuildContext context) {
    final hidden = !category.isActive;
    final total = provider.countOf(category.key);
    final active = provider.activeCountOf(category.key);

    return Card(
      margin: const EdgeInsets.symmetric(vertical: 4),
      // والمخفيُّ يُعرَف بلونه قبل أن يُقرأ وسمُه
      color: hidden ? Theme.of(context).disabledColor.withValues(alpha: 0.08) : null,
      child: ListTile(
        onTap: () => Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => _ItemsScreen(categoryKey: category.key),
          ),
        ),
        leading: ReorderableDragStartListener(
          index: index,
          child: const Padding(
            padding: EdgeInsets.symmetric(horizontal: 4),
            child: Icon(Icons.drag_indicator, color: Colors.grey),
          ),
        ),
        title: Row(
          children: [
            Flexible(
              child: Text(
                category.title,
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  decoration: hidden ? TextDecoration.lineThrough : null,
                ),
              ),
            ),
            if (hidden) const SizedBox(width: 6),
            if (hidden) const _Tag('مخفيّ'),
          ],
        ),
        subtitle: Text(
          // ويُقال المعروضُ من الجملة: المطوّرُ يرى ما لا يراه الناس
          '${category.key} • $active من $total ذكراً'
          '${category.isPaged ? ' • صفحة لكلّ نصّ' : ''}'
          '${category.isVerse ? ' • نظم' : ''}',
          style: const TextStyle(fontSize: 12),
        ),
        trailing: _CategoryMenu(category: category, provider: provider),
      ),
    );
  }
}

class _CategoryMenu extends StatelessWidget {
  const _CategoryMenu({required this.category, required this.provider});

  final DhikrCategory category;
  final DhikrAdminProvider provider;

  @override
  Widget build(BuildContext context) {
    return PopupMenuButton<String>(
      onSelected: (choice) async {
        if (choice == 'edit') {
          _editCategory(context, provider, category);
          return;
        }
        if (choice == 'restore') {
          final error = await provider.restoreCategory(category.key);
          if (context.mounted) _toast(context, error ?? 'أُعيد الباب');
          return;
        }
        final ok = await _confirmHide(
          context,
          'إخفاء «${category.title}»؟',
          'يُخفى البابُ وأذكارُه من التطبيق. ولا يُمحى — يبقى هنا '
              'فيُمكن ردُّه متى شئت.',
        );
        if (!ok || !context.mounted) return;
        final error = await provider.hideCategory(category.key);
        if (context.mounted) _toast(context, error ?? 'أُخفي الباب');
      },
      itemBuilder: (_) => [
        const PopupMenuItem(value: 'edit', child: Text('تعديل')),
        if (category.isActive)
          const PopupMenuItem(value: 'hide', child: Text('إخفاء'))
        else
          const PopupMenuItem(value: 'restore', child: Text('إعادة إظهار')),
      ],
    );
  }
}

/// نموذجُ الباب — يُنشئ إن كان `category` فارغاً، ويُعدّل إن لم يكن
Future<void> _editCategory(
  BuildContext context,
  DhikrAdminProvider provider,
  DhikrCategory? category,
) async {
  final title = TextEditingController(text: category?.title ?? '');
  final subtitle = TextEditingController(text: category?.subtitle ?? '');
  var icon = category?.icon ?? 'auto_awesome';
  var layout = category?.layout ?? 'list';
  var kind = category?.kind ?? 'prose';

  await showAppSheet<void>(
    context,
    builder: (sheetContext) => StatefulBuilder(
      builder: (context, setSheetState) => Padding(
        padding: EdgeInsets.only(
          left: 16,
          right: 16,
          top: 16,
          bottom: MediaQuery.of(context).viewInsets.bottom + 16,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              category == null ? 'باب جديد' : 'تعديل الباب',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: title,
              decoration: const InputDecoration(
                labelText: 'العنوان', hintText: 'أذكار الصباح'),
              textInputAction: TextInputAction.next,
            ),
            const SizedBox(height: 8),
            TextField(
              controller: subtitle,
              decoration: const InputDecoration(
                labelText: 'وصفٌ قصير (اختياري)',
                hintText: 'تُقال بعد صلاة الفجر'),
            ),
            const SizedBox(height: 16),
            // **وتُختار الأيقونةُ ولا تُكتَب**: التطبيق لا يعرف إلا
            // أسماءً معدودةً في جدوله (`dhikrIcon`)، وما سواها يعود إلى
            // الأصل صامتاً — فمن كتب اسماً صحيحاً عند غوغل ولم يكن في
            // الجدول رأى أيقونةً غيرَ التي أراد ولم يُقَل له لِمَ
            const _Label('الأيقونة'),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final name in dhikrIconNames)
                  InkWell(
                    onTap: () => setSheetState(() => icon = name),
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: icon == name
                              ? AppTheme.primaryColor
                              : Colors.grey.withValues(alpha: 0.4),
                          width: icon == name ? 2 : 1,
                        ),
                      ),
                      child: Icon(dhikrIcon(name), size: 22),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 16),
            const _Label('كيف يُقرأ الباب؟'),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'list', label: Text('قائمة تُمرَّر')),
                ButtonSegment(value: 'page', label: Text('صفحة لكلّ نصّ')),
              ],
              selected: {layout},
              onSelectionChanged: (s) => setSheetState(() => layout = s.first),
            ),
            const SizedBox(height: 6),
            const Text(
              'والصفحةُ للحفظ: من يحفظ متناً يريد النصَّ وحدَه أمام عينيه.',
              style: TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 16),
            const _Label('صنعةُ النصّ'),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'prose', label: Text('نثر')),
                ButtonSegment(value: 'verse', label: Text('نظم')),
              ],
              selected: {kind},
              onSelectionChanged: (s) => setSheetState(() => kind = s.first),
            ),
            const SizedBox(height: 6),
            const Text(
              'والنظمُ يُوسَّط ولا تُسوَّى أطرافُه: التسويةُ تمطّ الشطرَ '
              'القصير فينكسر الميزانُ في العين.',
              style: TextStyle(fontSize: 12),
            ),
            const SizedBox(height: 20),
            FilledButton(
              onPressed: () async {
                final name = title.text.trim();
                if (name.isEmpty) {
                  _toast(sheetContext, 'عنوان الباب مطلوب');
                  return;
                }
                final navigator = Navigator.of(sheetContext);
                final error = await provider.saveCategory(
                  key: category?.key,
                  title: name,
                  subtitle: subtitle.text.trim(),
                  icon: icon,
                  layout: layout,
                  kind: kind,
                );
                // **ولا تُغلَق الورقةُ على خطأ.**
                //
                // النموذجُ يحمل ما كتبه المحرِّر، فإغلاقُه يُتلفه. والخادمُ
                // يردّ ليُصلح — «اختصره» — فإن أُغلقت الورقةُ لم يبقَ في
                // يده ما يختصره، وهو نقضُ الوعد الذي رُدَّ من أجله.
                if (error != null) {
                  if (context.mounted) _toast(context, error);
                  return;
                }
                if (navigator.mounted) navigator.pop();
                if (context.mounted) {
                  _toast(context, category == null ? 'أُضيف الباب' : 'حُفظ الباب');
                }
              },
              child: const Text('حفظ'),
            ),
          ],
        ),
      ),
    ),
  );
}

// ============================ الأذكار ============================

class _ItemsScreen extends StatelessWidget {
  const _ItemsScreen({required this.categoryKey});

  final String categoryKey;

  @override
  Widget build(BuildContext context) {
    return Consumer<DhikrAdminProvider>(
      builder: (context, provider, _) {
        // ولا `firstOrNull` هنا: هي امتدادُ `package:collection` وليست
        // في تبعيات الحزمة، فيُكتَب البحثُ صريحاً
        DhikrCategory? category;
        for (final c in provider.categories) {
          if (c.key == categoryKey) {
            category = c;
            break;
          }
        }
        final items = provider.itemsOf(categoryKey);

        return Scaffold(
          appBar: AppBar(title: Text(category?.title ?? 'الأذكار')),
          body: items.isEmpty
              ? const Center(child: Text('لا أذكار في هذا الباب بعد'))
              : ReorderableListView.builder(
                  padding: const EdgeInsets.fromLTRB(8, 8, 8, 96),
                  itemCount: items.length,
                  onReorder: (oldIndex, newIndex) async {
                    final keys = items.map((i) => i.key).toList();
                    if (newIndex > oldIndex) newIndex -= 1;
                    keys.insert(newIndex, keys.removeAt(oldIndex));
                    final error =
                        await provider.reorderItems(categoryKey, keys);
                    if (context.mounted && error != null) _toast(context, error);
                  },
                  itemBuilder: (context, index) => _ItemCard(
                    key: ValueKey(items[index].key),
                    item: items[index],
                    index: index,
                    provider: provider,
                  ),
                ),
          floatingActionButton: FloatingActionButton.extended(
            onPressed: () => _editItem(context, provider, categoryKey, null),
            icon: const Icon(Icons.add),
            label: const Text('ذكر جديد'),
          ),
        );
      },
    );
  }
}

class _ItemCard extends StatelessWidget {
  const _ItemCard({
    super.key,
    required this.item,
    required this.index,
    required this.provider,
  });

  final Dhikr item;
  final int index;
  final DhikrAdminProvider provider;

  @override
  Widget build(BuildContext context) {
    final hidden = !item.isActive;
    return Card(
      margin: const EdgeInsets.symmetric(vertical: 4),
      color: hidden ? Theme.of(context).disabledColor.withValues(alpha: 0.08) : null,
      child: ListTile(
        onTap: () => _editItem(context, provider, item.category, item),
        leading: ReorderableDragStartListener(
          index: index,
          child: const Padding(
            padding: EdgeInsets.symmetric(horizontal: 4),
            child: Icon(Icons.drag_indicator, color: Colors.grey),
          ),
        ),
        title: Text(
          item.title.isNotEmpty ? item.title : item.text,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontWeight: item.title.isNotEmpty ? FontWeight.bold : null,
            decoration: hidden ? TextDecoration.lineThrough : null,
          ),
        ),
        subtitle: Text(
          [
            if (item.repeatLabel.isNotEmpty) item.repeatLabel,
            if (item.source.isNotEmpty) item.source,
            if (hidden) 'مخفيّ',
          ].join(' • '),
          style: const TextStyle(fontSize: 12),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
        trailing: PopupMenuButton<String>(
          onSelected: (choice) async {
            if (choice == 'edit') {
              _editItem(context, provider, item.category, item);
              return;
            }
            if (choice == 'restore') {
              final error = await provider.restoreItem(item.key);
              if (context.mounted) _toast(context, error ?? 'أُعيد الذكر');
              return;
            }
            final ok = await _confirmHide(
              context,
              'إخفاء هذا الذكر؟',
              'يُخفى من التطبيق ولا يُمحى — يبقى هنا فيُمكن ردُّه.',
            );
            if (!ok || !context.mounted) return;
            final error = await provider.hideItem(item.key);
            if (context.mounted) _toast(context, error ?? 'أُخفي الذكر');
          },
          itemBuilder: (_) => [
            const PopupMenuItem(value: 'edit', child: Text('تعديل')),
            if (item.isActive)
              const PopupMenuItem(value: 'hide', child: Text('إخفاء'))
            else
              const PopupMenuItem(value: 'restore', child: Text('إعادة إظهار')),
          ],
        ),
      ),
    );
  }
}

/// نموذجُ الذكر — والنصُّ وحده مطلوب، وما سواه زيادةٌ تُحسِّن
Future<void> _editItem(
  BuildContext context,
  DhikrAdminProvider provider,
  String categoryKey,
  Dhikr? item,
) async {
  final title = TextEditingController(text: item?.title ?? '');
  final body = TextEditingController(text: item?.text ?? '');
  final source = TextEditingController(text: item?.source ?? '');
  final virtue = TextEditingController(text: item?.virtue ?? '');
  final repeat = TextEditingController(text: '${item?.repeat ?? 1}');
  final audio = TextEditingController(text: item?.audioUrl ?? '');
  var category = categoryKey;

  await showAppSheet<void>(
    context,
    builder: (sheetContext) => StatefulBuilder(
      builder: (context, setSheetState) => Padding(
        padding: EdgeInsets.only(
          left: 16,
          right: 16,
          top: 16,
          bottom: MediaQuery.of(context).viewInsets.bottom + 16,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              item == null ? 'ذكر جديد' : 'تعديل الذكر',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: title,
              decoration: const InputDecoration(
                labelText: 'عنوان قصير (اختياري)', hintText: 'آية الكرسي'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: body,
              minLines: 4,
              maxLines: 12,
              decoration: const InputDecoration(
                labelText: 'النصّ مشكولاً',
                alignLabelWithHint: true,
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: repeat,
              keyboardType: TextInputType.number,
              // ولا يُقبَل في الحقل إلّا الرقم: منعُ الحرف أهونُ من
              // ردِّه بعد كتابته
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(
                labelText: 'كم مرّة يُقال', hintText: '1'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: source,
              decoration: const InputDecoration(
                labelText: 'المرجع (اختياري)', hintText: 'رواه البخاري'),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: virtue,
              minLines: 2,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: 'الفضل إن ورد (اختياري)',
                alignLabelWithHint: true,
              ),
            ),
            const SizedBox(height: 8),
            // والتلاوةُ المسجَّلة: يحملها النموذجُ ويقبلها الخادم، ولم
            // يكن لها في الورقة حقل — فلا سبيل إلى وضعها من اللوحة
            TextField(
              controller: audio,
              keyboardType: TextInputType.url,
              decoration: const InputDecoration(
                labelText: 'رابط التلاوة (اختياري)',
                hintText: 'https://…'),
            ),
            // ونقلُ الذكر إلى بابٍ آخر — يُذيَّل فيه لا يُقحَم في وسطه
            if (provider.categories.length > 1) ...[
              const SizedBox(height: 12),
              const _Label('البابُ الذي يقع فيه'),
              DropdownButtonFormField<String>(
                value: category,
                isExpanded: true,
                // **والمخفيُّ يُوسَم هنا كما يُوسَم في القائمة.**
                //
                // ولا يُحذف من الخيارات: قد يُراد النقلُ إلى بابٍ مخفيٍّ
                // يُهيَّأ ليُعرَض بعدُ. لكنّه لو عُرض بلا وسمٍ لَنقل
                // المحرِّرُ ذكراً إلى بابٍ لا يراه أحد، فيختفي الذكرُ
                // ولا شيءَ في هذه الشاشة يقول له لماذا.
                items: provider.categories
                    .map((c) => DropdownMenuItem(
                          value: c.key,
                          child: Row(
                            children: [
                              Flexible(
                                child: Text(c.title,
                                    overflow: TextOverflow.ellipsis),
                              ),
                              if (!c.isActive) const SizedBox(width: 6),
                              if (!c.isActive) const _Tag('مخفيّ'),
                            ],
                          ),
                        ))
                    .toList(),
                onChanged: (v) =>
                    setSheetState(() => category = v ?? category),
              ),
            ],
            const SizedBox(height: 20),
            FilledButton(
              onPressed: () async {
                final text = body.text.trim();
                if (text.isEmpty) {
                  _toast(sheetContext, 'نصّ الذكر مطلوب');
                  return;
                }
                // **وعددُ المرّات يُراجَع هنا لا يُقوَّم صامتاً.**
                //
                // كان `?? 1` يبتلع ما لا يُقرأ رقماً، فمن كتب «ثلاث»
                // أرسل واحدةً ولم يعلم — والخادمُ يردّ مثلَها بـ٤٠٠،
                // لكنّ الطلبَ لا يبلغه أصلاً. فيُقال له قبل أن يُرسل.
                final times = repeat.text.trim();
                final count = times.isEmpty ? 1 : int.tryParse(times);
                if (count == null) {
                  _toast(sheetContext, 'عدد المرّات رقمٌ من ١ إلى ١٠٠٠');
                  return;
                }
                final navigator = Navigator.of(sheetContext);
                final error = await provider.saveItem(
                  key: item?.key,
                  category: category,
                  text: text,
                  title: title.text.trim(),
                  repeat: count,
                  source: source.text.trim(),
                  virtue: virtue.text.trim(),
                  audioUrl: audio.text.trim(),
                );
                // ولا تُغلَق الورقةُ على خطأ — انظر `_editCategory`
                if (error != null) {
                  if (context.mounted) _toast(context, error);
                  return;
                }
                if (navigator.mounted) navigator.pop();
                if (context.mounted) {
                  _toast(context, item == null ? 'أُضيف الذكر' : 'حُفظ الذكر');
                }
              },
              child: const Text('حفظ'),
            ),
          ],
        ),
      ),
    ),
  );
}

// ============================ أدوات ============================

class _Label extends StatelessWidget {
  const _Label(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Align(
        alignment: Alignment.centerRight,
        child: Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Text(text,
              style: const TextStyle(
                  fontSize: 12, fontWeight: FontWeight.bold)),
        ),
      );
}

class _Tag extends StatelessWidget {
  const _Tag(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
        decoration: BoxDecoration(
          color: AppTheme.secondaryColor.withValues(alpha: 0.15),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(text, style: const TextStyle(fontSize: 11)),
      );
}

/// **ويُقال في التأكيد إنّه إخفاءٌ لا محو** — فلا يظنّ المطوّرُ أنّه محا
/// ما لم يُمحَ، ولا يتهيّب الإخفاءَ ظنّاً أنّه لا رجعة فيه.
Future<bool> _confirmHide(
  BuildContext context,
  String title,
  String body,
) async {
  final ok = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(ctx, false),
          child: const Text('تراجع'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(ctx, true),
          child: const Text('إخفاء'),
        ),
      ],
    ),
  );
  return ok == true;
}

void _toast(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(content: Text(message)),
  );
}
