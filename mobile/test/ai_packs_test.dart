import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/ai_access.dart';

/// باقاتُ الدقائق كما تصل التطبيقَ من الخادم.
///
/// **وأرقامٌ لا سطرُ نصّ**: السطرُ النصّيُّ القديم يُعرَض كما كُتب،
/// وهذه تُعرَض صفّاً ويُحسَب عليها. وصيغةُ الثمن تُكتَب هنا لا في
/// الخادم: «$3» لا «3.00 USD».
void main() {
  AiAccess from(List<Map<String, dynamic>> packs) =>
      AiAccess.fromJson({'packs': packs});

  test('تُقرأ الباقاتُ بترتيبها', () {
    final a = from([
      {'minutes': 100, 'price': 3, 'currency': 'USD', 'label': '١٠٠ دقيقة'},
      {'minutes': 1000, 'price': 18, 'currency': 'USD', 'label': ''},
    ]);
    expect(a.packs, hasLength(2));
    expect(a.packs.first.minutes, 100);
    expect(a.packs.last.price, 18);
    expect(a.hasPrice, isTrue);
  });

  test('الباقةُ بلا اسمٍ تُعرَض بدقائقها', () {
    final a = from([
      {'minutes': 300, 'price': 7, 'label': ''}
    ]);
    expect(a.packs.first.title, '300 دقيقة');
  });

  test('الثمنُ الصحيحُ بلا كسرٍ، والكسرُ بمنزلتين', () {
    final a = from([
      {'minutes': 100, 'price': 3, 'currency': 'USD'},
      {'minutes': 100, 'price': 3.5, 'currency': 'USD'},
      {'minutes': 100, 'price': 12, 'currency': 'ILS'},
    ]);
    expect(a.packs[0].priceLabel, '\$3');
    expect(a.packs[1].priceLabel, '\$3.50');
    expect(a.packs[2].priceLabel, '12 ILS');
  });

  /// فمن لا باقةَ عنده ولا سطرَ سعرٍ تقول له البوّابةُ «تواصلْ للسعر»
  test('بلا باقاتٍ ولا سطرٍ لا يُعرَض سعرٌ أصلاً', () {
    expect(const AiAccess().hasPrice, isFalse);
    expect(from(const []).hasPrice, isFalse);
  });
}
