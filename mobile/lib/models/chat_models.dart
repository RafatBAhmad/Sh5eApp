import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

DateTime? _toDate(dynamic v) {
  if (v is Timestamp) return v.toDate();
  if (v is DateTime) return v;
  // نصّاً كذلك: وثيقةٌ كُتبت من غير هذا التطبيق قد تحمل تاريخاً نصّياً،
  // ولا يصحّ أن يُسقط ذلك بناء الغرفة
  if (v is String) return DateTime.tryParse(v);
  return null;
}

/// غرفة محادثة (خاصة/عامة للدار/حلقة/مجموعة مخصّصة)
class ChatRoom {
  final String id;
  final String type; // private | general | circle | custom
  final String name;
  final String instituteId;
  final List<String> members;
  final Map<String, String> memberNames;
  final List<String> admins;
  final List<String> mutedMembers;
  final bool readOnly;
  final String? groupId;
  final String? description; // وصف المجموعة (اختياري)
  final Map<String, String> memberRoles; // uid -> role (admin/teacher/student…)

  /// صورة المجموعة (Data URI). للحلقة تُنسخ من صورة الحلقة على الخادم.
  final String? image;
  final String? lastMessage;
  final DateTime? lastMessageAt;
  final Map<String, dynamic> lastReadAt; // uid -> Timestamp

  /// من يكتب الآن: uid -> وقت آخر ضربة مفتاح. الحداثة تُفحص عند العرض،
  /// فمن أغلق التطبيق وهو يكتب لا يبقى «يكتب» إلى الأبد
  final Map<String, dynamic> typing;

  ChatRoom({
    required this.id,
    required this.type,
    required this.name,
    required this.instituteId,
    required this.members,
    required this.memberNames,
    required this.admins,
    required this.mutedMembers,
    required this.readOnly,
    this.groupId,
    this.description,
    this.memberRoles = const {},
    this.image,
    this.lastMessage,
    this.lastMessageAt,
    this.lastReadAt = const {},
    this.typing = const {},
  });

  factory ChatRoom.fromDoc(DocumentSnapshot doc) =>
      ChatRoom.fromMap(doc.id, doc.data() as Map<String, dynamic>? ?? const {});

  /// البناء من خريطة — منفصلٌ عن Firestore ليُختبر، ولأن الوثائق القديمة
  /// تنقصها حقول أُضيفت لاحقاً فيجب أن يحتمل كلَّ نقص
  factory ChatRoom.fromMap(String id, Map<String, dynamic> d) {
    return ChatRoom(
      id: id,
      type: d['type'] ?? 'custom',
      name: d['name'] ?? '',
      instituteId: d['instituteId'] ?? '',
      members: List<String>.from(d['members'] ?? const []),
      // قد يكون اسم عضو null (حساب بلا اسم) — Map<String,String>.from تنهار
      // على null، فنحوّل القيم بأمان إلى نصوص.
      memberNames: ((d['memberNames'] ?? const {}) as Map)
          .map((k, v) => MapEntry(k.toString(), (v ?? '').toString())),
      admins: List<String>.from(d['admins'] ?? const []),
      mutedMembers: List<String>.from(d['mutedMembers'] ?? const []),
      readOnly: d['readOnly'] == true,
      groupId: d['groupId'],
      description: d['description'],
      memberRoles: ((d['memberRoles'] ?? const {}) as Map)
          .map((k, v) => MapEntry(k.toString(), (v ?? '').toString())),
      image: d['image'],
      lastMessage: d['lastMessage'],
      lastMessageAt: _toDate(d['lastMessageAt']),
      lastReadAt: Map<String, dynamic>.from(d['lastReadAt'] ?? const {}),
      typing: Map<String, dynamic>.from(d['typing'] ?? const {}),
    );
  }

  /// متى قرأ العضو المحادثة آخر مرّة (أو null إن لم يُسجَّل له إيصال)
  DateTime? lastReadAtOf(String uid) => _toDate(lastReadAt[uid]);

