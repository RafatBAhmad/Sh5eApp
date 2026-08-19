import 'dart:io';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';

import '../../models/chat_models.dart';
import '../../services/chat_service.dart';
import '../../services/push_notification_service.dart';
import '../../utils/theme.dart';
import '../../widgets/common.dart';

/// شاشة المحادثة: رسائل نصية/صور/صوت + تفاعلات + إيصالات قراءة + إدارة
class ChatRoomScreen extends StatefulWidget {
  final String chatId;
  const ChatRoomScreen({super.key, required this.chatId});

  @override
  State<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends State<ChatRoomScreen> {
  final _chat = ChatService.instance;
  final _textC = TextEditingController();
  final _rec = AudioRecorder();
  final _player = AudioPlayer();

  bool _recording = false;
  int _recStartMs = 0;
  bool _searching = false;
  String _query = '';
  ChatRoom? _room;

  @override
  void initState() {
    super.initState();
    // فتح المحادثة يعني أنه رآها — نُزيل إشعارها من الدرج بدل أن يبقى
    // معلّقاً فيظنّه رسالة جديدة
    WidgetsBinding.instance.addPostFrameCallback(
        (_) => PushNotificationService().clearTray());
  }

  @override
  void dispose() {
    _textC.dispose();
    _rec.dispose();
    _player.dispose();
    super.dispose();
  }

  bool get _canSend {
    final r = _room;
    if (r == null) return true;
    if (r.mutedMembers.contains(_chat.myUid)) return false;
    // «كتم الجميع»: لا يكتب إلا مشرفو الغرفة (منشئها)
    if (r.readOnly && !r.admins.contains(_chat.myUid)) return false;
    return true;
  }

  /// إعدادات الغرفة (وضع الإعلانات) — منشئ الغرفة أو إدارة الدار
  bool get _isRoomAdmin =>
      _chat.isManager || (_room?.admins.contains(_chat.myUid) ?? false);

  /// الكتم والطرد — المالك والمشرف في كل الغرف، والشيخ في حلقاته فقط
  /// (تفرضه قواعد Firestore أيضاً)
  bool get _canModerate => _chat.canModerate(_room);

  Future<void> _sendText() async {
    final t = _textC.text.trim();
    if (t.isEmpty) return;
    _textC.clear();
    await _chat.sendText(widget.chatId, t, room: _room);
  }

  Future<void> _sendImage() async {
    final picked = await ImagePicker()
        .pickImage(source: ImageSource.gallery, imageQuality: 70);
    if (picked == null) return;
    await _chat.sendImage(widget.chatId, File(picked.path), room: _room);
  }

  /// تسجيل/إيقاف ملاحظة صوتية.
  /// كل المسار محاط بمعالجة أخطاء: رفض الإذن أو تعذّر الوصول للميكروفون
  /// يجب أن يُظهر رسالة لا أن يُسقط التطبيق.
  Future<void> _toggleRecord() async {
    if (_recording) {
      try {
        final path = await _rec.stop();
        if (mounted) setState(() => _recording = false);
        if (path != null) {
          final dur = DateTime.now().millisecondsSinceEpoch - _recStartMs;
          await _chat.sendVoice(widget.chatId, File(path), dur, room: _room);
        }
      } catch (e) {
        if (mounted) {
          setState(() => _recording = false);
          showAppSnackBar(context, 'تعذّر إنهاء التسجيل', isError: true);
        }
      }
      return;
    }

    try {
      final granted = await _rec.hasPermission();
      if (!granted) {
        if (mounted) {
          showAppSnackBar(
            context,
            'يلزم إذن الميكروفون — فعّله من إعدادات الجهاز',
            isError: true,
          );
        }
        return;
      }

      final dir = await getTemporaryDirectory();
      final path =
          '${dir.path}/voice_${DateTime.now().millisecondsSinceEpoch}.m4a';
      await _rec.start(const RecordConfig(), path: path);
      if (!mounted) return;
      setState(() {
        _recording = true;
        _recStartMs = DateTime.now().millisecondsSinceEpoch;
      });
    } catch (e) {
      if (mounted) {
        setState(() => _recording = false);
        showAppSnackBar(context, 'تعذّر بدء التسجيل الصوتي', isError: true);
      }
    }
  }

  void _messageActions(ChatMessage m) {
    const emojis = ['👍', '❤️', '🤲', '🌟', '😊', '📿'];
    final mine = m.senderId == _chat.myUid;
    showModalBottomSheet(
      context: context,
      builder: (_) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // صف التفاعلات السريعة
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Wrap(
                alignment: WrapAlignment.center,
                spacing: 14,
                children: emojis
                    .map((e) => InkWell(
                          onTap: () {
                            Navigator.pop(context);
                            _chat.toggleReaction(widget.chatId, m.id, e);
                          },
                          child: Text(e, style: const TextStyle(fontSize: 30)),
                        ))
                    .toList(),
              ),
            ),
            const Divider(height: 1),
            if (mine && m.type == 'text')
              ListTile(
                leading: const Icon(Icons.edit_outlined),
                title: const Text('تعديل'),
                onTap: () {
                  Navigator.pop(context);
                  _editMessage(m);
                },
              ),
            if (mine || _isRoomAdmin)
              ListTile(
                leading: const Icon(Icons.delete_outline, color: Colors.red),
                title:
                    const Text('حذف', style: TextStyle(color: Colors.red)),
                onTap: () {
                  Navigator.pop(context);
                  _chat.deleteMessage(widget.chatId, m.id);
                },
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _editMessage(ChatMessage m) async {
    final c = TextEditingController(text: m.text);
    final text = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('تعديل الرسالة'),
        content: TextField(controller: c, autofocus: true, maxLines: 4),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(ctx), child: const Text('إلغاء')),
          ElevatedButton(
              onPressed: () => Navigator.pop(ctx, c.text.trim()),
              child: const Text('حفظ')),
        ],
      ),
    );
    if (text == null || text.isEmpty) return;
    await _chat.editMessage(widget.chatId, m.id, text);
  }

  Future<void> _roomMenu() async {
    final r = _room;
    if (r == null) return;
    // الخروج متاح في المحادثات الجماعية فقط — الثنائية ليست "مجموعة" تُغادَر
    final canLeave = r.type != 'private';
    await showModalBottomSheet(
      context: context,
      builder: (_) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_isRoomAdmin)
              SwitchListTile(
                secondary: const Icon(Icons.campaign_outlined),
                title: const Text('كتم الجميع'),
                subtitle: const Text(
                    'كبسة واحدة تمنع كل الأعضاء من الكتابة — تقرأ المجموعة '
                    'ولا يكتب فيها إلا أنت',
                    style: TextStyle(fontSize: 12)),
                value: r.readOnly,
                onChanged: (v) {
                  Navigator.pop(context);
                  _chat.setReadOnly(widget.chatId, v);
                },
              ),
            ListTile(
              leading: const Icon(Icons.group_outlined),
              title: Text(_canModerate ? 'الأعضاء والكتم' : 'الأعضاء'),
              onTap: () {
                Navigator.pop(context);
                _showMembers(r);
              },
            ),
            if (canLeave)
              ListTile(
                leading: const Icon(Icons.exit_to_app, color: Colors.red),
                title: const Text('الخروج من المحادثة',
                    style: TextStyle(color: Colors.red)),
                onTap: () {
                  Navigator.pop(context);
                  _leaveRoom(r);
                },
              ),
          ],
        ),
      ),
    );
  }

  Future<void> _leaveRoom(ChatRoom r) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'الخروج من المحادثة',
      message: 'ستخرج من "${r.displayName(_chat.myUid ?? '')}" ولن تصلك '
          'رسائلها بعد الآن. يمكن للمشرف إعادتك لاحقاً.',
      confirmText: 'خروج',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await _chat.leaveRoom(widget.chatId);
      if (!mounted) return;
      Navigator.of(context).pop(); // نعود لقائمة المحادثات
      showAppSnackBar(context, 'تم الخروج من المحادثة');
    } catch (e) {
      if (mounted) {
        showAppSnackBar(context, 'تعذّر الخروج: $e', isError: true);
      }
    }
  }

  /// إخراج عضو من مجموعة مخصّصة — يجريه الخادم فيتحقق من الصلاحية
  Future<void> _removeMember(String uid, String name) async {
    final confirmed = await showConfirmDialog(
      context,
      title: 'إخراج عضو',
      message: 'سيخرج $name من المجموعة ولن تصله رسائلها.',
      confirmText: 'إخراج',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await _chat.removeRoomMember(widget.chatId, uid);
      if (mounted) showAppSnackBar(context, 'تم إخراج $name');
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر الإخراج: $e', isError: true);
    }
  }

  /// ضمّ أعضاء — من دليل المراسلة، والخادم يرفض من هو خارج نطاقك
  Future<void> _addMembers(ChatRoom r) async {
    List<Map<String, dynamic>> dir;
    try {
      dir = (await _chat.directory())
          .where((u) => !r.members.contains('${u['_id']}'))
          .toList();
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر جلب الأعضاء: $e', isError: true);
      return;
    }
    if (!mounted) return;
    if (dir.isEmpty) {
      showAppSnackBar(context, 'لا أحد يمكن ضمّه — الجميع أعضاء بالفعل');
      return;
    }

    final selected = <String>{};
    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (sheetCtx) => StatefulBuilder(
        builder: (ctx, setSheet) => SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Padding(
                padding: EdgeInsets.all(12),
                child: Text('ضمّ أعضاء',
                    style:
                        TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
              ),
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  children: dir.map((u) {
                    final id = '${u['_id']}';
                    return CheckboxListTile(
                      value: selected.contains(id),
                      title: Text('${u['name'] ?? ''}'),
                      onChanged: (v) => setSheet(() =>
                          v == true ? selected.add(id) : selected.remove(id)),
                    );
                  }).toList(),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(12),
                child: ElevatedButton(
                  onPressed: () => Navigator.pop(sheetCtx, true),
                  child: const Text('ضمّ المحدَّدين'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (ok != true || selected.isEmpty || !mounted) return;
    try {
      await _chat.addRoomMembers(widget.chatId, selected.toList());
      if (mounted) showAppSnackBar(context, 'تمت إضافة الأعضاء');
    } catch (e) {
      if (mounted) showAppSnackBar(context, 'تعذّر الضمّ: $e', isError: true);
    }
  }

  void _showMembers(ChatRoom r) {
    // منشئ المجموعة يضمّ ويُخرج بلا حاجة لصلاحية إشراف على الدار
    final canEdit = r.type == 'custom' && _isRoomAdmin;
    showModalBottomSheet(
      context: context,
      builder: (_) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
          if (canEdit)
            ListTile(
              leading: const Icon(Icons.person_add_alt,
                  color: AppTheme.primaryColor),
              title: const Text('ضمّ أعضاء'),
              onTap: () {
                Navigator.pop(context);
                _addMembers(r);
              },
            ),
          ...r.members.map((uid) {
            final muted = r.mutedMembers.contains(uid);
            return ListTile(
              leading: AppAvatar(name: r.memberNames[uid] ?? '', radius: 16),
              title: Text(r.memberNames[uid] ?? uid),
              // الكتم لمالك الدار وحده — كان الزر يظهر لكل عضو
              trailing: (uid == _chat.myUid || !_canModerate)
                  ? (muted
                      ? const Icon(Icons.volume_off,
                          size: 18, color: Colors.red)
                      : null)
                  : TextButton(
                      onPressed: () {
                        Navigator.pop(context);
                        _chat.toggleMute(widget.chatId, uid, !muted);
                      },
                      child: Text(muted ? 'إلغاء الكتم' : 'كتم',
                          style: TextStyle(
                              color: muted ? Colors.green : Colors.red)),
                    ),
              onLongPress: (canEdit && uid != _chat.myUid)
                  ? () {
                      Navigator.pop(context);
                      _removeMember(uid, r.memberNames[uid] ?? uid);
                    }
                  : null,
            );
          }),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: _searching
            ? TextField(
                autofocus: true,
                style: const TextStyle(color: Colors.white),
                decoration: const InputDecoration(
                    hintText: 'بحث في الرسائل',
                    hintStyle: TextStyle(color: Colors.white70),
                    border: InputBorder.none),
                onChanged: (v) => setState(() => _query = v.trim()),
              )
            : StreamBuilder<ChatRoom?>(
                stream: _chat.roomStream(widget.chatId),
                builder: (context, snap) {
                  _room = snap.data;
                  final r = _room;
                  // النقر على الهيدر يفتح تفاصيل المحادثة (كالواتساب)
                  return InkWell(
                    onTap: () => context.push('/chat-info/${widget.chatId}'),
                    child: Row(
                      children: [
                        CircleAvatar(
                          radius: 16,
                          backgroundColor: Colors.white24,
                          child: Icon(r?.icon ?? Icons.forum_outlined,
                              size: 18, color: Colors.white),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                r?.displayName(_chat.myUid ?? '') ?? 'محادثة',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(fontSize: 16),
                              ),
                              if (r != null && r.type != 'private')
                                Text(
                                  '${r.members.length} عضواً — اضغط للتفاصيل',
                                  style: const TextStyle(
                                      fontSize: 11, color: Colors.white70),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
        actions: [
          IconButton(
            icon: Icon(_searching ? Icons.close : Icons.search),
            onPressed: () => setState(() {
              _searching = !_searching;
              _query = '';
            }),
          ),
          // القائمة متاحة للجميع (خيارات الإدارة تظهر للمشرف فقط)
          IconButton(icon: const Icon(Icons.more_vert), onPressed: _roomMenu),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: StreamBuilder<List<ChatMessage>>(
              stream: _chat.messagesStream(widget.chatId),
              builder: (context, snap) {
                // بلا هذا الفرع كان فشل الصلاحيات يترك المؤشّر يدور للأبد
                // فتبدو المحادثة معطّلة بلا سبب ظاهر
                if (snap.hasError) {
                  return EmptyState(
                    icon: Icons.lock_outline,
                    message: 'تعذّر فتح هذه المحادثة\n'
                        'إن كنت من أعضاء الحلقة فأبلغ الشيخ لتحديثها\n'
                        '(${snap.error})',
                  );
                }
                if (!snap.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                var msgs = snap.data!;
                // إيصالات القراءة (بعد إطار البناء)
                WidgetsBinding.instance.addPostFrameCallback(
                    (_) => _chat.markRead(widget.chatId, msgs));
                if (_query.isNotEmpty) {
                  msgs = msgs
                      .where((m) => m.text.contains(_query))
                      .toList();
                }
                if (msgs.isEmpty) {
                  return const Center(child: Text('لا رسائل'));
                }
                return ListView.builder(
                  reverse: true,
                  padding: const EdgeInsets.all(12),
                  itemCount: msgs.length,
                  itemBuilder: (context, i) => _bubble(msgs[i]),
                );
              },
            ),
          ),
          _inputBar(),
        ],
      ),
    );
  }

  Widget _bubble(ChatMessage m) {
    final mine = m.senderId == _chat.myUid;
    final readByOther = m.readBy.length > 1;
    return GestureDetector(
      onLongPress: () => _messageActions(m),
      child: Align(
        alignment: mine ? Alignment.centerLeft : Alignment.centerRight,
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          constraints: BoxConstraints(
              maxWidth: MediaQuery.of(context).size.width * 0.72),
          decoration: BoxDecoration(
            color: mine ? AppTheme.primaryColor : Colors.white,
            borderRadius: BorderRadius.circular(16),
            border: mine
                ? null
                : Border.all(color: Colors.grey.withValues(alpha: 0.2)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (!mine && m.senderName.isNotEmpty)
                Text(m.senderName,
                    style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primaryColor)),
              _content(m, mine),
              const SizedBox(height: 2),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    '${m.createdAt != null ? '${m.createdAt!.hour.toString().padLeft(2, '0')}:${m.createdAt!.minute.toString().padLeft(2, '0')}' : ''}'
                    '${m.edited ? ' • مُعدّلة' : ''}',
                    style: TextStyle(
                        fontSize: 10,
                        color: mine ? Colors.white70 : Colors.grey),
                  ),
                  if (mine) ...[
                    const SizedBox(width: 4),
                    Icon(readByOther ? Icons.done_all : Icons.done,
                        size: 14,
                        color: readByOther ? Colors.lightBlueAccent : Colors.white70),
                  ],
                ],
              ),
              if (m.reactions.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Wrap(
                    spacing: 2,
                    children: m.reactions.values
                        .toSet()
                        .map((e) => Text(e, style: const TextStyle(fontSize: 14)))
                        .toList(),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _content(ChatMessage m, bool mine) {
    final textColor = mine ? Colors.white : Colors.black87;
    switch (m.type) {
      case 'image':
        return ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: Image.network(m.mediaUrl ?? '',
              width: 200, fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => const Icon(Icons.broken_image)),
        );
      case 'voice':
        return _VoicePlayer(url: m.mediaUrl ?? '', durationMs: m.durationMs, tint: textColor, player: _player);
      default:
        return Text(m.text, style: TextStyle(color: textColor, fontSize: 15));
    }
  }

  Widget _inputBar() {
    if (!_canSend) {
      return Container(
        padding: const EdgeInsets.all(14),
        color: Colors.grey[100],
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(Icons.lock_outline, size: 16, color: Colors.grey[600]),
            const SizedBox(width: 8),
            Text(
                _room?.mutedMembers.contains(_chat.myUid) == true
                    ? 'تم كتمك في هذه المحادثة'
                    : 'وضع الإعلانات فقط — لا يمكنك الإرسال',
                style: TextStyle(color: Colors.grey[600], fontSize: 13)),
          ],
        ),
      );
    }
    return SafeArea(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        color: Colors.white,
        child: Row(
          children: [
            IconButton(
                icon: const Icon(Icons.image_outlined), onPressed: _sendImage),
            IconButton(
              icon: Icon(_recording ? Icons.stop_circle : Icons.mic_none,
                  color: _recording ? Colors.red : null),
              onPressed: _toggleRecord,
            ),
            Expanded(
              child: TextField(
                controller: _textC,
                minLines: 1,
                maxLines: 4,
                decoration: InputDecoration(
                  hintText: _recording ? '...جارٍ التسجيل' : 'اكتب رسالة',
                  isDense: true,
                  filled: true,
                  fillColor: Colors.grey[100],
                  border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(24),
                      borderSide: BorderSide.none),
                ),
              ),
            ),
            IconButton(
              icon: const Icon(Icons.send, color: AppTheme.primaryColor),
              onPressed: _sendText,
            ),
          ],
        ),
      ),
    );
  }
}

/// مشغّل ملاحظة صوتية بسيط
class _VoicePlayer extends StatefulWidget {
  final String url;
  final int? durationMs;
  final Color tint;
  final AudioPlayer player;
  const _VoicePlayer(
      {required this.url,
      required this.durationMs,
      required this.tint,
      required this.player});

  @override
  State<_VoicePlayer> createState() => _VoicePlayerState();
}

class _VoicePlayerState extends State<_VoicePlayer> {
  bool _playing = false;

  Future<void> _toggle() async {
    if (_playing) {
      await widget.player.stop();
      setState(() => _playing = false);
    } else {
      await widget.player.play(UrlSource(widget.url));
      setState(() => _playing = true);
      widget.player.onPlayerComplete.first.then((_) {
        if (mounted) setState(() => _playing = false);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final secs = ((widget.durationMs ?? 0) / 1000).round();
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        IconButton(
          padding: EdgeInsets.zero,
          constraints: const BoxConstraints(),
          icon: Icon(_playing ? Icons.pause_circle : Icons.play_circle,
              color: widget.tint, size: 30),
          onPressed: _toggle,
        ),
        const SizedBox(width: 8),
        Icon(Icons.graphic_eq, color: widget.tint, size: 18),
        const SizedBox(width: 6),
        Text('${secs}ث', style: TextStyle(color: widget.tint, fontSize: 12)),
      ],
    );
  }
}
