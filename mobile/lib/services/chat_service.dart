import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_storage/firebase_storage.dart';

import '../models/chat_models.dart';
import 'api_service.dart';

/// خدمة المحادثات: توثيق Firebase عبر رمز مخصّص من Railway، ثم كل العمليات
/// على Firestore/Storage مباشرة (بلا حِمل على الخادم الرئيسي).
class ChatService {
  ChatService._();
  static final ChatService instance = ChatService._();

  final _api = ApiService();
  final _db = FirebaseFirestore.instance;
  final _auth = FirebaseAuth.instance;

  String? myUid;
  String? myName;
  String? myAvatar;
  String? instituteId;
  String? role;
  List<String> myGroupIds = const [];
  bool _ready = false;

  /// آخر سبب فشل للتهيئة (للتشخيص في الواجهة)
  String? initError;

  bool get isReady => _ready;
  bool get isManager => role == 'admin' || role == 'super_admin';

  /// مالك الدار (منشئها)
  bool get isOwner => role == 'super_admin';

  /// من ينشئ محادثة جماعية: المدير والمشرف والشيخ.
  /// (المحادثة الثنائية متاحة لكل الأعضاء بلا قيد)
  bool get canCreateGroup => isManager || role == 'teacher';

  /// من يكتم أو يطرد أو يضيف عضواً في غرفة بعينها:
  ///  - المالك والمشرف: في كل الغرف
  ///  - الشيخ: في غرف حلقاته هو فقط
  /// قواعد Firestore تفرض الشيء نفسه، فإخفاء الأزرار وحده ليس حماية.
  bool canModerate(ChatRoom? room) {
    if (isManager) return true;
    if (role != 'teacher' || room == null) return false;
    return room.type == 'circle' &&
        room.groupId != null &&
        myGroupIds.contains(room.groupId);
  }

  CollectionReference<Map<String, dynamic>> get _chats => _db.collection('chats');

  /// تهيئة: جلب رمز مخصّص من الخادم وتسجيل الدخول في Firebase
  Future<bool> init() async {
    if (_ready) return true;
    initError = null;
    // 1) جلب الرمز المخصّص من الخادم (يتطلب FIREBASE_SERVICE_ACCOUNT_JSON على Railway)
    Map<String, dynamic> res;
    try {
      res = await _api.post('/chat/token', {}, requiresAuth: true);
    } catch (e) {
      initError = 'تعذّر إصدار رمز المحادثات من الخادم: '
          'تأكّد من ضبط FIREBASE_SERVICE_ACCOUNT_JSON على Railway.';
      return false;
    }
    if (res['success'] != true) {
      initError = (res['message']?.toString().isNotEmpty == true)
          ? res['message'].toString()
          : 'خدمة المحادثات غير مُهيّأة على الخادم.';
      return false;
    }
    // 2) تسجيل الدخول في Firebase بالرمز المخصّص (يتطلب تفعيل Authentication + Firestore)
    try {
      final d = res['data'];
      await _auth.signInWithCustomToken(d['token']);
      myUid = d['uid'];
      myName = d['name'];
      myAvatar = d['avatar'];
      instituteId = d['institute'];
      role = d['role'];
      myGroupIds = List<String>.from(d['groupIds'] ?? const []);
      _ready = true;
      // نبضة حضور (لا نُعطّل التهيئة إن فشلت)
      touchPresence();
      return true;
    } catch (e) {
      initError = 'فشل تسجيل الدخول في Firebase: تأكّد من تفعيل '
          'Authentication و Firestore ونشر قواعد الأمان في مشروع Firebase.';
      return false;
    }
  }

  // ===== قراءة الغرف والرسائل =====

