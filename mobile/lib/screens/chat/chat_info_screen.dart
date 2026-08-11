import 'package:flutter/material.dart';

import '../../models/chat_models.dart';
import '../../services/chat_service.dart';
import '../../utils/constants.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// تفاصيل المحادثة: الصورة والعنوان والوصف + الأعضاء وحالة اتصالهم
/// + أدوات المشرف (كتم، طرد، حذف المجموعة).
class ChatInfoScreen extends StatefulWidget {
  final String chatId;
  const ChatInfoScreen({super.key, required this.chatId});

  @override
  State<ChatInfoScreen> createState() => _ChatInfoScreenState();
}

class _ChatInfoScreenState extends State<ChatInfoScreen> {
  final _chat = ChatService.instance;

  /// أدوار الأعضاء (uid -> role) تُجلب من الخادم لأنها ليست مخزَّنة في Firestore
  Map<String, String> _roles = const {};

  @override
  void initState() {
    super.initState();
    _loadRoles();
  }

  Future<void> _loadRoles() async {
    try {
      // دليل المراسلة متاح لكل الأدوار (بخلاف /users المقصور على الإدارة)
      final list = await _chat.directory();
      if (!mounted) return;
      setState(() => _roles = {
            for (final u in list) '${u['_id']}': '${u['role'] ?? ''}',
          });
    } catch (_) {
      // الأدوار تحسين تجميلي — نتجاهل فشلها
    }
  }

  /// صلاحية إعدادات الغرفة (الوصف، الحذف): منشئ الغرفة أو إدارة الدار
  bool _isAdmin(ChatRoom r) =>
      _chat.isManager || r.admins.contains(_chat.myUid);

  /// الكتم والطرد: المالك والمشرف في كل الغرف، والشيخ في حلقاته فقط
  /// (وقواعد Firestore تفرض الشيء نفسه)
  bool _canModerate(ChatRoom r) => _chat.canModerate(r);

