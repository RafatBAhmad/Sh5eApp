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

  // ——— النموذج الصوتيّ «معلّم القرآن» ———

  test('خطأُ النموذج يُقرأ ويُشرَح بعبارةِ الطالب لا برمزِ الخدمة', () {
    final e = TajweedError.fromJson({
      'kind': 'tajweed',
      'how': 'delete',
      'rule': 'الغنّة',
      'ruleNote': 'غنّةٌ بمقدار حركتين',
      'expected': 'نّ',
      'said': 'ن',
      'ayah': 2,
      'wordIndex': 3,
    });
    expect(e.title, 'الغنّة');
    expect(e.what, 'تركتَه');
    expect(e.explanation, contains('المطلوب «نّ» وقلتَ «ن»'));
    expect(e.explanation, contains('غنّةٌ بمقدار حركتين'));
    final w = e.asWord;
    expect(w.index, 3);
    expect(w.note, e.explanation);
  });

  test('بلا اسمِ حكمٍ يُسمّى الخطأُ بنوعه', () {
    expect(TajweedError.fromJson({'kind': 'letter'}).title, 'حرفٌ لم يُصَبْ');
    expect(
        TajweedError.fromJson({'kind': 'tashkeel'}).title, 'حركةٌ لم تُصَبْ');
    expect(TajweedError.fromJson({'kind': 'tajweed'}).title, 'حكمُ تجويد');
  });

  test('حكمُ النموذج لا يُقال فيه «تجويدُك سليم» بل ما كُشِف', () {
    final clean = TajweedReport.fromJson({
      'engine': 'muaalem',
      'measures': ['phoneme', 'sifat', 'tajweed'],
      'errors': <dynamic>[],
    });
    expect(clean.isMuaalem, isTrue);
    expect(clean.verdict, contains('لم يُكشَفْ خطأ'));

    final some = TajweedReport.fromJson({
      'engine': 'muaalem',
      'errors': [
        {'kind': 'letter'},
        {'kind': 'tajweed'},
      ],
    });
    expect(some.errors.length, 2);
    expect(some.verdict, contains('2'));
  });

  test('من سمّع غيرَ ما اختار لا تُعرَض عليه أخطاءُ موضعٍ آخر', () {
    final r = TajweedReport.fromJson({
      'engine': 'muaalem',
      'elsewhere': true,
      'note': 'ما تلوتَه يقع في موضعٍ آخر من المصحف',
      'errors': [
        {'kind': 'letter'},
      ],
    });
    expect(r.elsewhere, isTrue);
    expect(r.verdict, 'ما تلوتَه يقع في موضعٍ آخر من المصحف');
  });

  test('المحرّكُ الافتراضيُّ محرّكُ الزمن ولا أخطاءَ صوتيةً فيه', () {
    final r = TajweedReport.fromJson({'calibrated': true, 'judged': 3});
    expect(r.engine, 'timing');
    expect(r.isMuaalem, isFalse);
    expect(r.errors, isEmpty);
    expect(r.verdict, contains('مدودُك'));
  });
}