  /// غرف المستخدم. لا نستخدم orderBy مع arrayContains لأن الجمع بينهما
  /// يتطلب فهرساً مركّباً في Firestore — وبدونه يفشل الاستعلام فتبدو
  /// القائمة فارغة. نرتّب محلياً بدل ذلك (عدد الغرف محدود).
  Stream<List<ChatRoom>> myRoomsStream() {
    return _chats
        .where('members', arrayContains: myUid)
        .snapshots()
        .map((s) {
      final rooms = s.docs.map((d) => ChatRoom.fromDoc(d)).toList();
      rooms.sort((a, b) {
        final at = a.lastMessageAt;
        final bt = b.lastMessageAt;
        if (at == null && bt == null) return 0;
        if (at == null) return 1; // بلا رسائل → أسفل القائمة
        if (bt == null) return -1;
        return bt.compareTo(at); // الأحدث أولاً
      });
      return rooms;
    });
  }

  Stream<ChatRoom?> roomStream(String chatId) {
    return _chats.doc(chatId).snapshots().map(
        (d) => d.exists ? ChatRoom.fromDoc(d) : null);
  }

  Stream<List<ChatMessage>> messagesStream(String chatId) {
    return _chats
        .doc(chatId)
        .collection('messages')
        .orderBy('createdAt', descending: true)
        .limit(200)
        .snapshots()
        .map((s) => s.docs.map((d) => ChatMessage.fromDoc(d)).toList());
  }

  // ===== إرسال الرسائل =====

