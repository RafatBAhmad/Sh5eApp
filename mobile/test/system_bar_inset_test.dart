import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/services/quran_text_service.dart';
import 'package:sh5eapp/widgets/ayah_picker.dart';
import 'package:sh5eapp/widgets/common.dart';

/// **ما لا يبلغه الإصبعُ كالمعدوم.**
///
/// يرسم التطبيقُ من حافةٍ إلى حافة (`SystemUiMode.edgeToEdge`)، فشريطُ
/// تنقّل Android يعلو الصفحةَ ولا يُزيحها. وزرُّ «اخترتُ هذه الآيات» في
/// منتقي الآيات كان آخرَ عمودٍ مثبَّتٍ لا يُمرَّر، فوقع نصفُه تحت
/// الشريط: يُرى ولا يُكبَس. و`useSafeArea` في `showModalBottomSheet` لا
/// تتّقي إلّا الأعلى والجانبين — هكذا كُتبت — فلا تُغني عن اتّقاء الأسفل.
///
/// وتُنزَل الحافّةُ على النافذة نفسِها (`tester.view`) لا في `MediaQuery`
/// فوق `MaterialApp`: الأخيرةُ يستبدلها التطبيقُ بما يقرأه من النافذة،
/// فيمضي الاختبارُ على شاشةٍ بلا شريطٍ أصلاً ويُجيز ما كان يُقصّ.
void main() {
  const double systemBar = 48;

  // مصحفٌ صغيرٌ يُتبنّى بدل الأصل: الاختبارُ في موضع الزرّ لا في النصّ،
  // وقراءةُ مليونين ونصفٍ من الحروف في عزلةٍ أخرى لا تلزمه
  setUpAll(() {
    QuranTextService.instance.adopt({
      'surahs': [
        {'n': 1, 'name': 'الفاتحة', 'ayahs': 7, 'page': 1},
      ],
      'uthmani': [for (var i = 0; i < 7; i++) 'آيةٌ $i من الفاتحة'],
      'simple': [for (var i = 0; i < 7; i++) 'ايه $i من الفاتحه'],
      'license': '',
      'basmalaWords': 4,
    });
  });

  void withSystemBar(WidgetTester tester) {
    tester.view.devicePixelRatio = 1.0;
    tester.view.physicalSize = const Size(400, 800);
    tester.view.padding = const FakeViewPadding(bottom: systemBar);
    tester.view.viewPadding = const FakeViewPadding(bottom: systemBar);
    addTearDown(tester.view.reset);
  }

  Widget host(Widget child) => MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: child,
        ),
      );

  testWidgets('زرُّ تأكيد الاختيار لا يقع تحت شريط التنقّل', (tester) async {
    withSystemBar(tester);

    await tester.pumpWidget(
      host(
        Builder(
          builder: (context) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () => showAyahPicker(context),
                child: const Text('افتح'),
              ),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('افتح'));
    // ولا `pumpAndSettle`: القائمةُ تُفتح بحركةٍ ثم تَسكن، وتُنتظَر
    // بنبضاتٍ معدودة
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    // تُختار سورةٌ ليظهر الزرّ — القائمةُ أوّلاً ثم مدى الآيات
    await tester.tap(find.text('الفاتحة').first);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    final button = find.textContaining('اخترتُ هذه');
    expect(button, findsOneWidget);

    expect(
      tester.getBottomLeft(find.byType(ElevatedButton).last).dy,
      lessThanOrEqualTo(800 - systemBar),
      reason: 'الزرُّ يمتدّ تحت شريط النظام فلا يُكبَس آخرُه',
    );
  });

  testWidgets('padSafeBottom يزيد الحافّةَ السفليّة بقدر الشريط وحده',
      (tester) async {
    withSystemBar(tester);

    late EdgeInsets got;
    await tester.pumpWidget(
      host(
        Builder(
          builder: (context) {
            got = padSafeBottom(context, const EdgeInsets.fromLTRB(16, 8, 16, 28));
            return const SizedBox.shrink();
          },
        ),
      ),
    );

    expect(got.bottom, 28 + systemBar);
    expect(got.top, 8);
    expect(got.left, 16);
    expect(got.right, 16);
  });

  testWidgets('ولا يُحسَب الشريطُ مرّتين إن تولّاه شريطُ تبويبٍ سفليّ',
      (tester) async {
    withSystemBar(tester);

    late EdgeInsets got;
    await tester.pumpWidget(
      host(
        Scaffold(
          body: Builder(
            builder: (context) {
              got = padSafeBottom(context, const EdgeInsets.all(12));
              return const SizedBox.shrink();
            },
          ),
          bottomNavigationBar: BottomNavigationBar(
            items: const [
              BottomNavigationBarItem(icon: Icon(Icons.home), label: 'أ'),
              BottomNavigationBarItem(icon: Icon(Icons.list), label: 'ب'),
            ],
          ),
        ),
      ),
    );

    // `Scaffold` يُصفّر حافّةَ الأسفل لجسم الصفحة متى حملها الشريط
    expect(got.bottom, 12);
  });
}
