import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/chat_models.dart';
import 'package:sh5eapp/services/sticker_service.dart';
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
  Map<String, List<int>> pollVotes = const {},
  bool pollMulti = false,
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
      pollMulti: pollMulti,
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
        pollVotes: const {
          'a': [0],
          'b': [1],
          'c': [0]
        },
      );
      expect(m.pollCounts, [2, 1]);
      expect(m.pollVoterCount, 3);
      expect(m.votersOf(0), ['a', 'c']);
      expect(m.isPoll, isTrue);
    });

    test('صوتٌ لخيار غير موجود يُتجاهل ولا يُسقط العدّ', () {
      final m = message(
        type: 'poll',
        pollOptions: const ['نعم', 'لا'],
        pollVotes: const {
          'a': [5],
          'b': [-1],
          'c': [1]
        },
      );
      expect(m.pollCounts, [0, 1]);
    });

    test('الاختيار المتعدد يُحسب لكل خياراته ومصوّته واحد', () {
      final m = message(
        type: 'poll',
        pollMulti: true,
        pollOptions: const ['الأحد', 'الاثنين', 'الثلاثاء'],
        pollVotes: const {
          'a': [0, 2],
          'b': [2]
        },
      );
      expect(m.pollCounts, [1, 0, 2]);
      // مصوّتان لا ثلاثة أصوات: النسبة على من صوّت
      expect(m.pollVoterCount, 2);
      expect(m.votersOf(2), ['a', 'b']);
    });
  });

  group('من يكتب الآن', () {
    ChatRoom typingRoom(Map<String, dynamic> typing) => ChatRoom.fromMap('r1', {
          'type': 'custom',
          'members': const ['me', 'a', 'b'],
          'typing': typing,
        });

    test('يُستثنى صاحب الجهاز', () {
      final r = typingRoom({'me': DateTime.now().toIso8601String()});
      expect(r.typingNow('me'), isEmpty);
    });

    test('من ضرب مفتاحاً الآن يُعدّ كاتباً', () {
      final r = typingRoom({'a': DateTime.now().toIso8601String()});
      expect(r.typingNow('me'), ['a']);
    });

    test('من طال صمته لا يبقى «يكتب» إلى الأبد', () {
      final old = DateTime.now().subtract(const Duration(minutes: 5));
      final r = typingRoom({'a': old.toIso8601String()});
      expect(r.typingNow('me'), isEmpty);
    });

    test('قيمة غير صالحة لا تُسقط البناء', () {
      final r = typingRoom({'a': 'خطأ'});
      expect(r.typingNow('me'), isEmpty);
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

  group('البناء من وثائق ناقصة أو قديمة', () {
    test('وثيقة رسالة بلا أي حقل جديد لا تُسقط البناء', () {
      final m = ChatMessage.fromMap('m1', const {
        'senderId': 'a',
        'senderName': 'أحمد',
        'text': 'سلام',
      });

      expect(m.type, 'text');
      expect(m.reactions, isEmpty);
      expect(m.pollVotes, isEmpty);
      expect(m.mentions, isEmpty);
      expect(m.edited, isFalse);
    });

    test('صوتٌ بقيمة غير رقمية يُتجاهل ولا يُسقط الرسالة', () {
      // كتابة ناقصة أو بيانات قديمة كانت تُسقط بناء الرسالة، فينهار بثّ
      // الغرفة كلها لا الاستفتاء وحده
      final m = ChatMessage.fromMap('m1', const {
        'type': 'poll',
        'pollOptions': ['نعم', 'لا'],
        'pollVotes': {'a': 1, 'b': null, 'c': 'خطأ'},
      });

      // الصوت القديم رقمٌ مجرّد — يُقرأ قائمةً من واحد
      expect(m.pollVotes, {
        'a': [1]
      });
      expect(m.pollCounts, [0, 1]);
      expect(m.pollMulti, isFalse);
    });

    test('خيارٌ مكرّر في صوتٍ واحد لا يُضخّم عدّاده', () {
      // القواعد تحرس مفتاح صاحب الصوت لا شكل قيمته، فكتابةٌ مباشرة
      // بقائمةٍ مكرّرة كانت ترفع العدّاد بلا وجه حقّ
      final m = ChatMessage.fromMap('m1', const {
        'type': 'poll',
        'pollMulti': true,
        'pollOptions': ['نعم', 'لا'],
        'pollVotes': {
          'a': [0, 0, 0]
        },
      });

      expect(m.pollVotes, {
        'a': [0]
      });
      expect(m.pollCounts, [1, 0]);
      expect(m.pollVoterCount, 1);
    });

    test('صوتٌ قائمةً يُقرأ كما هو، والقيم الفاسدة فيه تُطرح', () {
      final m = ChatMessage.fromMap('m1', const {
        'type': 'poll',
        'pollMulti': true,
        'pollOptions': ['نعم', 'لا', 'ربما'],
        'pollVotes': {
          'a': [0, 2],
          'b': [1, 'خطأ'],
          'c': []
        },
      });

      expect(m.pollMulti, isTrue);
      expect(m.pollVotes, {
        'a': [0, 2],
        'b': [1]
      });
      expect(m.pollCounts, [1, 1, 1]);
    });

    test('مدّة صوتية غير رقمية تُقرأ فارغة', () {
      final m = ChatMessage.fromMap(
          'm1', const {'type': 'voice', 'durationMs': 'كثير'});
      expect(m.durationMs, isNull);
    });

    /// موجةُ الملاحظة الصوتية تأتي من وثيقةٍ قد تكون كُتبت بنسخةٍ أخرى
    /// من التطبيق — فتُقوَّم عند القراءة ولا تُسقط الرسالة، إذ الملاحظةُ
    /// تُسمَع وإن لم يُعرَف شكلُ صوتها.
    group('موجةُ الصوت', () {
      test('وما لا موجةَ له يُقرأ فارغاً — لا يُختلَق له شيء', () {
        expect(ChatMessage.fromMap('m1', const {'type': 'voice'}).waveform,
            isEmpty);
        // وقيمةٌ ليست قائمةً كذلك
        expect(
            ChatMessage.fromMap('m1', const {'type': 'voice', 'waveform': 5})
                .waveform,
            isEmpty);
      });

      test('والقيمةُ غيرُ الرقمية تُطرَح ولا تُسقط الرسالة', () {
        final m = ChatMessage.fromMap('m1', const {
          'type': 'voice',
          'waveform': [10, 'كثير', 20, null, 30]
        });
        expect(m.waveform, [10, 20, 30]);
      });

      test('وما خرج عن المدى يُقوَّم إلى طرفيه', () {
        final m = ChatMessage.fromMap('m1', const {
          'type': 'voice',
          'waveform': [-40, 0, 55, 100, 999]
        });
        expect(m.waveform, [0, 0, 55, 100, 100]);
      });

      test('**وما زاد على الحدّ يُقَصّ**: لا تُرسَم فقاعةٌ بألف عمود', () {
        final long = List<int>.filled(kWaveBars * 3, 50);
        final m = ChatMessage.fromMap(
            'm1', {'type': 'voice', 'waveform': long});
        expect(m.waveform.length, kWaveBars);
      });
    });

    test('وثيقة غرفة بلا أسماء أعضاء أو صورة لا تُسقط البناء', () {
      final r = ChatRoom.fromMap('r1', const {
        'type': 'circle',
        'members': ['me', 'a'],
        'memberNames': {'me': null},
      });

      expect(r.members, ['me', 'a']);
      expect(r.memberNames['me'], '');
      expect(r.image, isNull);
      expect(r.hasUnread('me'), isFalse);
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

    test('لا يبتلع الكلام العربي الملتصق بالرابط', () {
      expect(extractLinks('https://sh5e.appرائع'), ['https://sh5e.app']);
    });

    test('نصّ بلا روابط يعطي قائمة فارغة', () {
      expect(extractLinks('لا رابط هنا'), isEmpty);
    });
  });

  group('استيراد الملصقات', () {
    test('يشرح ما أُضيف وما رُفض ولماذا', () {
      const r = StickerImportResult(added: 3, tooLarge: 1, wrongType: 2);
      expect(r.message, contains('3'));
      expect(r.message, contains('٦٠٠ ك.ب'));
      expect(r.message, contains('غير مدعومة'));
      expect(r.isEmpty, isFalse);
    });

    test('تعذّر الحفظ سببٌ غير الصيغة غير المدعومة', () {
      const r = StickerImportResult(
          added: 0, tooLarge: 0, wrongType: 0, failed: 2);
      expect(r.isEmpty, isFalse);
      expect(r.message, contains('تعذّر حفظه'));
      expect(r.message, isNot(contains('غير مدعومة')));
    });

    test('لا اختيار = لا رسالة إضافة', () {
      const r = StickerImportResult(added: 0, tooLarge: 0, wrongType: 0);
      expect(r.isEmpty, isTrue);
      expect(r.message, 'لم تختر شيئاً');
    });
  });

  group('الرسالة المحوَّلة والفيديو', () {
    test('تُقرأ المحوَّلة محوَّلةً، وما سواها لا', () {
      final forwarded = ChatMessage.fromMap('m1', const {
        'senderId': 'u1',
        'text': 'منقول',
        'type': 'text',
        'forwarded': true,
      });
      expect(forwarded.forwarded, isTrue);

      // الرسائل القديمة بلا الحقل أصلاً — لا تُقرأ محوَّلة
      final plain = ChatMessage.fromMap('m2', const {
        'senderId': 'u1',
        'text': 'أصلية',
        'type': 'text',
      });
      expect(plain.forwarded, isFalse);
    });

    test('الفيديو يحمل رابطه ونوعه', () {
      final m = ChatMessage.fromMap('m3', const {
        'senderId': 'u1',
        'type': 'video',
        'mediaUrl': 'https://x/api/chat/media/abc.mp4?k=1',
      });
      expect(m.type, 'video');
      expect(m.mediaUrl, contains('.mp4'));
    });
  });
}