  Future<void> sendText(String chatId, String text, {ChatRoom? room}) async {
    final t = text.trim();
    if (t.isEmpty) return;
    await _appendMessage(chatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': t,
      'type': 'text',
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
    }, preview: t, room: room);
  }

  Future<void> sendImage(String chatId, File file, {ChatRoom? room}) async {
    final url = await _upload(chatId, file, 'images', 'jpg');
    await _appendMessage(chatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': '',
      'type': 'image',
      'mediaUrl': url,
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
    }, preview: '📷 صورة', room: room);
  }

  Future<void> sendVoice(String chatId, File file, int durationMs,
      {ChatRoom? room}) async {
    final url = await _upload(chatId, file, 'voice', 'm4a');
    await _appendMessage(chatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': '',
      'type': 'voice',
      'mediaUrl': url,
      'durationMs': durationMs,
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
    }, preview: '🎙️ ملاحظة صوتية', room: room);
  }

  /// إشعار Push لبقية أعضاء الغرفة عبر Railway (خفيف، بلا تخزين)
  Future<void> _notifyRoom(ChatRoom room, String preview) async {
    try {
      final recipients =
          room.members.where((m) => m != myUid).toList();
      if (recipients.isEmpty) return;
      final isPrivate = room.type == 'private';
      await _api.post('/chat/notify', {
        'chatId': room.id,
        'recipientIds': recipients,
        'title': isPrivate ? (myName ?? 'رسالة') : room.name,
        'body': isPrivate ? preview : '${myName ?? ''}: $preview',
      }, requiresAuth: true);
    } catch (_) {}
  }

  Future<String> _upload(
      String chatId, File file, String folder, String ext) async {
    final ref = FirebaseStorage.instance.ref(
        'chats/$chatId/$folder/${DateTime.now().millisecondsSinceEpoch}.$ext');
    await ref.putFile(file);
    return ref.getDownloadURL();
  }

  Future<void> _appendMessage(String chatId, Map<String, dynamic> data,
      {required String preview, ChatRoom? room}) async {
    final batch = _db.batch();
    final msgRef = _chats.doc(chatId).collection('messages').doc();
    batch.set(msgRef, data);
    batch.update(_chats.doc(chatId), {
      'lastMessage': preview,
      'lastMessageAt': FieldValue.serverTimestamp(),
    });
    await batch.commit();
    if (room != null) _notifyRoom(room, preview);
  }

  // ===== تفاعلات وإيصالات القراءة =====

  Future<void> toggleReaction(String chatId, String msgId, String emoji) async {
    final ref = _chats.doc(chatId).collection('messages').doc(msgId);
    final snap = await ref.get();
    final reactions =
        Map<String, dynamic>.from((snap.data()?['reactions']) ?? {});
    if (reactions[myUid] == emoji) {
      reactions.remove(myUid);
    } else {
      reactions[myUid!] = emoji;
    }
    await ref.update({'reactions': reactions});
  }

  Future<void> markRead(String chatId, List<ChatMessage> messages) async {
    // إيصال القراءة على الغرفة (خفيف) + آخر رسالة غير مقروءة للطرف
    await _chats.doc(chatId).update({
      'lastReadAt': {myUid!: FieldValue.serverTimestamp()},
    }).catchError((_) {});
    // نضيف uid لأحدث رسالة لم يقرأها (لإيصالات القراءة على مستوى الرسالة)
    final unread = messages
        .where((m) => m.senderId != myUid && !m.readBy.contains(myUid))
        .take(20);
    for (final m in unread) {
      await _chats
          .doc(chatId)
          .collection('messages')
          .doc(m.id)
          .update({'readBy': FieldValue.arrayUnion([myUid])}).catchError((_) {});
    }
  }

  // ===== إنشاء/جلب الغرف =====

  /// محادثة خاصة ثنائية (معرّف ثابت من ترتيب المعرّفين)
  Future<String> openPrivate(String otherUid, String otherName) async {
    final ids = [myUid!, otherUid]..sort();
    final id = 'dm_${ids[0]}_${ids[1]}';
    final ref = _chats.doc(id);

    // قد تُرفض قراءة وثيقة معدومة على قواعد قديمة، وغيابها هو بالضبط ما
    // نتحقّق منه — فنعامل تعذّر القراءة معاملة «غير موجودة» ونحاول الإنشاء
    bool exists;
    try {
      exists = (await ref.get()).exists;
    } catch (_) {
      exists = false;
    }
    if (exists) return id;

    try {
      await ref.set({
        'type': 'private',
        'name': '',
        'instituteId': instituteId,
        'members': ids,
        'memberNames': {myUid!: myName ?? '', otherUid: otherName},
        'admins': ids,
        'mutedMembers': [],
        'readOnly': false,
        'lastMessage': null,
        'lastMessageAt': FieldValue.serverTimestamp(),
      });
    } on FirebaseException catch (e) {
      // رفض الإنشاء لأن الغرفة موجودة فعلاً (قراءتها هي التي تعذّرت):
      // المعرّف ثابت ونحن طرف فيه، فنفتحها وتتكفّل الشاشة بعرض حالتها
      if (e.code != 'permission-denied') rethrow;
    }
    return id;
  }

  /// ضمان وجود المحادثة العامة للدار (كل الأعضاء) — يستدعيها المدير.
  /// تُنشأ بوضع «إعلانات فقط»: يكتب فيها المدير والمشرف والشيخ، والطلاب
  /// يقرأون — فلا تتحوّل محادثة الدار كلها إلى مساحة مفتوحة للطلاب.
  /// (يستطيع مالك الدار تعطيل هذا الوضع من قائمة الغرفة)
  Future<String> ensureGeneralRoom(Map<String, String> allMembers) async {
    final id = 'general_$instituteId';
    return _ensureRoom(
      id,
      base: {
        'type': 'general',
        'name': 'محادثة الدار العامة',
        'instituteId': instituteId,
        'readOnly': true,
      },
      members: allMembers,
    );
  }

  /// ضمان وجود محادثة حلقة (الشيخ + طلابها) — يستدعيها الشيخ/المدير
  Future<String> ensureCircleRoom(
      String groupId, String groupName, Map<String, String> members) async {
    return _ensureRoom(
      'circle_$groupId',
      base: {
        'type': 'circle',
        'name': 'حلقة $groupName',
        'instituteId': instituteId,
        'groupId': groupId,
        'readOnly': false,
      },
      members: Map<String, String>.from(members),
    );
  }

  /// تهيئة غرفة الحلقة على الخادم قبل فتحها.
  ///
  /// الطالب لا يملك صلاحية إنشاء مجموعة في Firestore، فلو لم تكن الغرفة
  /// موجودة (حلقة قديمة، أو مزامنة تعثّرت) رأى محادثة فارغة بلا اسم.
  /// الخادم يُنشئها بصلاحيات الإدارة ويضبط أعضاءها من قاعدة البيانات.
  /// «أفضل جهد»: إن تعذّر، نُعيد المعرّف المعتاد ولا نمنع فتح الشاشة.
  Future<String> openCircleRoom(String groupId) async {
    try {
      final res = await _api.post(
          '/chat/rooms/circle/$groupId', {}, requiresAuth: true);
      final id = res['data']?['chatId'];
      if (id is String && id.isNotEmpty) return id;
    } catch (_) {
      // نتجاهل: المعرّف مشتقّ من معرّف الحلقة على أي حال
    }
    return 'circle_$groupId';
  }

  /// إنشاء غرفة تلقائية أو تحديث أعضائها.
  /// عند التحديث **نضيف فقط** ولا نحذف أحداً: قواعد Firestore تمنع إخراج
  /// عضو إلا لمالك الدار، فالاستبدال الكامل كان يفشل عند المشرف والشيخ.
  Future<String> _ensureRoom(
    String id, {
    required Map<String, dynamic> base,
    required Map<String, String> members,
  }) async {
    final ref = _chats.doc(id);
    final snap = await ref.get();
    members[myUid!] = myName ?? '';

    if (!snap.exists) {
      await ref.set({
        ...base,
        'members': members.keys.toList(),
        'memberNames': members,
        'admins': [myUid],
        'mutedMembers': <String>[],
        'lastMessage': null,
        'lastMessageAt': FieldValue.serverTimestamp(),
      });
      return id;
    }

    final data = snap.data() ?? const {};
    final existing = List<String>.from(data['members'] ?? const []);
    final names = <String, String>{
      ...((data['memberNames'] ?? const {}) as Map)
          .map((k, v) => MapEntry(k.toString(), (v ?? '').toString())),
      ...members,
    };
    final merged = {...existing, ...members.keys}.toList();
    // لا عضو جديد → لا كتابة (نتفادى رفضاً بلا داعٍ من قواعد الأمان)
    if (merged.length == existing.length) return id;
    await ref.update({'members': merged, 'memberNames': names});
    return id;
  }

  /// إنشاء مجموعة مخصّصة (المدير/المشرف/الشيخ — تفرضه قواعد Firestore أيضاً)
  Future<String> createCustomGroup(
      String name, Map<String, String> members) async {
    members[myUid!] = myName ?? '';
    final ref = await _chats.add({
      'type': 'custom',
      'name': name,
      'instituteId': instituteId,
      'members': members.keys.toList(),
      'memberNames': members,
      'admins': [myUid],
      'createdBy': myUid,
      'mutedMembers': <String>[],
      'readOnly': false,
      'lastMessage': null,
      'lastMessageAt': FieldValue.serverTimestamp(),
    });
    return ref.id;
  }

  /// جهات المراسلة المسموحة — يحسبها الخادم حسب الدور والحلقة:
  /// الطالب يرى أعضاء حلقته فقط، والشيخ طلاب حلقاته، والمدير الجميع.
  Future<List<Map<String, dynamic>>> directory() async {
    final res = await _api.get('/chat/directory', requiresAuth: true);
    if (res['success'] != true) return const [];
    return List<Map<String, dynamic>>.from(res['data'] ?? const []);
  }

  // ===== إدارة الغرفة (المشرف/مالك الغرفة) =====

  Future<void> setReadOnly(String chatId, bool value) =>
      _chats.doc(chatId).update({'readOnly': value});

  Future<void> toggleMute(String chatId, String uid, bool mute) =>
      _chats.doc(chatId).update({
        'mutedMembers':
            mute ? FieldValue.arrayUnion([uid]) : FieldValue.arrayRemove([uid])
      });

  // ===== حالة الاتصال (Presence) =====

  CollectionReference<Map<String, dynamic>> get _presence =>
      _db.collection('presence');

  /// تسجيل نبضة حضور للمستخدم الحالي (تُستدعى عند الإقلاع وعند فتح المحادثات)
  Future<void> touchPresence({bool online = true}) async {
    final uid = myUid;
    if (uid == null) return;
    try {
      await _presence.doc(uid).set({
        'online': online,
        'lastSeen': FieldValue.serverTimestamp(),
        'instituteId': instituteId,
      }, SetOptions(merge: true));
    } catch (_) {}
  }

  /// حالة حضور مجموعة أعضاء — تُعيد uid -> {online, lastSeen}
  Stream<Map<String, PresenceInfo>> presenceStream(List<String> uids) {
    if (uids.isEmpty) return Stream.value(const {});
    // whereIn محدود بـ 30 عنصراً في Firestore، فنكتفي بأول 30 عضواً
    final slice = uids.length > 30 ? uids.sublist(0, 30) : uids;
    return _presence
        .where(FieldPath.documentId, whereIn: slice)
        .snapshots()
        .map((s) => {
              for (final d in s.docs)
                d.id: PresenceInfo.fromMap(d.data()),
            });
  }

  /// طرد عضو من المجموعة (المشرف فقط — تفرضه قواعد Firestore)
  Future<void> removeMember(String chatId, String uid) =>
      _chats.doc(chatId).update({
        'members': FieldValue.arrayRemove([uid]),
        'admins': FieldValue.arrayRemove([uid]),
        'mutedMembers': FieldValue.arrayRemove([uid]),
      });

  /// حذف المجموعة نهائياً مع رسائلها (المشرف فقط).
  /// نحذف الرسائل على دفعات لأن Firestore لا يحذف المجموعات الفرعية تلقائياً.
  Future<void> deleteRoom(String chatId) async {
    final msgs = _chats.doc(chatId).collection('messages');
    while (true) {
      final snap = await msgs.limit(300).get();
      if (snap.docs.isEmpty) break;
      final batch = _db.batch();
      for (final d in snap.docs) {
        batch.delete(d.reference);
      }
      await batch.commit();
      if (snap.docs.length < 300) break;
    }
    await _chats.doc(chatId).delete();
  }

  /// تحديث وصف المجموعة (المشرف فقط)
  Future<void> setDescription(String chatId, String description) =>
      _chats.doc(chatId).update({'description': description});

  /// خروج المستخدم من محادثة جماعية: يزيل نفسه من الأعضاء (ومن المشرفين).
  /// قواعد Firestore تسمح بإزالة النفس فقط — لا يمكن إخراج غيرك بهذا المسار.
  Future<void> leaveRoom(String chatId) async {
    final uid = myUid;
    if (uid == null) return;
    await _chats.doc(chatId).update({
      'members': FieldValue.arrayRemove([uid]),
      'admins': FieldValue.arrayRemove([uid]),
    });
  }

  Future<void> deleteMessage(String chatId, String msgId) =>
      _chats.doc(chatId).collection('messages').doc(msgId).delete();

  /// تعديل نص رسالة (المُرسِل فقط)
  Future<void> editMessage(String chatId, String msgId, String text) =>
      _chats
          .doc(chatId)
          .collection('messages')
          .doc(msgId)
          .update({'text': text.trim(), 'edited': true});

  /// عدد الغرف ذات رسائل غير مقروءة (لشارة الشريط)
  Stream<int> unreadCountStream() {
    if (!_ready || myUid == null) return Stream.value(0);
    return myRoomsStream()
        .map((rooms) => rooms.where((r) => r.hasUnread(myUid!)).length);
  }
}
