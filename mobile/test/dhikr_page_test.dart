import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:sh5eapp/models/dhikr.dart';
import 'package:sh5eapp/providers/dhikr_provider.dart';
import 'package:sh5eapp/screens/dhikr/dhikr_items_screen.dart';

/// شاشةُ الأذكار: **ذكرٌ واحدٌ ملءَ الشاشة، والشاشةُ كلُّها مسبحة**.
///
/// وهذه الأحكامُ الأربعةُ هي التي تفرّق الشاشةَ الجديدةَ عن القائمة التي
/// كانت قبلها، فلو انتُكست واحدةٌ منها رجعَ البابُ إلى ما كان عليه وهو
/// لا يُرى في مراجعةِ شيفرة: الصفحةُ أصلاً، والمسبحةُ تعدّ **صاعدةً**،
/// والانتقالُ عند تمامِ العدد، والمصدرُ والفضلُ ظاهرانِ لا مخبوءان.
void main() {
  Dhikr dhikr(
    String key,
    String text,
    int repeat, {
    String source = '',
    String virtue = '',
  }) =>
      Dhikr.fromJson({
        'key': key,
        'category': 'morning',
        'text': text,
        'repeat': repeat,
        'source': source,
        'virtue': virtue,
      });

  Future<DhikrProvider> pump(WidgetTester tester, List<Dhikr> items) async {
    final provider = DhikrProvider()
      ..seedForTest(
        DhikrBundle(
          categories: [
            DhikrCategory.fromJson({'key': 'morning', 'title': 'الصباح'}),
          ],
          items: items,
        ),
      );

    await tester.pumpWidget(
      ChangeNotifierProvider<DhikrProvider>.value(
        value: provider,
        child: const MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: DhikrItemsScreen(
              categoryKey: 'morning',
              categoryName: 'أذكار الصباح',
            ),
          ),
        ),
      ),
    );
    // إطارٌ ثانٍ: `load()` يُطلَب في `addPostFrameCallback`
    await tester.pump();
    return provider;
  }

  testWidgets('الأصلُ صفحةٌ لكلِّ ذكر لا قائمةٌ تُمرَّر', (tester) async {
    await pump(tester, [
      dhikr('a', 'الذكر الأول', 3),
      dhikr('b', 'الذكر الثاني', 3),
    ]);

    expect(find.text('الذكر الأول'), findsOneWidget);
    expect(find.text('الذكر الثاني'), findsNothing);
  });

  testWidgets('والمسبحةُ تعدّ صاعدةً من صفرٍ إلى العدد', (tester) async {
    await pump(tester, [
      dhikr('a', 'الذكر الأول', 3),
      dhikr('b', 'الذكر الثاني', 3),
    ]);

    // صفرٌ في الدائرة، والعددُ المطلوبُ إلى جانبها
    expect(find.text('0'), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
    expect(find.text('عدد مرّات الذكر'), findsOneWidget);

    await tester.tap(find.text('الذكر الأول'));
    await tester.pump();

    expect(find.text('1'), findsOneWidget);
    expect(find.text('0'), findsNothing);
    // والمطلوبُ لا يتغيّر بالكبس
    expect(find.text('3'), findsOneWidget);
  });

  testWidgets('وإذا تمّ العددُ انتقلت إلى الذكر الذي بعده', (tester) async {
    await pump(tester, [
      dhikr('a', 'الذكر الأول', 2),
      dhikr('b', 'الذكر الثاني', 2),
    ]);

    expect(find.text('الذكر الثاني'), findsNothing);

    await tester.tap(find.text('الذكر الأول'));
    await tester.pump();
    await tester.tap(find.text('الذكر الأول'));

    // المهلةُ قبل القلب `Timer` لا حركةُ رسم، و`pumpAndSettle` إنّما
    // يُقدّم الزمنَ ما دام في الأفق إطارٌ مجدول — فلو اكتُفي به لم
    // تبلغ الساعةُ المهلةَ ولم يقع القلب. فيُقدَّم الزمنُ صراحةً أوّلاً
    await tester.pump(const Duration(milliseconds: 700));
    await tester.pumpAndSettle();

    expect(find.text('الذكر الثاني'), findsOneWidget);
  });

  testWidgets('والرجوعُ من التصفّحِ الرأسيِّ يُعيدنا إلى ذكرِنا',
      (tester) async {
    await pump(tester, [
      dhikr('a', 'الذكر الأول', 3),
      dhikr('b', 'الذكر الثاني', 3),
      dhikr('c', 'الذكر الثالث', 3),
    ]);

    await tester.tap(find.byTooltip('التالي'));
    await tester.pumpAndSettle();
    expect(find.text('الذكر الثاني'), findsOneWidget);

    await tester.tap(find.text('التصفّح الرأسيّ'));
    await tester.pumpAndSettle();
    // في القائمةِ تُعرَض الأذكارُ كلُّها
    expect(find.text('الذكر الأول'), findsOneWidget);
    expect(find.text('الذكر الثالث'), findsOneWidget);

    await tester.tap(find.text('صفحةً صفحة'));
    await tester.pumpAndSettle();

    // ولو عاد المسيّرُ إلى الأولى و`_at` على الثانية لَعُدَّ الذكرُ
    // المعروضُ بعدّادِ ذكرٍ غيرِه
    expect(find.text('الذكر الثاني'), findsOneWidget);
    expect(find.text('الذكر الأول'), findsNothing);
  });

  testWidgets('والمصدرُ والفضلُ ظاهرانِ بين معقوفتَين', (tester) async {
    await pump(tester, [
      dhikr(
        'a',
        'الذكر الأول',
        3,
        source: 'الإخلاص: ١ - ٤',
        virtue: 'من قالها ثلاثاً كفاه الله',
      ),
    ]);

    // ولا يُخبّآن خلفَ كبسة: الذاكرُ يعرف ما يقرأ ولِمَ يقرأ بلا طلب
    expect(find.text('[الإخلاص: ١ - ٤]'), findsOneWidget);
    expect(find.text('[من قالها ثلاثاً كفاه الله]'), findsOneWidget);
  });
}
