import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../models/chat_models.dart';
import '../../services/chat_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// قائمة المحادثات — تُهيّئ Firebase ثم تعرض غرف المستخدم لحظياً
class ChatsListScreen extends StatefulWidget {
  const ChatsListScreen({super.key});

  @override
  State<ChatsListScreen> createState() => _ChatsListScreenState();
}

class _ChatsListScreenState extends State<ChatsListScreen>
    with SingleTickerProviderStateMixin {
  final _chat = ChatService.instance;
  bool _loading = true;
  bool _ok = false;
  bool _syncing = false;
  late final TabController _tabs;

  /// التبويبات: الكل، المجموعات (كل ما ليس ثنائياً)، وغير المقروءة
  static const _tabLabels = ['الكل', 'المجموعات', 'غير مقروءة'];

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: _tabLabels.length, vsync: this);
    _tabs.addListener(() => setState(() {}));
    _init();
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  Future<void> _init() async {
    final ok = await _chat.init();
    // المحادثات المخفيّة محفوظة على الجهاز لهذا المستخدم
    if (ok) await _chat.loadHidden();
    if (mounted) setState(() {
          _ok = ok;
          _loading = false;
        });
  }

  /// إخفاء محادثة من القائمة — تعود وحدها إن وصلت رسالة جديدة
  Future<void> _hide(ChatRoom r) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'إخفاء المحادثة',
      message: 'ستختفي «${r.displayName(_chat.myUid ?? '')}» من قائمتك، '
          'وتعود وحدها إذا وصلت رسالة جديدة.\n'
          'لن تخرج من المجموعة ولن يتأثر غيرك.',
      confirmText: 'إخفاء',
    );
    if (!confirmed) return;
    await _chat.hideRoom(r.id);
    if (mounted) setState(() {});
  }

  /// تحديث الغرف التلقائية — طلب واحد يزامن العامة وكل الحلقات على الخادم.
  ///
  /// كان التطبيق يمرّ على الحلقات حلقةً حلقة بطلب لكلٍّ؛ صار الخادم يفعلها
  /// دفعةً واحدة، فيصحّح أيضاً عضوية الغرف القائمة (مثل ضمّ مالك الدار إلى
  /// محادثات كل حلقاته).
  Future<void> _syncRooms() async {
    setState(() => _syncing = true);
    try {
      final message = await _chat.syncAllRooms();
      if (mounted) showAppSnackBar(context, message);
    } catch (e) {
      // نعرض السبب الفعلي (صلاحيات، شبكة، ...) بدل رسالة عامة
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
        bottom: _ok
            ? TabBar(
                controller: _tabs,
                tabs: _tabLabels.map((t) => Tab(text: t)).toList(),
              )
            : null,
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
                    final all = (snap.data ?? [])
                        .where((r) => !_chat.isHidden(r))
                        .toList();
                    final myUid = _chat.myUid ?? '';
                    final rooms = switch (_tabs.index) {
                      1 => all.where((r) => r.type != 'private').toList(),
                      2 => all.where((r) => r.hasUnread(myUid)).toList(),
                      _ => all,
                    };
                    if (rooms.isEmpty) {
                      return EmptyState(
                        icon: Icons.forum_outlined,
                        message: switch (_tabs.index) {
                          1 => 'لا مجموعات بعد.',
                          2 => 'لا رسائل غير مقروءة.',
                          _ => 'لا محادثات بعد.\n'
                              'ابدأ محادثة أو حدّث الغرف من الأعلى.',
                        },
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
                          onLongPress: () => _hide(r),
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
