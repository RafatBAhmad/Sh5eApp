import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

DateTime? _toDate(dynamic v) {
  if (v is Timestamp) return v.toDate();
  if (v is DateTime) return v;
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
  final String? lastMessage;
  final DateTime? lastMessageAt;
  final Map<String, dynamic> lastReadAt; // uid -> Timestamp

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
    this.lastMessage,
    this.lastMessageAt,
    this.lastReadAt = const {},
  });

  factory ChatRoom.fromDoc(DocumentSnapshot doc) {
    final d = doc.data() as Map<String, dynamic>? ?? {};
    return ChatRoom(
      id: doc.id,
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
      lastMessage: d['lastMessage'],
      lastMessageAt: _toDate(d['lastMessageAt']),
      lastReadAt: Map<String, dynamic>.from(d['lastReadAt'] ?? const {}),
    );
  }

  /// اسم العرض: للخاصة اسم الطرف الآخر، وإلا اسم الغرفة
  String displayName(String myUid) {
    if (type == 'private') {
      final other = members.firstWhere((m) => m != myUid, orElse: () => '');
      return memberNames[other] ?? name;
    }
    return name;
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

  /// هل هناك رسائل غير مقروءة للمستخدم؟
  bool hasUnread(String myUid) {
    if (lastMessageAt == null) return false;
    final read = _toDate(lastReadAt[myUid]);
    if (read == null) return true;
    return lastMessageAt!.isAfter(read);
  }
}

/// رسالة داخل غرفة
class ChatMessage {
  final String id;
  final String senderId;
  final String senderName;
  final String text;
  final String type; // text | image | voice | file
  final String? mediaUrl;
  final int? durationMs; // للملاحظات الصوتية
  final DateTime? createdAt;
  final List<String> readBy;
  final Map<String, String> reactions; // uid -> emoji
  final bool edited;

  ChatMessage({
    required this.id,
    required this.senderId,
    required this.senderName,
    required this.text,
    required this.type,
    this.mediaUrl,
    this.durationMs,
    this.createdAt,
    this.readBy = const [],
    this.reactions = const {},
    this.edited = false,
  });

  factory ChatMessage.fromDoc(DocumentSnapshot doc) {
    final d = doc.data() as Map<String, dynamic>? ?? {};
    return ChatMessage(
      id: doc.id,
      senderId: d['senderId'] ?? '',
      senderName: d['senderName'] ?? '',
      text: d['text'] ?? '',
      type: d['type'] ?? 'text',
      mediaUrl: d['mediaUrl'],
      durationMs: d['durationMs'],
      createdAt: _toDate(d['createdAt']),
      readBy: List<String>.from(d['readBy'] ?? const []),
      reactions: Map<String, String>.from(d['reactions'] ?? const {}),
      edited: d['edited'] == true,
    );
  }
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