  /// من يكتب الآن غيري — ومن مضى على ضربته أكثر من ثوانٍ معدودة لا يُعدّ
  /// كاتباً: قد يكون أغلق التطبيق أو انصرف
  List<String> typingNow(String? myUid, {int withinSeconds = 8}) {
    final now = DateTime.now();
    final out = <String>[];
    typing.forEach((uid, at) {
      if (uid == myUid) return;
      final t = _toDate(at);
      if (t == null) return;
      if (now.difference(t).inSeconds.abs() <= withinSeconds) out.add(uid);
    });
    return out;
  }

  /// اسم العرض: للخاصة اسم الطرف الآخر، وإلا اسم الغرفة
  String displayName(String myUid) {
    if (type == 'private') {
      final other = members.firstWhere((m) => m != myUid, orElse: () => '');
      return memberNames[other] ?? name;
    }
    return name;
  }

  /// الطرف الآخر في المحادثة الثنائية (فارغ لغيرها)
  String otherMember(String myUid) {
    if (type != 'private') return '';
    return members.firstWhere((m) => m != myUid, orElse: () => '');
  }

  IconData get icon {
    switch (type) {
      case 'general':
        return Icons.campaign_outlined;
      case 'circle':
        return Icons.groups_2_outlined;
      case 'private':
        return Icons.person_outline;
      default:
        return Icons.forum_outlined;
    }
  }

  /// كم عضواً (عدا المُرسِل) قرأ رسالةً أُرسلت في [messageAt].
  ///
  /// نعتمد إيصال القراءة على مستوى الغرفة (lastReadAt) لا على readBy في
  /// الرسالة: الأخير لا يُكتب إلا لآخر عشرين رسالة غير مقروءة عند الفتح،
  /// فتبقى الرسائل الأقدم بلا إيصال وإن قرأها الجميع.
  int readCount(DateTime? messageAt, String senderId) {
    if (messageAt == null) return 0;
    var count = 0;
    for (final uid in members) {
      if (uid == senderId) continue;
      final at = _toDate(lastReadAt[uid]);
      if (at != null && !at.isBefore(messageAt)) count++;
    }
    return count;
  }

  /// عدد من يُنتظر أن يقرأوا (كل الأعضاء عدا المُرسِل)
  int readersExpected(String senderId) =>
      members.where((m) => m != senderId).length;

  /// هل هناك رسائل غير مقروءة للمستخدم؟
  bool hasUnread(String myUid) {
    if (lastMessageAt == null) return false;
    // غرفة أُنشئت ولم تصلها رسالة بعد: الخادم يضع لحظة إنشائها في
    // lastMessageAt، فكانت تُعدّ «غير مقروءة» دائماً — رقمٌ في الشارة
    // لا تقابله رسالة، ولا يزول مهما فُتحت المحادثات.
    if (lastMessage == null || lastMessage!.isEmpty) return false;
    final read = _toDate(lastReadAt[myUid]);
    if (read == null) return true;
    return lastMessageAt!.isAfter(read);
  }
}

/// **أقصى ما يُحمَل مع الرسالة من أعمدة الموجة.**
///
/// وموضعُه هاهنا لا في الأداة التي ترسمه: هو وصفُ **ما يُكتب في الوثيقة**
/// — يقرأه الكاتبُ (`ChatService.sendVoice`) والقارئُ (`fromMap`) والراسمُ
/// (`voice_wave.dart`) — فلو سكن في الأداة لَاستورد حدُّ الخدمةِ أداةَ
/// عرضٍ ليعرف كم يكتب، وذاك اعتمادٌ مقلوب.
const int kWaveBars = 40;

/// رسالة داخل غرفة
class ChatMessage {
  final String id;
  final String senderId;
  final String senderName;
  final String text;
  final String type; // text | image | voice | file
  final String? mediaUrl;
  final int? durationMs; // للملاحظات الصوتية

