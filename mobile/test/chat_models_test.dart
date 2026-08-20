import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/chat_models.dart';
import 'package:sh5eapp/utils/link_text.dart';

/// منطق المحادثات الحسابي: إيصالات القراءة، وتجميع التفاعلات، وعدّ أصوات
/// الاستفتاء، وكشف الروابط. كلّه دوالّ خالصة يسهل أن تُخطئ بصمت.

ChatRoom room({
  List<String> members = const ['me', 'a', 'b'],
  Map<String, dynamic> lastReadAt = const {},
  String type = 'circle',
  String? lastMessage,
  DateTime? lastMessageAt,
}) =>
    ChatRoom(
      id: 'r1',
      type: type,
      name: 'حلقة',
      instituteId: 'i1',
      members: members,
      memberNames: const {},
      admins: const ['me'],
      mutedMembers: const [],
      readOnly: false,
      lastMessage: lastMessage,
      lastMessageAt: lastMessageAt,
      lastReadAt: lastReadAt,
    );

ChatMessage message({
  Map<String, String> reactions = const {},
  List<String> pollOptions = const [],
  Map<String, int> pollVotes = const {},
  String type = 'text',
}) =>
    ChatMessage(
      id: 'm1',
      senderId: 'me',
      senderName: 'أنا',
      text: '',
      type: type,
      reactions: reactions,
      pollOptions: pollOptions,
      pollVotes: pollVotes,
    );

void main() {
  group('إيصالات القراءة', () {
    final sentAt = DateTime(2026, 1, 1, 10);

    test('لا يُحسب المُرسِل ضمن من يُنتظر أن يقرأوا', () {
      expect(room().readersExpected('me'), 2);
    });

    test('من قرأ بعد الإرسال يُحسب، ومن قرأ قبله لا', () {
      final r = room(lastReadAt: {
        'a': sentAt.add(const Duration(minutes: 1)),
        'b': sentAt.subtract(const Duration(minutes: 1)),
      });
      expect(r.readCount(sentAt, 'me'), 1);
    });

    test('القراءة في اللحظة نفسها تُحسب', () {
      final r = room(lastReadAt: {'a': sentAt, 'b': sentAt});
      expect(r.readCount(sentAt, 'me'), r.readersExpected('me'));
    });

    test('رسالة بلا وقت (لم يصل ختم الخادم بعد) لا تُعدّ مقروءة', () {
      final r = room(lastReadAt: {'a': sentAt, 'b': sentAt});
      expect(r.readCount(null, 'me'), 0);
    });

    test('إيصال المُرسِل نفسه لا يُحتسب', () {
      final r = room(lastReadAt: {'me': sentAt.add(const Duration(hours: 1))});
      expect(r.readCount(sentAt, 'me'), 0);
    });
  });

  group('غير المقروء', () {
    final at = DateTime(2026, 1, 1, 10);

    test('غرفة أُنشئت بلا رسائل ليست غير مقروءة', () {
      // الخادم كان يضع لحظة الإنشاء في lastMessageAt، فتظهر شارة لا
      // تقابلها رسالة ولا تزول
      final r = room(lastMessageAt: at);
      expect(r.hasUnread('me'), isFalse);
    });

    test('رسالة بعد آخر قراءة = غير مقروءة', () {
      final r = room(
        lastMessage: 'سلام',
        lastMessageAt: at,
        lastReadAt: {'me': at.subtract(const Duration(minutes: 1))},
      );
      expect(r.hasUnread('me'), isTrue);
    });

    test('قراءة بعد الرسالة = مقروءة', () {
      final r = room(
        lastMessage: 'سلام',
        lastMessageAt: at,
        lastReadAt: {'me': at.add(const Duration(minutes: 1))},
      );
      expect(r.hasUnread('me'), isFalse);
    });
  });

  group('التفاعلات المجمَّعة', () {
    test('الرمز الواحد يجمع أصحابه، والرموز المختلفة تنفصل', () {
      final groups = message(
          reactions: const {'a': '👍', 'b': '👍', 'c': '❤️'}).reactionGroups;

      expect(groups['👍'], hasLength(2));
      expect(groups['👍'], containsAll(['a', 'b']));
      expect(groups['❤️'], ['c']);
    });

    test('بلا تفاعلات لا مجموعات', () {
      expect(message().reactionGroups, isEmpty);
    });
  });

  group('أصوات الاستفتاء', () {
    test('كل صوت يُحسب على خياره', () {
      final m = message(
        type: 'poll',
        pollOptions: const ['نعم', 'لا'],
        pollVotes: const {'a': 0, 'b': 1, 'c': 0},
      );
      expect(m.pollCounts, [2, 1]);
      expect(m.isPoll, isTrue);
    });

    test('صوتٌ لخيار غير موجود يُتجاهل ولا يُسقط العدّ', () {
      final m = message(
        type: 'poll',
        pollOptions: const ['نعم', 'لا'],
        pollVotes: const {'a': 5, 'b': -1, 'c': 1},
      );
      expect(m.pollCounts, [0, 1]);
    });
  });

  group('الطرف الآخر في المحادثة الثنائية', () {
    test('يُعيد الطرف الآخر', () {
      final r = room(members: const ['me', 'a'], type: 'private');
      expect(r.otherMember('me'), 'a');
    });

    test('لا طرف آخر في المجموعات', () {
      expect(room().otherMember('me'), '');
    });
  });

  group('كشف الروابط', () {
    test('يلتقط http و https و www', () {
      final links = extractLinks(
          'تفضل https://sh5e.app والقديم http://a.b وأيضاً www.c.d');
      expect(links, ['https://sh5e.app', 'http://a.b', 'www.c.d']);
    });

    test('لا يبتلع علامة الترقيم بعد الرابط', () {
      expect(extractLinks('الرابط https://sh5e.app.'), ['https://sh5e.app']);
      expect(extractLinks('(https://sh5e.app)'), ['https://sh5e.app']);
      expect(extractLinks('هل رأيت https://sh5e.app؟'), ['https://sh5e.app']);
    });

    test('نصّ بلا روابط يعطي قائمة فارغة', () {
      expect(extractLinks('لا رابط هنا'), isEmpty);
    });
  });
}
