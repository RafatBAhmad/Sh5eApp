import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';

import 'dart:convert';

import '../models/chat_models.dart';
// عددُ أعمدة الموجة — يُقرأ من موضع تعريفه لا يُنسَخ رقماً هاهنا
import '../widgets/voice_wave.dart' show kWaveBars;
import '../utils/exceptions.dart';
import 'api_service.dart';
import 'chat_notifications.dart';
import 'secure_storage_service.dart';

/// خطأ رفع وسائط بصيغة مفهومة — تُعرض نصّاً للمستخدم كما هي
class ChatMediaException implements Exception {
  final String message;
  const ChatMediaException(this.message);
  @override
  String toString() => message;
}

/// خدمة المحادثات: توثيق Firebase عبر رمز مخصّص من Railway، والرسائل على
/// Firestore مباشرة. أمّا الوسائط فتُرفع إلى خادم الدار وتُخدَم منه —
/// Firebase Storage يشترط خطة Blaze على المشاريع الحديثة.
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

  /// إنهاء جلسة المحادثات — تُستدعى عند تبديل الملف وعند الخروج.
  ///
  /// الخدمة مفردة و`_ready` لم يكن يُعاد ضبطه أبداً، فبعد التبديل كانت
  /// `init()` تعود فوراً وتبقى **هوية Firebase للملف السابق**: يرى الملف
  /// الجديد غرف السابق (ومنها مجموعات الإدارة والمشايخ) ويكتب فيها باسمه.
  /// القواعد كانت سليمة — الهوية هي التي لم تتبدّل.
  Future<void> reset() async {
    // ما وُسم مقروءاً ولم يبلغ الخادمَ: تُبذَل له محاولةٌ أخيرة والجلسةُ
    // قائمة، ثم يُنسى — فهو نيّةُ الذاهب لا نيّةُ الداخل بعده
    await flushPendingReads();
    await ChatNotifications.forgetPendingReads();
    _ready = false;
    myUid = null;
    myName = null;
    myAvatar = null;
    instituteId = null;
    role = null;
    myGroupIds = const [];
    initError = null;
    _hidden = {};
    _hiddenLoaded = false;
    _avatars = {};
    _roomImages = {};
    _imagesLoaded = false;
    // الحظر يخصّ الملف الشخصي، وتبديل الملفات يمرّ من هنا — فلو بقيت
    // القائمة لأخفت عن الملف الجديد رسائلَ من لم يحظرهم
    blockedUids.clear();
    try {
      await _auth.signOut();
    } catch (_) {}
  }

  // ===== صور الأعضاء والمجموعات =====
  //
  // لا تُخزَّن الصور في وثائق Firestore: صورة واحدة بصيغة Data URI تقارب
  // مئات الكيلوبايتات، ووثيقة الغرفة تُبثّ كاملةً إلى كل عضو مع كل رسالة
  // جديدة — فتتضخّم كلفة المحادثة وبطؤها بلا داعٍ. نجلبها من الخادم مرةً
  // واحدة لكل جلسة ونحتفظ بها في الذاكرة.
  Map<String, String> _avatars = {};
  Map<String, String> _roomImages = {};
  bool _imagesLoaded = false;

  /// جلب صور الأعضاء وصور المجموعات مرّة واحدة لكل جلسة.
  /// أخطاؤها تُتجاهل — الصورة تحسين لا شرط لعمل المحادثات.
  Future<void> loadImages() async {
    if (_imagesLoaded) return;
    _imagesLoaded = true;
    try {
      final list = await directory();
      final avatars = <String, String>{};
      for (final u in list) {
        final a = u['avatar'];
        if (a is String && a.isNotEmpty) avatars['${u['_id']}'] = a;
      }
      if (myUid != null && (myAvatar?.isNotEmpty ?? false)) {
        avatars[myUid!] = myAvatar!;
      }
      _avatars = avatars;

      final res = await _api.get('/chat/room-images', requiresAuth: true);
      if (res['success'] == true && res['data'] is Map) {
        _roomImages = (res['data'] as Map).map(
            (k, v) => MapEntry(k.toString(), (v ?? '').toString()))
          ..removeWhere((_, v) => v.isEmpty);
      }
    } catch (_) {
      _imagesLoaded = false; // نسمح بمحاولة لاحقة
    }
  }

  /// صورة عضو إن عُرفت (Data URI)
  String? avatarOf(String? uid) {
    if (uid == null || uid.isEmpty) return null;
    if (uid == myUid) return myAvatar;
    return _avatars[uid];
  }

  /// صورة المحادثة: صورة الطرف الآخر في الثنائية، وصورة الحلقة/الدار
  /// من الخادم، وصورة المجموعة المخصّصة من وثيقتها (يضبطها منشئها).
  String? roomImage(ChatRoom r) {
    if (r.type == 'private') return avatarOf(r.otherMember(myUid ?? ''));
    return _roomImages[r.id] ?? r.image;
  }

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
      // قائمة المخفيّة تلزم الشارة أيضاً، لا قائمة المحادثات وحدها
      loadHidden();
      // قائمة المحظورين قبل أول رسمٍ للرسائل، وإلا ظهرت رسائلهم لحظةً
      loadBlocked();
      // نبضة حضور (لا نُعطّل التهيئة إن فشلت)
      touchPresence();
      // ووعدُ «تمييز كمقروءة» يُوفى الآن: ضُغط الزرُّ والتطبيقُ مغلق،
      // فقُيّدت النيّةُ على القرص لأنّ تلك العزلة بلا جلسةٍ ولا Firebase
      flushPendingReads();
      return true;
    } catch (e) {
      initError = 'فشل تسجيل الدخول في Firebase: تأكّد من تفعيل '
          'Authentication و Firestore ونشر قواعد الأمان في مشروع Firebase.';
      return false;
    }
  }

  // ===== إخفاء محادثة من القائمة =====
  //
  // إخفاء يخصّ الجهاز والمستخدم وحده — لا يُخرجه من الغرفة ولا يمسّ غيره.
  // نحفظ لحظة الإخفاء، فإن جاءت رسالة بعدها عادت المحادثة للظهور وحدها.
  Map<String, DateTime> _hidden = {};
  bool _hiddenLoaded = false;

  String get _hiddenKey => 'hidden_chats_${myUid ?? ''}';

  Future<void> loadHidden() async {
    if (_hiddenLoaded) return;
    _hiddenLoaded = true;
    final raw = await SecureStorageService().readValue(_hiddenKey);
    if (raw == null || raw.isEmpty) return;
    try {
      final map = jsonDecode(raw) as Map<String, dynamic>;
      _hidden = map.map((k, v) => MapEntry(k, DateTime.parse('$v')));
    } catch (_) {
      _hidden = {};
    }
  }

  Future<void> _saveHidden() => SecureStorageService().writeValue(
        _hiddenKey,
        jsonEncode(_hidden.map((k, v) => MapEntry(k, v.toIso8601String()))),
      );

  /// إخفاء محادثة حتى تصل رسالة جديدة
  Future<void> hideRoom(String chatId) async {
    _hidden[chatId] = DateTime.now();
    await _saveHidden();
  }

  /// إعادة إظهارها يدوياً
  Future<void> unhideRoom(String chatId) async {
    _hidden.remove(chatId);
    await _saveHidden();
  }

  /// هل تُخفى هذه الغرفة الآن؟ تعود للظهور إن وصلت رسالة بعد لحظة الإخفاء.
  bool isHidden(ChatRoom room) {
    final at = _hidden[room.id];
    if (at == null) return false;
    final last = room.lastMessageAt;
    if (last != null && last.isAfter(at)) {
      // وصلت رسالة جديدة — نرفع الإخفاء نهائياً
      _hidden.remove(room.id);
      _saveHidden();
      return false;
    }
    return true;
  }

  int get hiddenCount => _hidden.length;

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

  /// إرسال نصّ، مع إمكان الردّ على رسالة والإشارة إلى أعضاء بـ@
  Future<void> sendText(
    String chatId,
    String text, {
    ChatRoom? room,
    ChatMessage? replyTo,
    List<String> mentions = const [],
  }) async {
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
      if (mentions.isNotEmpty) 'mentions': mentions,
      ..._replyFields(replyTo),
    }, preview: t, room: room);
  }

  /// مقتطف الرسالة المردود عليها يُحفظ مع الردّ، فلا نجلبها كلما عُرضت
  Map<String, dynamic> _replyFields(ChatMessage? replyTo) => replyTo == null
      ? const {}
      : {
          'replyToId': replyTo.id,
          'replyToName': replyTo.senderName,
          'replyToText': _preview(replyTo),
          'replyToType': replyTo.type,
          // الرابط مع المقتطف: بدونه يُعرض «صورة» بلا صورة، ولا يعرف
          // الرادّ أيَّ صورةٍ رُدّ عليها بين عشرٍ في الغرفة
          if (replyTo.mediaUrl != null) 'replyToMediaUrl': replyTo.mediaUrl,
        };

  /// مقتطف قصير يمثّل رسالة (للردّ وللسطر الأخير في القائمة)
  String _preview(ChatMessage m) {
    switch (m.type) {
      case 'image':
        return '📷 صورة';
      case 'voice':
        return '🎙️ ملاحظة صوتية';
      case 'sticker':
        return '🌟 ملصق';
      case 'poll':
        return '📊 ${m.pollQuestion ?? 'استفتاء'}';
      default:
        return m.text.length > 80 ? '${m.text.substring(0, 80)}…' : m.text;
    }
  }

  /// إرسال استفتاء — سؤال وخيارات، والأصوات تُجمع في الرسالة نفسها
  Future<void> sendPoll(
      String chatId, String question, List<String> options,
      {ChatRoom? room, ChatMessage? replyTo, bool multi = false}) async {
    final q = question.trim();
    final opts = options
        .map((o) => o.trim())
        .where((o) => o.isNotEmpty)
        .take(10)
        .toList();
    if (q.isEmpty || opts.length < 2) {
      throw Exception('يلزم سؤال وخياران على الأقل');
    }
    await _appendMessage(chatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': '',
      'type': 'poll',
      'pollQuestion': q,
      'pollOptions': opts,
      'pollVotes': <String, dynamic>{},
      'pollMulti': multi,
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
      ..._replyFields(replyTo),
    }, preview: '📊 $q', room: room);
  }

  /// التصويت في استفتاء — كبسة على الخيار نفسه تسحب الصوت.
  /// نكتب مفتاح المستخدم وحده (لا الخريطة كاملةً) لأن القواعد تمنع المساس
  /// بأصوات غيره، ولئلا يُمحى صوتٌ وصل بيننا وبين القراءة.
  /// تصويت: يُضيف الخيار أو يسحبه.
  ///
  /// الصوت قائمةٌ دائماً — والمفرد قائمةٌ من واحد يحلّ محلّ سابقه. ونكتب
  /// مفتاح المستخدم وحده لا الخريطة كاملةً، فقواعد Firestore تمنع المساس
  /// بأصوات غيره أصلاً.
  Future<void> votePoll(String chatId, String msgId, int option) async {
    final uid = myUid;
    if (uid == null) return;
    final ref = _chats.doc(chatId).collection('messages').doc(msgId);

    // في معاملة: القراءة والكتابة معاً. ضغطتان متتاليتان على خيارين قبل
    // اكتمال الأولى كانتا تُسقطان إحداهما — وهو أظهر في الاختيار المتعدد
    await _db.runTransaction((tx) async {
      final snap = await tx.get(ref);
      final data = snap.data() ?? const <String, dynamic>{};
      final multi = data['pollMulti'] == true;

      final raw = (data['pollVotes'] ?? const {}) as Map;
      final mine = ChatMessage.choicesOf(raw[uid]);

      final List<int> next;
      if (multi) {
        next = mine.contains(option)
            ? (mine.where((o) => o != option).toList())
            : ([...mine, option]..sort());
      } else {
        next = mine.contains(option) ? const [] : [option];
      }

      tx.update(ref, {
        'pollVotes.$uid': next.isEmpty ? FieldValue.delete() : next,
      });
    });
  }

  // ===== «يكتب الآن» =====

  /// يُعلن أن صاحب الجهاز يكتب في هذه الغرفة (أو يمحو الإعلان).
  ///
  /// كتابةٌ خفيفة على وثيقة الغرفة بمفتاح المستخدم وحده. وتُبتلع أخطاؤها:
  /// مؤشّرٌ تجميلي لا يصحّ أن يُفشل الكتابة نفسها — ولا أن يُزعج من لم
  /// تُنشَر عنده قواعد Firestore الجديدة بعد.
  Future<void> setTyping(String chatId, bool typing) async {
    final uid = myUid;
    if (uid == null) return;
    try {
      await _chats.doc(chatId).update({
        'typing.$uid':
            typing ? FieldValue.serverTimestamp() : FieldValue.delete(),
      });
    } catch (_) {}
  }

  Future<void> sendImage(String chatId, File file,
      {ChatRoom? room, ChatMessage? replyTo}) async {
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
      ..._replyFields(replyTo),
    }, preview: '📷 صورة', room: room);
  }

  /// إرسال ملصق — يُرفع كما تُرفع الصورة، فيراه بقية الأعضاء وإن لم
  /// يكن الملصق في لوحاتهم. نحفظ الامتداد كما هو كي تبقى الحركة في
  /// الملصق المتحرك (webp).
  Future<void> sendSticker(String chatId, File file,
      {ChatRoom? room, ChatMessage? replyTo}) async {
    final dot = file.path.lastIndexOf('.');
    final ext = dot < 0 ? 'webp' : file.path.substring(dot + 1).toLowerCase();
    final url = await _upload(chatId, file, 'stickers', ext);
    await _appendMessage(chatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': '',
      'type': 'sticker',
      'mediaUrl': url,
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
      ..._replyFields(replyTo),
    }, preview: '🌟 ملصق', room: room);
  }

  /// تحويل رسالة إلى محادثة أخرى.
  ///
  /// الوسيطة لا تُرفع من جديد: الرابط حاملٌ لمفتاحه، فمن وصله فتحه —
  /// فنُعيد استعماله ولا نُضاعف ما في القاعدة. والاستفتاء لا يُحوَّل:
  /// أصواته معلَّقة برسالته، ونسخُه يُنشئ استفتاءً بلا أصوات يُظنّ أنه هو.
  Future<void> forwardMessage(ChatMessage m, String toChatId,
      {ChatRoom? room}) async {
    if (m.type == 'poll') {
      throw const ChatMediaException('لا يمكن تحويل الاستفتاء');
    }
    const previews = {
      'image': '📷 صورة',
      'video': '🎬 فيديو',
      'voice': '🎙️ ملاحظة صوتية',
      'sticker': '🌟 ملصق',
    };
    await _appendMessage(toChatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': m.text,
      'type': m.type,
      if (m.mediaUrl != null) 'mediaUrl': m.mediaUrl,
      if (m.durationMs != null) 'durationMs': m.durationMs,
      // تُعلَّم محوَّلة إن كان أصلها لغيري: العلامة تنبيهٌ إلى أن النصّ
      // ليس كلام من ظهر اسمه عليها. أما كلامي أنا أنقله إلى محادثةٍ
      // أخرى فهو كلامي، ووسمُه «محوَّلة» يوهم أنه لغيري.
      // أو كانت محوَّلةً إليّ أصلاً: تحويلُ المحوَّلة لا يجعلها كلامي
      if (m.senderId != myUid || m.forwarded) 'forwarded': true,
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
    }, preview: previews[m.type] ?? m.text, room: room);
  }

  /// إرسال مقطع فيديو. الامتداد كما هو: mov من آيفون وmp4 من أندرويد،
  /// وتحويلهما يحتاج ffmpeg وهو ثقيل — والمشغّل يقرأ الاثنين.
  // بلا durationMs: المدّة تُقرأ من المشغّل عند التهيئة، ولا سبيل إلى
  // معرفتها هنا بلا حزمةٍ تفكّ ترميز المقطع
  Future<void> sendVideo(String chatId, File file,
      {ChatRoom? room, ChatMessage? replyTo}) async {
    final dot = file.path.lastIndexOf('.');
    final ext = dot < 0 ? 'mp4' : file.path.substring(dot + 1).toLowerCase();
    final url = await _upload(chatId, file, 'videos', ext);
    await _appendMessage(chatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': '',
      'type': 'video',
      'mediaUrl': url,
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
      ..._replyFields(replyTo),
    }, preview: '🎬 فيديو', room: room);
  }

  /// و[waveform] أعمدةُ الصوت كما التُقطت عند التسجيل (٠–١٠٠).
  ///
  /// تُرسَل مع الرسالة لأنّ اشتقاقها عند العرض يقتضي فكَّ ترميز الصوت في
  /// كلّ هاتفٍ يفتح المحادثة. وأربعون عدداً صغيراً ثمنٌ زهيدٌ لذلك.
  Future<void> sendVoice(String chatId, File file, int durationMs,
      {ChatRoom? room, ChatMessage? replyTo, List<int> waveform = const []}) async {
    final url = await _upload(chatId, file, 'voice', 'm4a');
    await _appendMessage(chatId, {
      'senderId': myUid,
      'senderName': myName,
      'text': '',
      'type': 'voice',
      'mediaUrl': url,
      'durationMs': durationMs,
      // ويُقوَّم عند الحدّ لا عند القارئ وحده: القراءةُ في
      // `ChatMessage.fromMap` تُقيّد كلَّ قيمةٍ بـ`clamp(0, 100)`، فيُقيَّد
      // المكتوبُ مثلَه. والمستدعي اليومَ واحدٌ يضمن ذلك، ولكنّ الحدَّ
      // يُحرَس بما فيه لا بمن يقف عليه اليوم
      if (waveform.isNotEmpty)
        'waveform': waveform
            .take(kWaveBars)
            .map((v) => v.clamp(0, 100))
            .toList(),
      'createdAt': FieldValue.serverTimestamp(),
      'readBy': [myUid],
      'reactions': {},
      ..._replyFields(replyTo),
    }, preview: '🎙️ ملاحظة صوتية', room: room);
  }

  /// إشعار Push لبقية أعضاء الغرفة عبر Railway (خفيف، بلا تخزين)
  Future<void> _notifyRoom(ChatRoom room, String preview) async {
    try {
      final recipients =
          room.members.where((m) => m != myUid).toList();
      if (recipients.isEmpty) return;
      final isPrivate = room.type == 'private';
      // إشعارُ المحادثة في أندرويد ليس سطراً واحداً: هو `MessagingStyle`
      // — كلُّ رسالةٍ بصاحبها وصورته وساعتها، تتراكم في إشعارٍ واحدٍ
      // للمحادثة. ولا يُبنى هذا من «فلان: كذا» ملصوقةً في نصٍّ واحد:
      // لا يُعرَف أين ينتهي الاسمُ ويبدأ الكلام.
      //
      // **ولا يُرسَل الاسمُ ولا الصورةُ ولا اسمُ الغرفة من هنا**: الخادم
      // يشتقّها من الجلسة ومن وثيقة الغرفة. وكانت تُرسَل فتُصدَّق، وأيُّ
      // عضوٍ يستدعي المسار بيده يُشعِر الناسَ باسم شيخهم وصورته.
      await _api.post('/chat/notify', {
        'chatId': room.id,
        'recipientIds': recipients,
        'title': isPrivate ? (myName ?? 'رسالة') : room.name,
        'body': isPrivate ? preview : '${myName ?? ''}: $preview',
        'text': preview,
      }, requiresAuth: true);
    } catch (_) {}
  }

  /// نوع المحتوى من الامتداد — بدونه يُخزَّن الملف مجهول النوع فلا يعرضه
  /// المتصفّح ولا يُعرف امتداده عند حفظه
  static const Map<String, String> _mimeTypes = {
    'webp': 'image/webp',
    'png': 'image/png',
    'gif': 'image/gif',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'm4a': 'audio/mp4',
    'mp4': 'video/mp4',
    'mov': 'video/quicktime',
  };

  /// نوع الوسيطة كما يفهمه الخادم — من اسم المجلّد القديم
  static const Map<String, String> _kinds = {
    'images': 'image',
    'voice': 'voice',
    'stickers': 'sticker',
    'videos': 'video',
  };

  /// حدود الأحجام — تطابق ما في الخادم (chatMediaController)
  static const Map<String, int> _limits = {
    'image': 3 * 1024 * 1024,
    'voice': 3 * 1024 * 1024,
    'sticker': 800 * 1024,
    'video': 9 * 1024 * 1024,
    'file': 3 * 1024 * 1024,
  };

  /// رفع وسيطة إلى خادم الدار.
  ///
  /// كانت تُرفع إلى Firebase Storage، وهو يشترط خطة Blaze على المشاريع
  /// الحديثة — فإن تعذّرت الفوترة تعطّلت الصور والملاحظات الصوتية
  /// والملصقات كلها. والدار تدفع لخادمها أصلاً، فمنه تُخدَم.
  ///
  /// يُعيد رابطاً حاملاً (فيه مفتاح لا يُخمَّن) يفتحه عارض الصور ومشغّل
  /// الصوت بلا ترويسة تفويض — كما كانت روابط تنزيل Firebase.
  Future<String> _upload(
      String chatId, File file, String folder, String ext) async {
    // ملفٌ اختفى من الجهاز: نقول سببه بدل خطأ رفعٍ غامض
    if (!await file.exists()) {
      throw const ChatMediaException('لم يعد الملف موجوداً على الجهاز');
    }

    final bytes = await file.readAsBytes();
    if (bytes.isEmpty) {
      throw const ChatMediaException('الملف فارغ');
    }

    // الحدّ يُفحص هنا أيضاً لا في الخادم وحده: رفع فيديو ثقيل على شبكة
    // الهاتف يمضي دقائق ثم يُردّ، فيذهب وقت العضو وحزمته هدراً.
    final limit = _limits[_kinds[folder]] ?? 3 * 1024 * 1024;
    if (bytes.length > limit) {
      final mb = (limit / (1024 * 1024)).toStringAsFixed(0);
      final actual = (bytes.length / (1024 * 1024)).toStringAsFixed(1);
      throw ChatMediaException(
          folder == 'videos'
              ? 'المقطع $actual م.ب والحدّ $mb — اختر مقطعاً أقصر '
                  'أو أقلّ دقّة'
              : 'الملف $actual م.ب والحدّ $mb م.ب');
    }

    try {
      final res = await _api.post(
        '/chat/media',
        {
          'chatId': chatId,
          'kind': _kinds[folder] ?? 'file',
          'contentType': _mimeTypes[ext] ?? 'application/octet-stream',
          'data': base64Encode(bytes),
        },
        requiresAuth: true,
      );
      // بلا ثلاثيّةٍ فيها ?[ : المحلّل يخلط بين «؟» الشرط و«؟[» الفهرسة
      final payload = res['success'] == true ? res['data'] : null;
      final url = payload is Map ? payload['url'] : null;
      if (url is String && url.isNotEmpty) return url;
      throw ChatMediaException(
          (res['message'] ?? 'تعذّر رفع الملف').toString());
    } on ChatMediaException {
      rethrow;
    } on AppException catch (e) {
      throw ChatMediaException(e.message);
    } catch (_) {
      throw const ChatMediaException(
          'تعذّر رفع الملف — تحقّق من اتصالك وأعد المحاولة');
    }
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

  /// وضع تفاعل أو سحبه. نكتب مفتاح المستخدم وحده بدل الخريطة كاملةً:
  /// كتابتها كاملةً تمحو تفاعلاً وصل بين قراءتنا وكتابتنا، وقواعد Firestore
  /// صارت تمنع المساس بتفاعل غيرك أصلاً.
  Future<void> toggleReaction(String chatId, String msgId, String emoji) async {
    final uid = myUid;
    if (uid == null) return;
    final ref = _chats.doc(chatId).collection('messages').doc(msgId);
    final snap = await ref.get();
    final reactions =
        Map<String, dynamic>.from((snap.data()?['reactions']) ?? {});
    await ref.update({
      'reactions.$uid':
          reactions[uid] == emoji ? FieldValue.delete() : emoji,
    });
  }

  /// لحظة آخر قراءة للمستخدم في هذه الغرفة — تُقرأ **قبل** تعليم القراءة
  /// كي نرسم بها الخطّ الفاصل بين المقروء وغير المقروء.
  Future<DateTime?> lastReadAt(String chatId) async {
    try {
      final snap = await _chats.doc(chatId).get();
      final map = snap.data()?['lastReadAt'];
      if (map is Map) {
        final v = map[myUid];
        if (v is Timestamp) return v.toDate();
      }
    } catch (_) {}
    return null;
  }

  /// تنفيذُ ما وُسم مقروءاً من درج الإشعارات والتطبيقُ مغلق.
  ///
  /// إيصالُ الغرفة وحده يكفي هنا (`lastReadAt`): هو ما تُحسَب به الشارةُ
  /// وقائمةُ المحادثات، أمّا إيصالاتُ كل رسالةٍ فتلزمها قراءةُ الرسائل
  /// نفسِها — وصاحبُها لم يفتحها، إنّما صرف إشعارَها.
  Future<void> flushPendingReads() async {
    final uid = myUid;
    if (uid == null) return;
    for (final chatId in await ChatNotifications.pendingReads()) {
      try {
        await _chats.doc(chatId).update({
          'lastReadAt.$uid': FieldValue.serverTimestamp(),
        });
        // **ولا تُمحى النيّةُ إلّا بعد أن تصل.** وكانت تُمحى بالقراءة
        // والخطأُ مبتلَع، فتضيع بلا رجعةٍ إن انقطعت الشبكة — فتعود
        // المحادثةُ غيرَ مقروءةٍ وقد قال له الزرُّ إنّها قُرئت
        await ChatNotifications.readDone(chatId);
      } catch (_) {
        // تبقى مقيَّدةً لتُعاد المحاولةُ في الجلسة القادمة
      }
    }
  }

  Future<void> markRead(String chatId, List<ChatMessage> messages) async {
    // إيصال القراءة على الغرفة (خفيف) + آخر رسالة غير مقروءة للطرف.
    // نكتب مفتاح المستخدم وحده — كتابة الخريطة كاملةً كانت تمحو إيصالات
    // بقية الأعضاء فتظهر لهم محادثاتهم «غير مقروءة» من جديد.
    await _chats.doc(chatId).update({
      'lastReadAt.${myUid!}': FieldValue.serverTimestamp(),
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

  /// مزامنة كل غرف الدار (العامة + كل الحلقات) بطلب واحد — للإدارة.
  /// تلزم لتصحيح الغرف القائمة بعد تغيّر قواعد العضوية، مثل ضمّ مالك الدار
  /// إلى محادثات كل حلقاتها.
  Future<String> syncAllRooms() async {
    final res = await _api.post('/chat/rooms/sync', {}, requiresAuth: true);
    if (res['success'] != true) {
      throw Exception(res['message'] ?? 'تعذّر تحديث الغرف');
    }
    return '${res['message'] ?? 'تم تحديث الغرف'}';
  }

  /// غرفة الدار العامة — يبنيها الخادم من قاعدة البيانات فيدخلها كل عضو
  /// جديد تلقائياً، بلا اعتماد على قائمة يرسلها جهاز أحدهم.
  Future<String> ensureGeneralRoom() async {
    final res = await _api.post('/chat/rooms/general', {}, requiresAuth: true);
    final id = res['data']?['chatId'];
    if (id is String && id.isNotEmpty) return id;
    throw Exception(res['message'] ?? 'تعذّر تهيئة المحادثة العامة');
  }

  /// تهيئة غرفة الحلقة على الخادم قبل فتحها.
  ///
  /// الطالب لا يملك صلاحية إنشاء مجموعة في Firestore، فلو لم تكن الغرفة
  /// موجودة (حلقة قديمة، أو مزامنة تعثّرت) رأى محادثة فارغة بلا اسم.
  /// الخادم يُنشئها بصلاحيات الإدارة ويضبط أعضاءها من قاعدة البيانات.
  /// نرفع سبب الفشل بدل ابتلاعه: إعادة معرّف غرفة لم تُنشأ كانت تُظهر
  /// «تعذّر فتح المحادثة» بلا تفسير، ويصعب معها معرفة أين الخلل.
  Future<String> openCircleRoom(String groupId) async {
    final res = await _api.post(
        '/chat/rooms/circle/$groupId', {}, requiresAuth: true);
    final id = res['data']?['chatId'];
    if (id is String && id.isNotEmpty) return id;
    throw Exception(res['message'] ?? 'تعذّر تهيئة محادثة الحلقة');
  }

  /// إنشاء مجموعة مخصّصة — يكتبها **الخادم** بعد التحقق من كل عضو.
  ///
  /// كانت تُكتب من هنا مباشرةً بقائمة أعضاء يرسلها الجهاز، وقواعد Firestore
  /// لا تفحص إلا دور المُنشئ — فأي شيخ أو مشرف يستطيع أن يضع في مجموعته من
  /// شاء، ومن يُوضع فيها يراها ويكتب فيها. الخادم الآن يرفض من هو خارج نطاق
  /// مراسلة المُنشئ.
  Future<String> createCustomGroup(
      String name, Map<String, String> members) async {
    final res = await _api.post(
      '/chat/rooms/custom',
      {'name': name, 'memberIds': members.keys.toList()},
      requiresAuth: true,
    );
    final id = res['data']?['chatId'];
    if (id is String && id.isNotEmpty) return id;
    throw Exception(res['message'] ?? 'تعذّر إنشاء المجموعة');
  }

  /// ضمّ أعضاء لمجموعة مخصّصة — الخادم يتحقق من الصلاحية ومن النطاق
  Future<void> addRoomMembers(String chatId, List<String> userIds) async {
    final res = await _api.post(
      '/chat/rooms/$chatId/members',
      {'userIds': userIds},
      requiresAuth: true,
    );
    if (res['success'] != true) {
      throw Exception(res['message'] ?? 'تعذّر ضمّ الأعضاء');
    }
  }

  /// إخراج عضو من مجموعة مخصّصة
  Future<void> removeRoomMember(String chatId, String userId) async {
    final res = await _api.delete(
      '/chat/rooms/$chatId/members/$userId',
      requiresAuth: true,
    );
    if (res['success'] != true) {
      throw Exception(res['message'] ?? 'تعذّر إخراج العضو');
    }
  }

  /// جهات المراسلة المسموحة — يحسبها الخادم حسب الدور والحلقة:
  /// الطالب يرى أعضاء حلقته فقط، والشيخ طلاب حلقاته، والمدير الجميع.
  Future<List<Map<String, dynamic>>> directory() async {
    final res = await _api.get('/chat/directory', requiresAuth: true);
    if (res['success'] != true) return const [];
    return List<Map<String, dynamic>>.from(res['data'] ?? const []);
  }

  // ===== الإبلاغ والحظر =====
  //
  // تشترطهما سياسة المتاجر على كل تطبيقٍ فيه محتوىً ينشئه المستخدمون:
  // لا يكفي إشراف الدار، لأن المسيء قد يكون هو المشرف.

  /// من حظرتُهم — تُحمَّل مرةً وتُحدَّث عند كل حظرٍ أو رفع
  final Set<String> blockedUids = <String>{};

  /// تُستدعى عند الإقلاع: بدونها تظهر رسائل المحظورين حتى إعادة التشغيل
  Future<void> loadBlocked() async {
    try {
      final res = await _api.get('/chat/block', requiresAuth: true);
      if (res['success'] != true) return;
      final list = List<Map<String, dynamic>>.from(res['data'] ?? const []);
      blockedUids
        ..clear()
        ..addAll(list.map((b) => b['id'].toString()));
    } catch (_) {
      // الحظر تحسينٌ للعرض — لا نمنع فتح المحادثات لتعذّر جلبه
    }
  }

  bool isBlocked(String? uid) => uid != null && blockedUids.contains(uid);

  Future<void> blockUser(String userId) async {
    final res = await _api.post('/chat/block/$userId', {}, requiresAuth: true);
    if (res['success'] != true) {
      throw Exception(res['message'] ?? 'تعذّر الحظر');
    }
    blockedUids.add(userId);
  }

  Future<void> unblockUser(String userId) async {
    final res = await _api.delete('/chat/block/$userId', requiresAuth: true);
    if (res['success'] != true) {
      throw Exception(res['message'] ?? 'تعذّر رفع الحظر');
    }
    blockedUids.remove(userId);
  }

  Future<List<Map<String, dynamic>>> blockedList() async {
    final res = await _api.get('/chat/block', requiresAuth: true);
    if (res['success'] != true) return const [];
    return List<Map<String, dynamic>>.from(res['data'] ?? const []);
  }

  /// إبلاغ عن رسالة. نرسل نسخةً من نصّها ورابط وسيطتها: الرسالة في
  /// Firestore ويملك صاحبها حذفها، فلولا النسخة لضاع الدليل.
  Future<String> reportMessage({
    required String chatId,
    required ChatMessage message,
    required String reason,
    String? note,
  }) async {
    final res = await _api.post(
      '/chat/reports',
      {
        'chatId': chatId,
        'messageId': message.id,
        'reason': reason,
        if (message.senderId.isNotEmpty) 'reportedUserId': message.senderId,
        if (message.senderName.isNotEmpty) 'reportedName': message.senderName,
        if (message.text.isNotEmpty) 'messageText': message.text,
        if (message.mediaUrl != null) 'messageMediaUrl': message.mediaUrl,
        if (note != null && note.isNotEmpty) 'note': note,
      },
      requiresAuth: true,
    );
    if (res['success'] != true) {
      throw Exception(res['message'] ?? 'تعذّر إرسال البلاغ');
    }
    return (res['message'] ?? 'وصل بلاغك').toString();
  }

  /// بلاغات الدار — لمالكها ومشرفيها
  Future<Map<String, dynamic>> reports({String? status}) async {
    final query = status != null ? '?status=$status' : '';
    final res = await _api.get('/chat/reports$query', requiresAuth: true);
    if (res['success'] != true) return const {'data': [], 'pagination': {}};
    return {
      'data': List<Map<String, dynamic>>.from(res['data'] ?? const []),
      'pagination': Map<String, dynamic>.from(res['pagination'] ?? const {}),
    };
  }

  Future<void> reviewReport(String id, String status, {String? note}) async {
    final res = await _api.patch(
      '/chat/reports/$id',
      {'status': status, if (note != null && note.isNotEmpty) 'reviewNote': note},
      requiresAuth: true,
    );
    if (res['success'] != true) {
      throw Exception(res['message'] ?? 'تعذّر تحديث البلاغ');
    }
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
  ///
  /// حذف الرسائل قد يُرفض لمن يملك حذف الغرفة ولا يملك حذف رسائل غيره
  /// (إدارة الدار في مجموعة ليست مسؤولةً عنها)، فلا نُفشل الحذف كلَّه
  /// بسببه: الغرفة تُحذف، ورسائل غرفةٍ محذوفة لا تُقرأ أصلاً — قراءتها
  /// تشترط العضوية في غرفةٍ قائمة.
  Future<void> deleteRoom(String chatId) async {
    final msgs = _chats.doc(chatId).collection('messages');
    try {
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
    } on FirebaseException catch (e) {
      if (e.code != 'permission-denied') rethrow;
    }
    await _chats.doc(chatId).delete();
  }

  /// تحديث وصف المجموعة (المشرف فقط)
  Future<void> setDescription(String chatId, String description) =>
      _chats.doc(chatId).update({'description': description});

  /// صورة المجموعة (المشرف فقط). صورة الحلقة والدار العامة يضبطها الخادم
  /// من صورة الحلقة/شعار الدار، فتُعاد كتابتها في كل مزامنة.
  Future<void> setRoomImage(String chatId, String? imageData) =>
      _chats.doc(chatId).update({'image': imageData});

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

  /// عدد الغرف ذات رسائل غير مقروءة (لشارة الشريط).
  ///
  /// تُحسب على ما يراه المستخدم في القائمة تماماً: المخفيّة لا تُعدّ.
  /// كانت الشارة تعدّها فيرى رقماً لا يقابله شيء في القائمة، ولا يزول
  /// مهما فتح المحادثات.
  Stream<int> unreadCountStream() {
    final uid = myUid;
    if (!_ready || uid == null) return Stream.value(0);
    // نلتقط المعرّف هنا: استعمال myUid! داخل البثّ كان يرمي بعد تبديل
    // الملف (يصير null)، فيتعطّل البثّ ويبقى آخر رقمٍ ظهر عالقاً في
    // الشارة لا يزول.
    return myRoomsStream().map((rooms) =>
        rooms.where((r) => !isHidden(r) && r.hasUnread(uid)).length);
  }
}
