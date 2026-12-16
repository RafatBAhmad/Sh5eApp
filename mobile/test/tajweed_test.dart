import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/tajweed.dart';

/// تحليلُ التجويد كما يصل إلى الطالب.
///
/// **والمقصودُ هنا الكلامُ لا الحساب**: الحسابُ في الخادم ومعه
/// اختباراتُه، وهذه تحرس أن يُقال للطالب ما قِيسَ لا أكثر — فمن قيل له
/// «تجويدُك سليم» وإنما قِيسَ مدُّه فقد غُشّ.
void main() {
  Map<String, dynamic> report({
    bool calibrated = true,
    int judged = 1,
    List<Map<String, dynamic>> findings = const [],
  }) =>
      {
        'measures': ['madd'],
        'calibrated': calibrated,
        'beat': 100,
        'judged': judged,
        'skipped': 0,
        'findings': findings,
      };

  const madd = {
    'index': 28,
    'word': 'ٱلضَّآلِّينَ',
    'label': 'مدٌّ لازم',
    'harakat': 6,
    'shortByHarakat': 4,
  };

  group('ما يُقال للطالب', () {
    test('لا يُقال «تجويدُك سليم» وإنما «مدودُك موفّاة»', () {
      final r = TajweedReport.fromJson(report());
      expect(r.verdict.contains('مدود'), isTrue);
      expect(r.verdict.contains('تجويد'), isFalse);
      expect(r.measures, ['madd']);
    });

    test('تلاوةٌ لم يُقَس عليها إيقاعٌ لا يُحكَم عليها', () {
      final r = TajweedReport.fromJson(report(calibrated: false));
      expect(r.calibrated, isFalse);
      expect(r.verdict.contains('أحسنت'), isFalse);
    });

    test('مقطعٌ لا مدَّ فيه يُقال فيه ذلك لا «أحسنت»', () {
      final r = TajweedReport.fromJson(report(judged: 0));
      expect(r.verdict, contains('لا مدَّ'));
    });

    test('ما قُصِّر يُعَدّ', () {
      final r = TajweedReport.fromJson(report(findings: [madd]));
      expect(r.findings, hasLength(1));
      expect(r.findings.first.harakat, 6);
      expect(r.verdict, contains('1'));
    });
  });

  group('الحركاتُ تُثنّى وتُجمَع', () {
    test('حركةٌ وحركتان وحركات', () {
      expect(TajweedFinding.harakatText(1), 'حركةً واحدة');
      expect(TajweedFinding.harakatText(2), 'حركتين');
      expect(TajweedFinding.harakatText(4), '4 حركات');
    });

    /// فـ«قصّرتَ ٢ حركة» ليست عربية، والطالبُ يقرؤها لا الحاسوب
    test('الشرحُ يذكر المقدارَ والتقصيرَ معاً بلا أرقامٍ عارية', () {
      final f = TajweedFinding.fromJson(Map<String, dynamic>.from(madd));
      expect(f.how, contains('مدٌّ لازم'));
      expect(f.how, contains('حركات'));
      expect(f.how.contains('6 حركة'), isFalse);
    });
  });

  /// وورقةُ الخطأ نفسُها تعرضه: بابٌ واحدٌ للتنقّل لا بابان
  test('المدُّ يُعرَض في ورقة الخطأ بنوعه وبشرحه الخاصّ', () {
    final f = TajweedFinding.fromJson(Map<String, dynamic>.from(madd));
    final word = f.asWord;
    expect(word.type, 'madd');
    expect(word.index, 28);
    expect(word.display, 'ٱلضَّآلِّينَ');
    expect(word.note, f.how);
    expect(word.isOk, isFalse);
  });
}