  /// **موجةُ الملاحظة الصوتية**: أعمدةٌ من صفرٍ إلى مئة، تُلتقَط عند
  /// التسجيل وتُحفَظ مع الرسالة.
  ///
  /// ولا تُشتقّ من الملفّ عند العرض: ذاك يقتضي فكَّ ترميز الصوت في
  /// الهاتف لكلّ ملاحظةٍ في المحادثة. وما أُرسل قبل اليوم يأتي فارغاً
  /// فيُرسَم مستوياً — ولا تُختلَق له موجةٌ تبدو صادقةً وهي مختلَقة.
  final List<int> waveform;
  final DateTime? createdAt;
  final List<String> readBy;
  final Map<String, String> reactions; // uid -> emoji
  final bool edited;

  /// رسالةٌ محوَّلة من محادثةٍ أخرى — تُعلَّم كي لا تُنسب إلى مُحوِّلها
  final bool forwarded;

  /// الرسالة المردود عليها — مقتطف مخزَّن معها كي لا نجلبها من جديد
  final String? replyToId;
  final String? replyToName;
  final String? replyToText;

  /// وسيطة المردود عليها ونوعها — كي يُعرض المصغَّر في المقتطف بدل
  /// كلمة «صورة» مجرّدةً، فيعرف الرادّ أيَّ صورةٍ يردّ عليها
  final String? replyToMediaUrl;
  final String? replyToType;

  /// معرّفات من أُشير إليهم بـ@ في النصّ
  final List<String> mentions;

  /// استفتاء: سؤال وخيارات، والأصوات uid -> اختياراته.
  ///
  /// الصوت قائمةٌ دائماً: الاستفتاء المفرد قائمةٌ من واحد. والسجلات
  /// القديمة تحمل رقماً مجرّداً فتُقرأ قائمةً من واحد كذلك.
  final String? pollQuestion;
  final List<String> pollOptions;
  final Map<String, List<int>> pollVotes;

  /// هل يُسمح باختيار أكثر من خيار؟
  final bool pollMulti;

  ChatMessage({
    required this.id,
    required this.senderId,
    required this.senderName,
    required this.text,
    required this.type,
    this.mediaUrl,
    this.durationMs,
    this.waveform = const [],
    this.createdAt,
    this.readBy = const [],
    this.reactions = const {},
    this.edited = false,
    this.forwarded = false,
    this.replyToId,
    this.replyToName,
    this.replyToText,
    this.replyToMediaUrl,
    this.replyToType,
    this.mentions = const [],
    this.pollQuestion,
    this.pollOptions = const [],
    this.pollVotes = const {},
    this.pollMulti = false,
  });

  factory ChatMessage.fromDoc(DocumentSnapshot doc) => ChatMessage.fromMap(
      doc.id, doc.data() as Map<String, dynamic>? ?? const {});

  /// البناء من خريطة — انظر ChatRoom.fromMap
  factory ChatMessage.fromMap(String id, Map<String, dynamic> d) {
    return ChatMessage(
      id: id,
      senderId: d['senderId'] ?? '',
      senderName: d['senderName'] ?? '',
      text: d['text'] ?? '',
      type: d['type'] ?? 'text',
      mediaUrl: d['mediaUrl'],
      durationMs: d['durationMs'] is num ? (d['durationMs'] as num).toInt() : null,
      // وقيمةٌ معطوبةٌ في الموجة لا تُسقط الرسالة: تُقرأ فارغةً فتُرسَم
      // مستويةً، والملاحظةُ تُسمَع على كلّ حال
      waveform: (d['waveform'] is List)
          ? (d['waveform'] as List)
              .whereType<num>()
              .take(kWaveBars)
              .map((n) => n.toInt().clamp(0, 100))
              .toList()
          : const [],
      createdAt: _toDate(d['createdAt']),
      readBy: List<String>.from(d['readBy'] ?? const []),
      reactions: ((d['reactions'] ?? const {}) as Map)
          .map((k, v) => MapEntry(k.toString(), (v ?? '').toString())),
      edited: d['edited'] == true,
      forwarded: d['forwarded'] == true,
      replyToId: d['replyToId'],
      replyToName: d['replyToName'],
      replyToText: d['replyToText'],
      replyToMediaUrl: d['replyToMediaUrl'],
      replyToType: d['replyToType'],
      mentions: List<String>.from(d['mentions'] ?? const []),
      pollQuestion: d['pollQuestion'],
      pollOptions: List<String>.from(d['pollOptions'] ?? const []),
      // صوتٌ بقيمة غير مفهومة (كتابة ناقصة أو بيانات قديمة) كان يُسقط
      // بناء الرسالة كلّه، فينهار بثّ الغرفة بأسرها لا الاستفتاء وحده
      pollVotes: {
        for (final e in ((d['pollVotes'] ?? const {}) as Map).entries)
          if (choicesOf(e.value).isNotEmpty)
            e.key.toString(): choicesOf(e.value)
      },
      pollMulti: d['pollMulti'] == true,
    );
  }

