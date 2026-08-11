import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../models/chat_models.dart';
import '../../services/api_service.dart';
import '../../services/chat_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// قائمة المحادثات — تُهيّئ Firebase ثم تعرض غرف المستخدم لحظياً
class ChatsListScreen extends StatefulWidget {
  const ChatsListScreen({super.key});

  @override
  State<ChatsListScreen> createState() => _ChatsListScreenState();
}

class _ChatsListScreenState extends State<ChatsListScreen> {
  final _chat = ChatService.instance;
  bool _loading = true;
  bool _ok = false;
  bool _syncing = false;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final ok = await _chat.init();
    if (mounted) setState(() {
          _ok = ok;
          _loading = false;
        });
  }

  /// المدير/الشيخ: تحديث الغرف التلقائية (العامة + الحلقات)
  Future<void> _syncRooms() async {
    setState(() => _syncing = true);
    try {
      final api = ApiService();
      // المحادثة العامة (المدير فقط)
      if (_chat.isManager) {
        final m = await api.get('/users',
            requiresAuth: true, queryParams: {'limit': '500'});
        final members = <String, String>{};
        for (final u in (m['data'] as List? ?? [])) {
          members['${u['_id']}'] = '${u['name'] ?? ''}';
        }
        if (members.isNotEmpty) await _chat.ensureGeneralRoom(members);
      }
      // محادثات الحلقات (حلقات الشيخ، أو كل الحلقات للمدير/المشرف)
      final g = await api.get('/groups', requiresAuth: true);
      for (final group in (g['data'] as List? ?? [])) {
        final gid = '${group['_id']}';
        if (!_chat.isManager && !_chat.myGroupIds.contains(gid)) continue;
        final detail =
            await api.get('/groups/$gid', requiresAuth: true);
        final members = <String, String>{};
        for (final s in (detail['data']?['students'] as List? ?? [])) {
          members['${s['_id']}'] = '${s['name'] ?? ''}';
        }
        await _chat.ensureCircleRoom(gid, '${group['name'] ?? ''}', members);
      }
      if (mounted) showAppSnackBar(context, 'تم تحديث غرف المحادثات');
    } catch (e) {
      // نعرض السبب الفعلي (صلاحيات Firestore، شبكة، ...) بدل رسالة عامة
      if (mounted) {
        showAppSnackBar(context, 'تعذّر تحديث الغرف: $e', isError: true);
      }
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('المحادثات'),
        actions: [
          // تحديث الغرف التلقائية: المدير والمشرف والشيخ فقط.
          // كان الطالب يراه أيضاً فيُنشئ غرفة حلقته ويصير مشرفها — وهو
          // ما مكّنه من الكتم والطرد.
          if (_ok && _chat.canCreateGroup)
            IconButton(
              tooltip: 'تحديث الغرف',
              icon: _syncing
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                          strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.sync),
              onPressed: _syncing ? null : _syncRooms,
            ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : !_ok
              ? ErrorRetry(
                  message: _chat.initError ??
                      'خدمة المحادثات غير مُهيّأة.\nتأكد من إعداد Firebase (Firestore) للتطبيق.',
                  onRetry: _init,
                )
              : StreamBuilder<List<ChatRoom>>(
                  stream: _chat.myRoomsStream(),
                  builder: (context, snap) {
                    if (snap.connectionState == ConnectionState.waiting) {
                      return const Center(child: CircularProgressIndicator());
                    }
                    // نُظهر خطأ الاستعلام بدل قائمة فارغة مضلّلة
                    if (snap.hasError) {
                      return ErrorRetry(
                        message: 'تعذّر تحميل المحادثات:\n${snap.error}',
                        onRetry: _init,
                      );
                    }
                    final rooms = snap.data ?? [];
                    if (rooms.isEmpty) {
                      return const EmptyState(
                        icon: Icons.forum_outlined,
                        message:
                            'لا محادثات بعد.\nابدأ محادثة أو حدّث الغرف من الأعلى.',
                      );
                    }
                    return ListView.separated(
                      itemCount: rooms.length,
                      separatorBuilder: (_, __) =>
                          const Divider(height: 1, indent: 72),
                      itemBuilder: (context, i) {
                        final r = rooms[i];
                        final unread = r.hasUnread(_chat.myUid ?? '');
                        return ListTile(
                          leading: CircleAvatar(
                            backgroundColor:
                                AppTheme.primaryColor.withValues(alpha: 0.12),
                            child: Icon(r.icon, color: AppTheme.primaryColor),
                          ),
                          title: Text(r.displayName(_chat.myUid ?? ''),
                              style: TextStyle(
                                  fontWeight: unread
                                      ? FontWeight.bold
                                      : FontWeight.w600)),
                          subtitle: Text(
                            r.lastMessage ?? 'لا رسائل بعد',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                                color: unread
                                    ? Colors.black87
                                    : Colors.grey[600]),
                          ),
                          trailing: unread
                              ? const CircleAvatar(
                                  radius: 5,
                                  backgroundColor: AppTheme.primaryColor)
                              : (r.readOnly
                                  ? Icon(Icons.campaign_outlined,
                                      size: 18, color: Colors.grey[400])
                                  : null),
                          onTap: () => context.push('/chat/${r.id}'),
                        );
                      },
                    );
                  },
                ),
      floatingActionButton: _ok
          ? FloatingActionButton(
              onPressed: () => context.push('/chat-new'),
              child: const Icon(Icons.edit_outlined),
            )
          : null,
    );
  }
}
