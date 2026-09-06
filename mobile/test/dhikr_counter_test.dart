import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/dhikr.dart';
import 'package:sh5eapp/providers/dhikr_provider.dart';

/// المسبحة: كبسةٌ تعدّ، وتقف عند العدد، وإعادةٌ تُصفّر.
void main() {
  // الحفظ على القرص يمرّ بـpath_provider، وهو غائبٌ في اختبار الوحدة —
  // والخدمةُ تبتلع تعذّرَه عمداً (العدّاد راحةٌ لا سجلّ)، فلا يُفشل هذا
  TestWidgetsFlutterBinding.ensureInitialized();

  Dhikr dhikr(String key, int repeat) => Dhikr.fromJson({
        'key': key,
        'category': 'morning',
        'text': 'ذكر',
        'repeat': repeat,
      });

  DhikrProvider provider({Map<String, int>? counters}) {
    final p = DhikrProvider();
    p.seedForTest(
      DhikrBundle(
        categories: [
          DhikrCategory.fromJson({'key': 'morning', 'title': 'الصباح'}),
        ],
        items: [dhikr('a', 3), dhikr('b', 1)],
      ),
      counters: counters,
    );
    return p;
  }

  test('الكبسةُ تزيد واحداً', () {
    final p = provider();
    expect(p.countOf('a'), 0);
    p.tap(dhikr('a', 3));
    expect(p.countOf('a'), 1);
  });

  test('وتقف عند العدد فلا تتجاوزه', () {
    final p = provider();
    final d = dhikr('a', 3);
    for (var i = 0; i < 10; i++) {
      p.tap(d);
    }
    expect(p.countOf('a'), 3);
    expect(p.isDone(d), isTrue);
  });

  test('وذكرٌ لم يُكبس ليس تامّاً', () {
    final p = provider();
    expect(p.isDone(dhikr('a', 3)), isFalse);
  });

  test('«ما تمّ في الباب» يعدّ التامّ وحده', () {
    final p = provider(counters: {'a': 3});
    expect(p.doneIn('morning'), 1);

    p.tap(dhikr('b', 1));
    expect(p.doneIn('morning'), 2);
  });

  test('الإعادةُ تُصفّر ذكراً واحداً', () {
    final p = provider(counters: {'a': 2, 'b': 1});
    p.resetOne('a');
    expect(p.countOf('a'), 0);
    expect(p.countOf('b'), 1);
  });

  test('وإعادةُ البابِ تُصفّره كلَّه', () {
    final p = provider(counters: {'a': 2, 'b': 1});
    p.resetCategory('morning');
    expect(p.countOf('a'), 0);
    expect(p.countOf('b'), 0);
    expect(p.doneIn('morning'), 0);
  });
}
