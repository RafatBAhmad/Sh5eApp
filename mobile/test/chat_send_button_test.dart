import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/widgets/chat_send_button.dart';

/// **زرٌّ واحدٌ يقوم مقامَ زرّين — فله حالان وعلّةٌ بينهما.**
///
/// فما دام الحقلُ فارغاً فهو ميكروفون، ومتى كُتب فيه صار سهماً. وكانا
/// زرّين، فكان السهمُ يُكبَس والحقلُ فارغٌ فلا يقع شيء.
///
/// **وبضمِّهما حدثت علّةٌ لم تكن في الاثنين**: `_sendText` يُفرِغ الحقلَ
/// قبل أوّلِ انتظارٍ فيه، فيعود الزرُّ ميكروفوناً من فوره — وكبسةٌ
/// ثانيةٌ سريعةٌ على الموضع نفسِه تبدأ تسجيلاً لم يُطلَب. وهي لا تُرى
/// بالنظر: التسجيلُ يبدأ صامتاً.
void main() {
  // ساعةٌ تُحرَّك باليد: حارسُ الزرّ يقيس بالتاريخ، والتاريخُ لا
  // تُزيّفه ساعةُ الاختبار
  late DateTime clock;

  setUp(() => clock = DateTime(2026, 9, 30, 20, 0));

  Future<void> pump(
    WidgetTester tester,
    TextEditingController c, {
    required VoidCallback onSend,
    required VoidCallback onRecord,
    Duration guard = const Duration(milliseconds: 600),
  }) {
    return tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: ChatSendButton(
          controller: c,
          onSend: onSend,
          onRecord: onRecord,
          guard: guard,
          now: () => clock,
        ),
      ),
    ));
  }

  group('حالا الزرّ', () {
    testWidgets('**فارغٌ فميكروفون**', (tester) async {
      final c = TextEditingController();
      await pump(tester, c, onSend: () {}, onRecord: () {});
      expect(find.byIcon(Icons.mic), findsOneWidget);
      expect(find.byIcon(Icons.send), findsNothing);
    });

    testWidgets('**ومكتوبٌ فيه فسهم**', (tester) async {
      final c = TextEditingController(text: 'سلام');
      await pump(tester, c, onSend: () {}, onRecord: () {});
      expect(find.byIcon(Icons.send), findsOneWidget);
      expect(find.byIcon(Icons.mic), findsNothing);
    });

    /// وبياضٌ وحدَه ليس كتابةً — ولو عُدَّ لَبدا السهمُ ثمّ لم يُرسِل شيئاً
    testWidgets('والبياضُ وحدَه ليس كتابةً', (tester) async {
      final c = TextEditingController(text: '   \n  ');
      await pump(tester, c, onSend: () {}, onRecord: () {});
      expect(find.byIcon(Icons.mic), findsOneWidget);
    });

    /// و`pumpAndSettle` لازمٌ ههنا: `AnimatedSwitcher` يُبقي الأيقونةَ
    /// الخارجةَ في الشجرة ما دام التبديلُ جارياً، فتُعَدّ اثنتان
    testWidgets('ويتبدّل مع الحقل وحدَه', (tester) async {
      final c = TextEditingController();
      await pump(tester, c, onSend: () {}, onRecord: () {});
      expect(find.byIcon(Icons.mic), findsOneWidget);

      c.text = 'أ';
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.send), findsOneWidget);
      expect(find.byIcon(Icons.mic), findsNothing);

      c.clear();
      await tester.pumpAndSettle();
      expect(find.byIcon(Icons.mic), findsOneWidget);
      expect(find.byIcon(Icons.send), findsNothing);
    });
  });

  /// ومَكبِسُه ثمانٍ وأربعون نقطةً كما توصي مادّةُ التصميم — وكان
  /// ستّاً وأربعين، فرُدّ
  testWidgets('ومَكبِسُه لا ينقص عن ثمانٍ وأربعين', (tester) async {
    final c = TextEditingController();
    await pump(tester, c, onSend: () {}, onRecord: () {});
    final box = tester.getSize(find.byType(IconButton));
    expect(box.width, greaterThanOrEqualTo(48));
    expect(box.height, greaterThanOrEqualTo(48));
  });

  group('ما يقع بالكبس', () {
    testWidgets('السهمُ يُرسل ولا يُسجّل', (tester) async {
      var sent = 0, rec = 0;
      final c = TextEditingController(text: 'سلام');
      await pump(tester, c, onSend: () => sent++, onRecord: () => rec++);
      await tester.tap(find.byType(ChatSendButton));
      expect(sent, 1);
      expect(rec, 0);
    });

    testWidgets('والميكروفونُ يُسجّل ولا يُرسل', (tester) async {
      var sent = 0, rec = 0;
      final c = TextEditingController();
      await pump(tester, c, onSend: () => sent++, onRecord: () => rec++);
      await tester.tap(find.byType(ChatSendButton));
      expect(rec, 1);
      expect(sent, 0);
    });
  });

  group('حارسُ ما بعد الإرسال', () {
    /// وهذه هي العلّةُ بعينها: الإرسالُ يُفرِغ الحقلَ في حينه، فيصير
    /// الزرُّ ميكروفوناً قبل أن تنقضي الكبستان
    testWidgets('**فكبسةٌ ثانيةٌ سريعةٌ لا تبدأ تسجيلاً**', (tester) async {
      var sent = 0, rec = 0;
      final c = TextEditingController(text: 'سلام');
      await pump(tester, c,
          onSend: () {
            sent++;
            c.clear(); // كما يصنع `_sendText`: يُفرِغ قبل أوّل انتظار
          },
          onRecord: () => rec++);

      await tester.tap(find.byType(ChatSendButton));
      await tester.pumpAndSettle();
      expect(sent, 1);
      expect(find.byIcon(Icons.mic), findsOneWidget, reason: 'صار ميكروفوناً');

      clock = clock.add(const Duration(milliseconds: 200));
      await tester.tap(find.byType(ChatSendButton));
      expect(rec, 0, reason: 'الكبسةُ الثانيةُ في المهلة تُهمَل');
    });

    testWidgets('وإذا انقضت المهلةُ عاد الميكروفونُ يعمل', (tester) async {
      var rec = 0;
      final c = TextEditingController(text: 'سلام');
      await pump(tester, c,
          onSend: () => c.clear(), onRecord: () => rec++);

      await tester.tap(find.byType(ChatSendButton));
      await tester.pumpAndSettle();

      clock = clock.add(const Duration(seconds: 1));
      await tester.tap(find.byType(ChatSendButton));
      expect(rec, 1);
    });

    /// **ولا يحبس الحارسُ إرسالاً**: من أتبع رسالةً برسالةٍ سريعةٍ لا
    /// يُمنَع — فالحارسُ على التسجيل وحدَه
    testWidgets('ولا يُحبَس إرسالٌ في إثر إرسال', (tester) async {
      var sent = 0;
      final c = TextEditingController(text: 'أولى');
      await pump(tester, c,
          onSend: () {
            sent++;
            c.clear();
          },
          onRecord: () {});

      await tester.tap(find.byType(ChatSendButton));
      await tester.pumpAndSettle();

      c.text = 'ثانية';
      await tester.pumpAndSettle();
      await tester.tap(find.byType(ChatSendButton));
      expect(sent, 2);
    });

    /// **وحدُّ المهلة داخلٌ فيما تُجيزه**: الشرطُ `<` لا `<=`، فالكبسةُ
    /// على رأس الستّمئة تمرّ. ولولا اختبارُ الحدّ لَمرّ انقلابُه صامتاً
    testWidgets('وعلى رأس المهلة يمرّ', (tester) async {
      var rec = 0;
      final c = TextEditingController(text: 'سلام');
      await pump(tester, c, onSend: () => c.clear(), onRecord: () => rec++);

      await tester.tap(find.byType(ChatSendButton));
      await tester.pumpAndSettle();

      // دونها بجزءٍ واحدٍ يُمنَع
      clock = clock.add(const Duration(milliseconds: 599));
      await tester.tap(find.byType(ChatSendButton));
      expect(rec, 0);

      // وعليها بالتمام يمرّ
      clock = clock.add(const Duration(milliseconds: 1));
      await tester.tap(find.byType(ChatSendButton));
      expect(rec, 1);
    });

    /// ولا يمنع الميكروفونَ من لم يُرسِل شيئاً قطّ
    testWidgets('ومن لم يُرسِل لا حارسَ عليه', (tester) async {
      var rec = 0;
      final c = TextEditingController();
      await pump(tester, c, onSend: () {}, onRecord: () => rec++);
      await tester.tap(find.byType(ChatSendButton));
      await tester.tap(find.byType(ChatSendButton));
      expect(rec, 2);
    });
  });
}
