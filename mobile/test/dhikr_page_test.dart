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
/// لا يُرى في مراجعةِ شيفرة.
void main() {
  Dhikr dhikr(
    String key,
    String text,
    int repeat, {
    String source = '',
  }) =>
      Dhikr.fromJson({
        'key': key,
        'category': 'morning',
        'text': text,
        'repeat': repeat,
        'source': source,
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

  testWidgets('والدائرةُ تُري ما بقي لا ما مضى', (tester) async {
    await pump(tester, [
      dhikr('a', 'الذكر الأول', 3),
      dhikr('b', 'الذكر الثاني', 3),
    ]);

    expect(find.text('3'), findsOneWidget);

    await tester.tap(find.text('الذكر الأول'));
    await tester.pump();

    expect(find.text('2'), findsOneWidget);
    expect(find.text('3'), findsNothing);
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
    await tester.pumpAndSettle();

    expect(find.text('الذكر الثاني'), findsOneWidget);
  });

  testWidgets('والدليلُ خلفَ كبسةٍ لا يُزاحم النصّ', (tester) async {
    await pump(tester, [
      dhikr('a', 'الذكر الأول', 3, source: 'رواه البخاري'),
    ]);

    expect(find.text('رواه البخاري'), findsNothing);

    await tester.tap(find.text('إظهار الدليل'));
    await tester.pumpAndSettle();

    expect(find.text('رواه البخاري'), findsOneWidget);
  });
}