  /// اختيارات صوتٍ واحد: رقماً كان (قديماً) أو قائمةً (متعدّداً).
  ///
  /// بلا تكرار: قائمةٌ فيها الخيار مرّتين تُضخّم عدّاده — والقواعد تحرس
  /// مفتاح صاحب الصوت لا شكل قيمته، فالحراسة هنا
  static List<int> choicesOf(dynamic value) {
    if (value is num) return [value.toInt()];
    if (value is List) {
      final seen = <int>{};
      for (final v in value) {
        if (v is num) seen.add(v.toInt());
      }
      return seen.toList()..sort();
    }
    return const [];
  }

  bool get isPoll => type == 'poll';

  /// تجميع التفاعلات: رمز -> من وضعوه. يبقى ترتيب الظهور ثابتاً.
  Map<String, List<String>> get reactionGroups {
    final out = <String, List<String>>{};
    reactions.forEach((uid, emoji) {
      (out[emoji] ??= []).add(uid);
    });
    return out;
  }

  /// عدد أصوات كل خيار في الاستفتاء
  List<int> get pollCounts {
    final counts = List<int>.filled(pollOptions.length, 0);
    for (final choices in pollVotes.values) {
      for (final v in choices) {
        if (v >= 0 && v < counts.length) counts[v] += 1;
      }
    }
    return counts;
  }

  /// من صوّت لخيارٍ بعينه
  List<String> votersOf(int option) => [
        for (final e in pollVotes.entries)
          if (e.value.contains(option)) e.key
      ];

  /// عدد المصوّتين (لا عدد الأصوات — قد يختار الواحد أكثر من خيار)
  int get pollVoterCount => pollVotes.length;
}

/// حالة حضور عضو: متصل الآن أو آخر ظهور.
class PresenceInfo {
  final bool online;
  final DateTime? lastSeen;

  const PresenceInfo({required this.online, this.lastSeen});

  factory PresenceInfo.fromMap(Map<String, dynamic> d) {
    return PresenceInfo(
      online: d['online'] == true,
      lastSeen: _toDate(d['lastSeen']),
    );
  }

  /// نعدّ العضو متصلاً إن كانت نبضته خلال آخر دقيقتين — فقد يُغلق التطبيق
  /// دون أن يُحدّث online=false.
  bool get isLive {
    if (!online || lastSeen == null) return false;
    return DateTime.now().difference(lastSeen!).inMinutes < 2;
  }

  String get label {
    if (isLive) return 'متصل الآن';
    if (lastSeen == null) return 'غير متصل';
    final diff = DateTime.now().difference(lastSeen!);
    if (diff.inMinutes < 1) return 'آخر ظهور: الآن';
    if (diff.inMinutes < 60) return 'آخر ظهور: قبل ${diff.inMinutes} دقيقة';
    if (diff.inHours < 24) return 'آخر ظهور: قبل ${diff.inHours} ساعة';
    if (diff.inDays == 1) return 'آخر ظهور: أمس';
    if (diff.inDays < 30) return 'آخر ظهور: قبل ${diff.inDays} يوماً';
    return 'آخر ظهور: قبل مدة طويلة';
  }
}
