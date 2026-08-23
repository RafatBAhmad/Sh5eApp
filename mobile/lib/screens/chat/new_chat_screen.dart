import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../services/chat_service.dart';
import '../../utils/arabic_search.dart';
import '../../utils/constants.dart';
import '../../widgets/common.dart';

/// بدء محادثة: خاصة (اختيار عضو) أو مجموعة مخصّصة (للمدير/المشرف)
class NewChatScreen extends StatefulWidget {
  const NewChatScreen({super.key});

  @override
  State<NewChatScreen> createState() => _NewChatScreenState();
}

class _NewChatScreenState extends State<NewChatScreen> {
  final _chat = ChatService.instance;
  List<Map<String, dynamic>> _members = [];
  bool _loading = true;
  bool _groupMode = false;
  final Set<String> _selected = {};
  final _nameC = TextEditingController();
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _nameC.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      // الخادم يقرّر من يجوز مراسلته حسب الدور والحلقة — الطالب يرى
      // أعضاء حلقته فقط، والشيخ طلاب حلقاته، والمدير/المشرف الجميع.
      _members = (await _chat.directory())
          .where((u) => '${u['_id']}' != _chat.myUid)
          .toList();
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _openPrivate(Map<String, dynamic> u) async {
    final id = await _chat.openPrivate('${u['_id']}', '${u['name'] ?? ''}');
    if (mounted) context.pushReplacement('/chat/$id');
  }

  Future<void> _createGroup() async {
    if (_nameC.text.trim().isEmpty || _selected.isEmpty) {
      showAppSnackBar(context, 'أدخل اسم المجموعة واختر أعضاء', isError: true);
      return;
    }
    final members = <String, String>{};
    for (final u in _members) {
      if (_selected.contains('${u['_id']}')) {
        members['${u['_id']}'] = '${u['name'] ?? ''}';
      }
    }
    final id = await _chat.createCustomGroup(_nameC.text.trim(), members);
    if (mounted) context.pushReplacement('/chat/$id');
  }

  @override
  Widget build(BuildContext context) {
    // بحثٌ متسامح: «احمد» تجد «أحمد»، و«محمد الضاني» تجد «محمد سائد الضاني»
    final list = _members
        .where((u) => arabicMatches('${u['name'] ?? ''}', _search))
        .toList();
    return Scaffold(
      appBar: AppBar(
        title: Text(_groupMode ? 'مجموعة جديدة' : 'محادثة جديدة'),
        actions: [
          // المجموعات: المدير والمشرف والشيخ فقط (الثنائية متاحة للجميع)
          if (_chat.canCreateGroup)
            IconButton(
              tooltip: _groupMode ? 'محادثة خاصة' : 'مجموعة مخصّصة',
              icon: Icon(_groupMode ? Icons.person_outline : Icons.group_add),
              onPressed: () => setState(() {
                _groupMode = !_groupMode;
                _selected.clear();
              }),
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                if (_groupMode)
                  Padding(
                    padding: const EdgeInsets.all(12),
                    child: TextField(
                      controller: _nameC,
                      decoration: const InputDecoration(
                          labelText: 'اسم المجموعة',
                          prefixIcon: Icon(Icons.badge_outlined)),
                    ),
                  ),
                Padding(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                  child: TextField(
                    decoration: const InputDecoration(
                        isDense: true,
                        prefixIcon: Icon(Icons.search),
                        hintText: 'بحث بالاسم'),
                    onChanged: (v) => setState(() => _search = v.trim()),
                  ),
                ),
                Expanded(
                  child: list.isEmpty
                      ? EmptyState(
                          icon: Icons.person_search_outlined,
                          message: _search.isNotEmpty
                              ? 'لا نتائج للبحث'
                              : _chat.canCreateGroup
                                  ? 'لا يوجد أعضاء لمراسلتهم بعد'
                                  : 'تظهر هنا أسماء أعضاء حلقتك.\n'
                                      'إن لم تكن مسنداً لحلقة بعد، راجع إدارة الدار.',
                        )
                      : ListView.builder(
                          itemCount: list.length,
                          itemBuilder: (context, i) {
                            final u = list[i];
                            final id = '${u['_id']}';
                            final sel = _selected.contains(id);
                            return ListTile(
                              leading: AppAvatar(
                                  name: '${u['name'] ?? ''}',
                                  imageData: u['avatar'],
                                  radius: 20),
                              title: Text('${u['name'] ?? ''}'),
                              subtitle: Text(AppConstants.roleName(
                                  '${u['role'] ?? 'student'}')),
                              trailing: _groupMode
                                  ? Checkbox(
                                      value: sel,
                                      onChanged: (v) => setState(() {
                                        if (v == true) {
                                          _selected.add(id);
                                        } else {
                                          _selected.remove(id);
                                        }
                                      }),
                                    )
                                  : const Icon(Icons.chevron_left),
                              onTap: _groupMode
                                  ? () => setState(() {
                                        if (sel) {
                                          _selected.remove(id);
                                        } else {
                                          _selected.add(id);
                                        }
                                      })
                                  : () => _openPrivate(u),
                            );
                          },
                        ),
                ),
              ],
            ),
      floatingActionButton: _groupMode
          ? FloatingActionButton.extended(
              onPressed: _createGroup,
              icon: const Icon(Icons.check),
              label: Text('إنشاء (${_selected.length})'),
            )
          : null,
    );
  }
}
