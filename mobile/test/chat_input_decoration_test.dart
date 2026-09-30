import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/utils/theme.dart';
import 'package:sh5eapp/widgets/chat_input_decoration.dart';

/// **«مربّع الرسالة مفصولٌ عن محيطه» — إطارٌ لم يكن من الشاشة.**
///
/// شكا صاحبُ التطبيق من صندوقٍ حول حقل الكتابة: رماديٍّ ساكناً، وأخضرَ
/// بثخنِ نقطتين عند الكتابة. وكان الحقلُ يُلغي `border` وحدَه —
/// والسمةُ العامّةُ تُعيده من `enabledBorder` و`focusedBorder`.
///
/// **وعودتُه لا تُسقط شيئاً**: لا خطأَ ولا تحذير، إنّما صندوقٌ يعود
/// فيُرى. فيُحرَس بما يُقرأ من `InputDecorator` بعد أن تُطبَّق السمةُ
/// عليه — لا بما كُتب في الثابت، فذاك يشهد لنفسه.
void main() {
  /// ما استقرّت عليه الزينةُ بعد أن خالطتها السمة — وهو المعوَّل عليه
  InputDecoration resolved(WidgetTester tester) =>
      tester.widget<InputDecorator>(find.byType(InputDecorator)).decoration;

  Future<void> pumpField(WidgetTester tester, ThemeData theme) async {
    await tester.pumpWidget(MaterialApp(
      theme: theme,
      home: Scaffold(
        body: TextField(decoration: chatFieldDecoration),
      ),
    ));
  }

  for (final mode in [
    ('النهاريّة', AppTheme.lightTheme),
    ('الليليّة', AppTheme.darkTheme),
  ]) {
    group('السمةُ ${mode.$1}', () {
      testWidgets('**فلا إطارَ في الأحوال الستّ**', (tester) async {
        await pumpField(tester, mode.$2);
        final d = resolved(tester);
        expect(d.border, InputBorder.none);
        expect(d.enabledBorder, InputBorder.none);
        expect(d.focusedBorder, InputBorder.none);
        expect(d.disabledBorder, InputBorder.none);
        expect(d.errorBorder, InputBorder.none);
        expect(d.focusedErrorBorder, InputBorder.none);
      });

      /// **وعند الكتابة خاصّةً**: `focusedBorder` في السمة أخضرُ بثخنِ
      /// نقطتين، وهو الصندوقُ الذي رآه صاحبُ التطبيق في صورته
      testWidgets('**ولا عند الكتابة فيه**', (tester) async {
        await pumpField(tester, mode.$2);
        await tester.tap(find.byType(TextField));
        await tester.pumpAndSettle();
        final decorator =
            tester.widget<InputDecorator>(find.byType(InputDecorator));
        // ويُشهَد أنّ الحقلَ بلغ حالَ الكتابة فعلاً، وإلّا فالاختبارُ
        // يُعيد قراءةَ الحال الأولى ويحسبها الثانية
        expect(decorator.isFocused, isTrue);
        expect(decorator.decoration.focusedBorder, InputBorder.none);
        expect(decorator.decoration.border, InputBorder.none);
      });

      /// ولا يُطلى الحقلُ: الكبسولةُ من تحته هي المُلوَّنة، فطلاؤه
      /// يرسم فيها مربّعاً ثانياً
      testWidgets('ولا طلاءَ عليه دون كبسولته', (tester) async {
        await pumpField(tester, mode.$2);
        expect(resolved(tester).filled, isFalse);
      });
    });
  }

  /// **والسمةُ نفسُها تُشهَد على الضدّ**: لولا أنّها تُؤطِّر لَما كان
  /// لهذا الحارس معنى، ولَمرَّ حذفُ الإلغاءات كلِّها سالماً
  testWidgets('**وحقلٌ بلا هذه الزينة يُؤطَّر — فالحارسُ يحرس شيئاً**',
      (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: const Scaffold(body: TextField()),
    ));
    final d =
        tester.widget<InputDecorator>(find.byType(InputDecorator)).decoration;
    expect(d.enabledBorder, isNot(InputBorder.none));
    expect(d.focusedBorder, isNot(InputBorder.none));
    expect(d.filled, isTrue);
  });

}
