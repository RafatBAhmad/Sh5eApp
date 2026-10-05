import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/utils/meeting_days.dart';

/// **تواريخُ اللقاءات كما تُعرَض لصاحب الخطة قبل أن يحفظ.**
///
/// وهي صورةٌ من حساب الخادم (`meetingDates.js`)، تُرى قبل الحفظ لا
/// بعده: يختار الأيامَ والمدى فيرى كم لقاءً يسعها الفصل.
///
/// **ومزلّتُها `DateTime.weekday`**: يبدأ بالاثنين (١) وينتهي بالأحد
/// (٧)، ومفاتيحُنا تبدأ بالأحد كما في الخادم. فطرحُ رقمٍ من رقمٍ يُزيح
/// الأيامَ كلَّها يوماً — ولا يُسقط ذلك شيئاً يُرى: تواريخُ تُعرَض
/// وتبدو سليمةً وهي ليست أيامَ الحلقة.
void main() {
  // فصلُ صاحب الدار: من ١/١٠ إلى ١/١١ ٢٠٢٦، ثلاثاءُ وخميس
  final start = DateTime(2026, 10, 1);
  final end = DateTime(2026, 11, 1);
  const days = ['tuesday', 'thursday'];

  String ymd(DateTime d) =>
      '${d.year}-${d.month.toString().padLeft(2, '0')}'
      '-${d.day.toString().padLeft(2, '0')}';

  group('تواريخُ اللقاءات', () {
    test('**فتسعةُ لقاءاتٍ بين أوّلِ تشرينَ وأوّلِ ثاني تشرين**', () {
      final out = meetingDatesIn(start: start, end: end, days: days);
      expect(out, hasLength(9));
      expect(ymd(out.first), '2026-10-01'); // خميس — وهو يومُ البدء
      expect(ymd(out.last), '2026-10-29');
    });

    /// **وهذا هو الحارسُ على ترجمة `DateTime.weekday`**: كلُّ تاريخٍ
    /// خارجٍ لا بدّ أن يكون ثلاثاءً أو خميساً
    test('**وكلُّ تاريخٍ من أيام الجدول لا من غيرها**', () {
      final out = meetingDatesIn(start: start, end: end, days: days);
      for (final d in out) {
        expect([DateTime.tuesday, DateTime.thursday], contains(d.weekday),
            reason: ymd(d));
      }
    });

    test('ويومُ النهاية نفسُه معدودٌ إن وافق', () {
      final out = meetingDatesIn(
          start: start, end: DateTime(2026, 10, 29), days: days);
      expect(ymd(out.last), '2026-10-29');
    });

    test('ويومُ البدء نفسُه لقاءٌ إن وافق', () {
      // ٦/١٠ ثلاثاء
      final out = meetingDatesIn(
          start: DateTime(2026, 10, 6), end: end, days: days);
      expect(ymd(out.first), '2026-10-06');
    });

    test('ونهايةٌ قبل البدء لا لقاءَ فيها', () {
      expect(meetingDatesIn(start: end, end: start, days: days), isEmpty);
    });

    test('وبلا أيامٍ أو بلا مدىً لا تُخترَع تواريخ', () {
      expect(meetingDatesIn(start: start, end: end, days: const []), isEmpty);
      expect(meetingDatesIn(start: null, end: end, days: days), isEmpty);
      expect(meetingDatesIn(start: start, end: null, days: days), isEmpty);
    });

    test('والحدُّ يقصُر القائمةَ ولا يُطيلها', () {
      expect(meetingDatesIn(start: start, end: end, days: days, limit: 3),
          hasLength(3));
    });
  });

  group('مفتاحُ اليوم', () {
    /// وهو الحارسُ على الترجمة نفسِها: `DateTime.weekday` يبدأ
    /// بالاثنين (١) وينتهي بالأحد (٧)، ومفاتيحُنا تبدأ بالأحد. فطرحٌ
    /// أو باقي قسمةٍ يُزيح الأسبوعَ كلَّه يوماً
    test('**فكلُّ يومٍ من الأسبوع يُسمّى باسمه**', () {
      // ٤/١٠/٢٠٢٦ أحد، وما بعده تِباعاً
      const expected = [
        'sunday',
        'monday',
        'tuesday',
        'wednesday',
        'thursday',
        'friday',
        'saturday',
      ];
      for (var i = 0; i < 7; i += 1) {
        expect(weekDayKey(DateTime(2026, 10, 4 + i)), expected[i]);
      }
    });
  });

  group('تنقيةُ الأيام', () {
    test('**فيُقبل اليومُ مجرّداً وبجدوله**', () {
      expect(normaliseDays(['tuesday', {'day': 'thursday'}]),
          {'tuesday', 'thursday'});
    });

    test('وما ليس يوماً يُطرَح، والمكرَّرُ يُوحَّد', () {
      expect(normaliseDays(['tuesday', 'tuesday', 'ليس يوماً', '']),
          {'tuesday'});
    });

    test('وحروفٌ كبيرةٌ أو فراغٌ حولها لا تمنع', () {
      expect(normaliseDays([' Thursday ', 'SUNDAY']), {'thursday', 'sunday'});
    });

    test('ولا أيامَ فلا شيء', () {
      expect(normaliseDays(null), isEmpty);
      expect(normaliseDays(const []), isEmpty);
    });
  });

  group('كم يسعه الفصل', () {
    test('**تسعةٌ على يومين، وأربعةٌ على يومٍ واحد**', () {
      expect(meetingsFitting(start: start, end: end, days: days), 9);
      expect(meetingsFitting(start: start, end: end, days: ['tuesday']), 4);
      expect(meetingsFitting(start: start, end: end, days: ['thursday']), 5);
    });

    test('وبلا ما يُحسَب فصفر', () {
      expect(meetingsFitting(start: start, end: null, days: days), 0);
      expect(meetingsFitting(start: start, end: end, days: const []), 0);
    });
  });
}