  Future<void> _editDescription(ChatRoom r) async {
    final c = TextEditingController(text: r.description ?? '');
    final text = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('وصف المجموعة'),
        content: TextField(
          controller: c,
          autofocus: true,
          maxLines: 4,
          decoration: const InputDecoration(hintText: 'اكتب وصفاً موجزاً'),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, c.text.trim()),
              child: const Text('حفظ')),
        ],
      ),
    );
    if (text == null) return;
    try {
      await _chat.setDescription(widget.chatId, text);
      if (mounted) showAppSnackBar(context, 'تم حفظ الوصف');
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر الحفظ: $e', isError: true);
    }
  }

  Future<void> _removeMember(ChatRoom r, String uid, String name) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'إزالة عضو',
      message: 'هل تريد إزالة $name من المجموعة؟',
      confirmText: 'إزالة',
      isDestructive: true,
    );
    if (!confirmed) return;
    try {
      await _chat.removeMember(widget.chatId, uid);
      if (mounted) showAppSnackBar(context, 'تمت إزالة $name');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّرت الإزالة: $e', isError: true);
      }
    }
  }

  Future<void> _deleteGroup(ChatRoom r) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'حذف المجموعة',
      message: 'سيُحذف "${r.name}" وكل رسائله نهائياً لجميع الأعضاء. '
          'لا يمكن التراجع عن هذا الإجراء.',
      confirmText: 'حذف نهائي',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await _chat.deleteRoom(widget.chatId);
      if (!mounted) return;
      // نعود لقائمة المحادثات (نخرج من التفاصيل ومن الغرفة)
      Navigator.of(context).pop();
      Navigator.of(context).pop();
      showAppSnackBar(context, 'تم حذف المجموعة');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر الحذف: $e', isError: true);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppTheme.warmBackground,
      appBar: AppBar(title: const Text('تفاصيل المحادثة')),
      body: StreamBuilder<ChatRoom?>(
        stream: _chat.roomStream(widget.chatId),
        builder: (context, snap) {
          if (snap.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          final r = snap.data;
          if (r == null) {
            return const EmptyState(
              icon: Icons.forum_outlined,
              message: 'المحادثة غير متاحة (ربما حُذفت)',
            );
          }

          final isPrivate = r.type == 'private';
          final admin = _isAdmin(r);
          final moderator = _canModerate(r);
          final title = r.displayName(_chat.myUid ?? '');

          return ListView(
            padding: const EdgeInsets.only(bottom: 24),
            children: [
              // ===== الترويسة: الصورة والعنوان =====
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(vertical: 24),
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    colors: AppTheme.primaryGradient,
                    begin: Alignment.topRight,
                    end: Alignment.bottomLeft,
                  ),
                ),
                child: Column(
                  children: [
                    CircleAvatar(
                      radius: 44,
                      backgroundColor: Colors.white24,
                      child: Icon(r.icon, size: 44, color: Colors.white),
                    ),
                    const SizedBox(height: 12),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 24),
                      child: Text(
                        title,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                            color: Colors.white,
                            fontSize: 20,
                            fontWeight: FontWeight.bold),
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isPrivate
                          ? 'محادثة خاصة'
                          : '${_typeLabel(r.type)} • ${r.members.length} عضواً',
                      style: const TextStyle(color: Colors.white70),
                    ),
                    if (r.readOnly)
                      const Padding(
                        padding: EdgeInsets.only(top: 8),
                        child: Chip(
                          avatar: Icon(Icons.campaign, size: 16),
                          label: Text('إعلانات فقط'),
                        ),
                      ),
                  ],
                ),
              ),

              // ===== الوصف =====
              if (!isPrivate)
                Card(
                  margin: const EdgeInsets.fromLTRB(12, 12, 12, 6),
                  child: ListTile(
                    leading: const Icon(Icons.info_outline,
                        color: AppTheme.primaryColor),
                    title: const Text('الوصف',
                        style: TextStyle(fontWeight: FontWeight.bold)),
                    subtitle: Text(
                      (r.description?.isNotEmpty ?? false)
                          ? r.description!
                          : 'لا يوجد وصف',
                    ),
                    trailing: admin
                        ? IconButton(
                            icon: const Icon(Icons.edit_outlined),
                            tooltip: 'تعديل الوصف',
                            onPressed: () => _editDescription(r),
                          )
                        : null,
                  ),
                ),

              // ===== الأعضاء وحالة اتصالهم =====
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
                child: Row(
                  children: [
                    const Icon(Icons.group_outlined,
                        color: AppTheme.primaryColor, size: 20),
                    const SizedBox(width: 8),
                    Text('الأعضاء (${r.members.length})',
                        style: const TextStyle(
                            fontWeight: FontWeight.bold, fontSize: 15)),
                  ],
                ),
              ),
              StreamBuilder<Map<String, PresenceInfo>>(
                stream: _chat.presenceStream(r.members),
                builder: (context, pSnap) {
                  final presence = pSnap.data ?? const {};
                  return Column(
                    children: r.members.map((uid) {
                      final name = r.memberNames[uid]?.isNotEmpty == true
                          ? r.memberNames[uid]!
                          : 'عضو';
                      final role = _roles[uid] ?? r.memberRoles[uid];
                      final isMe = uid == _chat.myUid;
                      final muted = r.mutedMembers.contains(uid);
                      final isRoomAdmin = r.admins.contains(uid);
                      final p = presence[uid];

                      return Card(
                        margin: const EdgeInsets.symmetric(
                            horizontal: 12, vertical: 3),
                        child: ListTile(
                          leading: Stack(
                            children: [
                              AppAvatar(name: name, radius: 22),
                              // نقطة الحالة الحية
                              Positioned(
                                right: 0,
                                bottom: 0,
                                child: Container(
                                  width: 13,
                                  height: 13,
                                  decoration: BoxDecoration(
                                    color: (p?.isLive ?? false)
                                        ? Colors.green
                                        : Colors.grey,
                                    shape: BoxShape.circle,
                                    border: Border.all(
                                        color: Colors.white, width: 2),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          title: Row(
                            children: [
                              Flexible(
                                child: Text(
                                  isMe ? '$name (أنت)' : name,
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w600),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                              if (isRoomAdmin)
                                const Padding(
                                  padding: EdgeInsets.only(right: 6),
                                  child: Icon(Icons.shield,
                                      size: 15,
                                      color: AppTheme.secondaryColor),
                                ),
                              if (muted)
                                const Padding(
                                  padding: EdgeInsets.only(right: 4),
                                  child: Icon(Icons.volume_off,
                                      size: 15, color: Colors.red),
                                ),
                            ],
                          ),
                          subtitle: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (role != null && role.isNotEmpty)
                                Text(AppConstants.roleName(role),
                                    style: const TextStyle(fontSize: 12)),
                              Text(
                                p?.label ?? 'غير متصل',
                                style: TextStyle(
                                  fontSize: 11,
                                  color: (p?.isLive ?? false)
                                      ? Colors.green
                                      : Colors.grey[600],
                                ),
                              ),
                            ],
                          ),
                          // الكتم والطرد لمن يملك الإشراف على هذه الغرفة
                          trailing: (moderator && !isMe && !isPrivate)
                              ? PopupMenuButton<String>(
                                  tooltip: 'إجراءات',
                                  onSelected: (v) {
                                    if (v == 'mute') {
                                      _chat.toggleMute(
                                          widget.chatId, uid, !muted);
                                    } else if (v == 'remove') {
                                      _removeMember(r, uid, name);
                                    }
                                  },
                                  itemBuilder: (_) => [
                                    PopupMenuItem(
                                      value: 'mute',
                                      child: Row(
                                        children: [
                                          Icon(
                                              muted
                                                  ? Icons.volume_up
                                                  : Icons.volume_off,
                                              size: 20),
                                          const SizedBox(width: 8),
                                          Text(muted
                                              ? 'إلغاء الكتم'
                                              : 'كتم العضو'),
                                        ],
                                      ),
                                    ),
                                    const PopupMenuItem(
                                      value: 'remove',
                                      child: Row(
                                        children: [
                                          Icon(Icons.person_remove_outlined,
                                              size: 20, color: Colors.red),
                                          SizedBox(width: 8),
                                          Text('إزالة من المجموعة',
                                              style: TextStyle(
                                                  color: Colors.red)),
                                        ],
                                      ),
                                    ),
                                  ],
                                )
                              : null,
                        ),
                      );
                    }).toList(),
                  );
                },
              ),

              // ===== حذف المجموعة (للمشرف، وليست محادثة خاصة) =====
              if (admin && !isPrivate) ...[
                const SizedBox(height: 12),
                Card(
                  margin: const EdgeInsets.symmetric(horizontal: 12),
                  child: ListTile(
                    leading:
                        const Icon(Icons.delete_forever, color: Colors.red),
                    title: const Text('حذف المجموعة نهائياً',
                        style: TextStyle(
                            color: Colors.red, fontWeight: FontWeight.bold)),
                    subtitle: const Text('يُحذف المحتوى لجميع الأعضاء'),
                    onTap: () => _deleteGroup(r),
                  ),
                ),
              ],
            ],
          );
        },
      ),
    );
  }

  String _typeLabel(String type) {
    switch (type) {
      case 'general':
        return 'محادثة الدار العامة';
      case 'circle':
        return 'محادثة حلقة';
      case 'private':
        return 'محادثة خاصة';
      default:
        return 'مجموعة';
    }
  }
}
