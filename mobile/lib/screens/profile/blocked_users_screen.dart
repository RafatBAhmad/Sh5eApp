import 'package:flutter/material.dart';

import '../../services/chat_service.dart';
import '../../widgets/common.dart';

/// المحظورون — من حظرهم العضو ورفعُ الحظر عنهم.
///
/// تشترط سياسة المتاجر على كل تطبيقٍ فيه محتوىً ينشئه المستخدمون أن
/// يملك العضو حظر من يسيء إليه، وأن يجد الحظر موضعاً ظاهراً يراجعه فيه
/// — لا أن يكون خياراً يُنقر مرّةً ثم لا سبيل إلى رفعه.
class BlockedUsersScreen extends StatefulWidget {
  const BlockedUsersScreen({super.key});

  @override
  State<BlockedUsersScreen> createState() => _BlockedUsersScreenState();
}

class _BlockedUsersScreenState extends State<BlockedUsersScreen> {
  final _chat = ChatService.instance;
  List<Map<String, dynamic>> _blocked = const [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final list = await _chat.blockedList();
      if (!mounted) return;
      setState(() {
        _blocked = list;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = 'تعذّر جلب القائمة';
        _loading = false;
      });
    }
  }

  Future<void> _unblock(Map<String, dynamic> user) async {
    final name = user['name']?.toString() ?? 'العضو';
    final confirmed = await showConfirmDialog(
      context,
      title: 'رفع الحظر',
      message: 'ستعود رسائل $name وإشعاراته إليك.',
      confirmText: 'رفع الحظر',
    );
    if (!confirmed || !mounted) return;

    try {
      await _chat.unblockUser(user['id'].toString());
      if (!mounted) return;
      showAppSnackBar(context, 'رُفع الحظر عن $name');
      _load();
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر رفع الحظر: $e', isError: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('المحظورون')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? EmptyState(
                  icon: Icons.error_outline,
                  message: _error!,
                  action: TextButton(
                    onPressed: _load,
                    child: const Text('إعادة المحاولة'),
                  ),
                )
              : _blocked.isEmpty
                  ? const EmptyState(
                      icon: Icons.block,
                      message: 'لم تحظر أحداً\n'
                          'يمكنك حظر أي عضو من الضغط المطوّل على رسالته',
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.builder(
                        padding: padSafeBottom(context, const EdgeInsets.all(12)),
                        itemCount: _blocked.length,
                        itemBuilder: (context, i) {
                          final u = _blocked[i];
                          return Card(
                            child: ListTile(
                              leading: const CircleAvatar(
                                child: Icon(Icons.block, color: Colors.red),
                              ),
                              title: Text(u['name']?.toString() ?? 'عضو'),
                              subtitle: const Text(
                                'لا تصلك رسائله ولا إشعاراته',
                                style: TextStyle(fontSize: 12),
                              ),
                              trailing: TextButton(
                                onPressed: () => _unblock(u),
                                child: const Text('رفع الحظر'),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
    );
  }
}
