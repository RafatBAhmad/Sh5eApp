import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/plan_schedule.dart';

/// **أرقامُ المسار تُمحى، واختياراتُه لا تُمَسّ.**
///
/// كانت استمارةُ الخطة تبني `PlanTrack` حقلاً حقلاً مع كلِّ حرفٍ يُكتَب
/// في أيّ رقم، ونُسيت فيها ثلاثةُ حقول — الاتجاهُ والدورانُ ومكيالُ
/// القسمة — فكانت تسقط إلى أصلها كلّما لمسَ الشيخُ رقماً: يختار «نازل
/// ٣٠→١» ثمّ يكتب المدى فيعود «تلقائي»، بلا أن يُنبَّه، ولا يظهر ذلك
/// إلّا في جدولٍ خرج على غير ما أراد.
void main() {
  /// مسارٌ كلُّ اختيارٍ فيه على خلاف أصله — فما بقي منه فهو محفوظٌ
  /// بحكم الموضع لا بالصدفة
  const track = PlanTrack(
    enabled: true,
    unit: 'surah',
    from: 67,
    to: 114,
    pagesPerMeeting: 2.5,
    testsPerPart: 2,
    meetings: 40,
    startFrom: 'student',
    mode: 'quantity',
    amount: 3,
    amountUnit: 'memorized',
    splitBy: 'ayah',
    direction: 'desc',
    cycle: false,
  );

  test('الأرقامُ الجديدةُ تحلّ محلّ القديمة', () {
    final next =
        track.withNumbers(from: 1, to: 30, meetings: 12, amount: 5);
    expect(next.from, 1);
    expect(next.to, 30);
    expect(next.meetings, 12);
    expect(next.amount, 5);
  });

  test('**والفراغُ يمحو** — ما لا تفعله copyWith', () {
    final next = track.withNumbers(
      from: null,
      to: null,
      meetings: null,
      amount: null,
    );
    expect(next.from, isNull);
    expect(next.to, isNull);
    expect(next.meetings, isNull);
    expect(next.amount, isNull);

    // ولو كانت copyWith لَبقيت ٦٧ و١١٤ في الخطة بعد مسحهما
    expect(track.copyWith().from, 67);
  });

  test('**وما سوى الأرقامِ يبقى كما هو** — وهو موضعُ العطب', () {
    final next = track.withNumbers(
      from: 1,
      to: 30,
      meetings: null,
      amount: null,
    );

    expect(next.direction, 'desc', reason: 'الاتجاهُ لا يعود تلقائياً');
    expect(next.cycle, isFalse, reason: 'الموقوفُ لا يعود يدور');
    expect(next.splitBy, 'ayah', reason: 'المكيالُ لا يعود صفحةً');

    // وبقيّةُ الاختيارات معها
    expect(next.enabled, isTrue);
    expect(next.unit, 'surah');
    expect(next.pagesPerMeeting, 2.5);
    expect(next.testsPerPart, 2);
    expect(next.startFrom, 'student');
    expect(next.mode, 'quantity');
    expect(next.amountUnit, 'memorized');
  });

  /// حارسٌ على الغد: من زاد حقلاً في `PlanTrack` ولم يزده في
  /// `withNumbers` سقط ههنا — لا في جدولٍ يخرج على غير ما أراد شيخٌ
  /// بعد شهر.
  test('ولا حقلَ يسقط — تُقابَل الوثيقتان حقلاً حقلاً', () {
    final before = track.toJson();
    final after = track
        .withNumbers(from: 67, to: 114, meetings: 40, amount: 3)
        .toJson();
    expect(after, before);
  });
}
