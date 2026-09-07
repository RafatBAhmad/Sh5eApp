import 'package:flutter/material.dart';

import '../utils/arabic_search.dart';
import '../utils/theme.dart';
import 'common.dart';

/// منتقي أعضاء ببحث.
///
/// الدار فيها عشرات الطلاب، وقائمةٌ منسدلة بلا بحث تُلزم الشيخ بالتمرير
/// في كل مرّة. هنا حقل بحث يُصفّي بالاسم مباشرةً — وبحثٌ عربيّ متسامح مع
/// صور الهمزة والتاء المربوطة والألف المقصورة والتشكيل.

/// عنصر في المنتقي: عضوٌ باسمه وصورته ووصفه
class PickerItem {
  final String id;
  final String name;
  final String? subtitle;
  final String? avatar;

  const PickerItem({
    required this.id,
    required this.name,
    this.subtitle,
    this.avatar,
  });
}

/// اختيار عضو واحد — يعيد المختار أو null إن أُغلقت اللوحة
Future<PickerItem?> showMemberPicker(
  BuildContext context, {
  required List<PickerItem> items,
  required String title,
  String? selectedId,
}) {
  return showModalBottomSheet<PickerItem>(
    context: context,
    isScrollControlled: true,
      useSafeArea: true,
    builder: (ctx) => _PickerSheet(
      items: items,
      title: title,
      selected: selectedId == null ? const <String>{} : {selectedId},
      multi: false,
    ),
  );
}

/// اختيار عدّة أعضاء — يعيد المعرّفات المختارة، أو null إن أُلغي
Future<Set<String>?> showMembersPicker(
  BuildContext context, {
  required List<PickerItem> items,
  required String title,
  Set<String> initial = const {},
  String confirmText = 'تم',
}) {
  return showModalBottomSheet<Set<String>>(
    context: context,
    isScrollControlled: true,
      useSafeArea: true,
    builder: (ctx) => _PickerSheet(
      items: items,
      title: title,
      selected: {...initial},
      multi: true,
      confirmText: confirmText,
    ),
  );
}

class _PickerSheet extends StatefulWidget {
  final List<PickerItem> items;
  final String title;
  final Set<String> selected;
  final bool multi;
  final String confirmText;

  const _PickerSheet({
    required this.items,
    required this.title,
    required this.selected,
    required this.multi,
    this.confirmText = 'تم',
  });

  @override
  State<_PickerSheet> createState() => _PickerSheetState();
}

class _PickerSheetState extends State<_PickerSheet> {
  final _searchC = TextEditingController();
  late Set<String> _selected = {...widget.selected};
  String _query = '';

  @override
  void dispose() {
    _searchC.dispose();
    super.dispose();
  }

  List<PickerItem> get _visible => widget.items
      .where((i) =>
          arabicMatches(i.name, _query) ||
          arabicMatches(i.subtitle ?? '', _query))
      .toList();

  @override
  Widget build(BuildContext context) {
    final list = _visible;

    return SafeArea(
      child: Padding(
        // ترتفع اللوحة فوق لوحة المفاتيح فيبقى البحث ظاهراً
        padding: EdgeInsets.only(
            bottom: MediaQuery.of(context).viewInsets.bottom),
        child: DraggableScrollableSheet(
          initialChildSize: 0.75,
          minChildSize: 0.4,
          maxChildSize: 0.95,
          expand: false,
          builder: (context, scrollController) => Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        widget.multi
                            ? '${widget.title} (${_selected.length})'
                            : widget.title,
                        style: const TextStyle(
                            fontSize: 16, fontWeight: FontWeight.bold),
                      ),
                    ),
                    if (widget.multi)
                      TextButton(
                        onPressed: () => Navigator.pop(context, _selected),
                        child: Text(widget.confirmText),
                      ),
                  ],
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                child: TextField(
                  controller: _searchC,
                  autofocus: false,
                  decoration: InputDecoration(
                    hintText: 'ابحث بالاسم',
                    prefixIcon: const Icon(Icons.search),
                    isDense: true,
                    suffixIcon: _query.isEmpty
                        ? null
                        : IconButton(
                            icon: const Icon(Icons.close),
                            onPressed: () {
                              _searchC.clear();
                              setState(() => _query = '');
                            },
                          ),
                  ),
                  onChanged: (v) => setState(() => _query = v),
                ),
              ),
              const SizedBox(height: 8),
              Expanded(
                child: list.isEmpty
                    ? const Center(
                        child: Padding(
                          padding: EdgeInsets.all(24),
                          child: Text('لا نتائج مطابقة'),
                        ),
                      )
                    : ListView.builder(
                        controller: scrollController,
                        itemCount: list.length,
                        itemBuilder: (context, i) {
                          final item = list[i];
                          final chosen = _selected.contains(item.id);
                          return ListTile(
                            leading: AppAvatar(
                              name: item.name,
                              imageData: item.avatar,
                              radius: 20,
                            ),
                            title: Text(item.name),
                            subtitle: (item.subtitle?.isNotEmpty ?? false)
                                ? Text(item.subtitle!,
                                    style: const TextStyle(fontSize: 12))
                                : null,
                            trailing: chosen
                                ? const Icon(Icons.check_circle,
                                    color: AppTheme.primaryColor)
                                : (widget.multi
                                    ? const Icon(Icons.circle_outlined,
                                        color: Colors.grey)
                                    : null),
                            onTap: () {
                              if (!widget.multi) {
                                Navigator.pop(context, item);
                                return;
                              }
                              setState(() {
                                if (chosen) {
                                  _selected.remove(item.id);
                                } else {
                                  _selected.add(item.id);
                                }
                              });
                            },
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// حقل يشبه حقول النموذج: يعرض المختار ويفتح المنتقي بالضغط
class MemberPickerField extends StatelessWidget {
  final String label;
  final String? helperText;
  final IconData icon;
  final PickerItem? value;
  final List<PickerItem> items;
  final String pickerTitle;
  final ValueChanged<PickerItem> onChanged;

  const MemberPickerField({
    super.key,
    required this.label,
    required this.icon,
    required this.value,
    required this.items,
    required this.onChanged,
    required this.pickerTitle,
    this.helperText,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: () async {
        final picked = await showMemberPicker(
          context,
          items: items,
          title: pickerTitle,
          selectedId: value?.id,
        );
        if (picked != null) onChanged(picked);
      },
      child: InputDecorator(
        decoration: InputDecoration(
          labelText: label,
          helperText: helperText,
          prefixIcon: Icon(icon),
          suffixIcon: const Icon(Icons.search),
        ),
        child: Text(
          value?.name ?? 'اضغط للاختيار',
          style: TextStyle(
            fontSize: 15,
            color: value == null
                ? Theme.of(context).hintColor
                : Theme.of(context).textTheme.bodyLarge?.color,
          ),
          overflow: TextOverflow.ellipsis,
        ),
      ),
    );
  }
}
