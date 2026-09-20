import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/dhikr.dart';

/// الأذكار: قراءةُ الأصل المرفق، ودمجُ ما يأتي من الخادم.
///
/// والدمجُ هو موضع الخطر: المزامنة ناقصة — الخادم يردّ ما تغيّر وحده —
/// فمن استبدل المجموعةَ بما جاء محا كلَّ الأذكار بردٍّ فارغ.
void main() {
  Map<String, dynamic> item(String key, {
    String category = 'morning',
    int repeat = 1,
    String text = 'ذكر',
    bool active = true,
    int order = 1,
  }) =>
      {
        'key': key,
        'category': category,
        'text': text,
        'repeat': repeat,
        'isActive': active,
        'order': order,
      };

  group('الدمج بعد المزامنة', () {
    final base = DhikrBundle(
      version: 1,
      categories: [
        DhikrCategory.fromJson({'key': 'morning', 'title': 'الصباح'}),
      ],
      items: [
        Dhikr.fromJson(item('a1')),
        Dhikr.fromJson(item('a2')),
      ],
      syncedAt: '2026-01-01T00:00:00.000Z',
    );

    test('ردٌّ فارغ لا يمحو شيئاً', () {
      final merged = base.mergedWith();
      expect(merged.items, hasLength(2));
      expect(merged.categories, hasLength(1));
      expect(merged.syncedAt, base.syncedAt);
    });

    test('الجديد يُضاف والمُطابق يُستبدَل بمفتاحه', () {
      final merged = base.mergedWith(
        items: [
          Dhikr.fromJson(item('a1', text: 'ذكرٌ مُصحَّح')),
          Dhikr.fromJson(item('a3')),
        ],
        syncedAt: '2026-02-01T00:00:00.000Z',
      );

      expect(merged.items, hasLength(3));
      expect(merged.items.firstWhere((i) => i.key == 'a1').text,
          'ذكرٌ مُصحَّح');
      expect(merged.syncedAt, '2026-02-01T00:00:00.000Z');
    });

    test('وختمُ المزامنة لا يُمحى إن لم يأتِ جديد', () {
      final merged = base.mergedWith(items: [Dhikr.fromJson(item('a3'))]);
      expect(merged.syncedAt, base.syncedAt);
    });
  });

  group('العرض', () {
    final bundle = DhikrBundle(
      categories: [
        DhikrCategory.fromJson({'key': 'evening', 'title': 'المساء', 'order': 20}),
        DhikrCategory.fromJson({'key': 'morning', 'title': 'الصباح', 'order': 10}),
        DhikrCategory.fromJson({'key': 'empty', 'title': 'بابٌ خالٍ', 'order': 5}),
        DhikrCategory.fromJson(
            {'key': 'off', 'title': 'مُطفأ', 'isActive': false, 'order': 1}),
      ],
      items: [
        Dhikr.fromJson(item('m1', category: 'morning', order: 2)),
        Dhikr.fromJson(item('m0', category: 'morning', order: 1)),
        Dhikr.fromJson(item('e1', category: 'evening')),
        Dhikr.fromJson(item('o1', category: 'off')),
        Dhikr.fromJson(item('x1', category: 'morning', active: false)),
      ],
    );

    test('الأبواب بترتيبها، والخالي والمُطفأ لا يُعرَضان', () {
      final keys = bundle.visibleCategories.map((c) => c.key).toList();
      expect(keys, ['morning', 'evening']);
    });

    test('أذكارُ الباب بترتيبها، والمُطفأ منها لا يُعدّ', () {
      final items = bundle.itemsOf('morning');
      expect(items.map((i) => i.key).toList(), ['m0', 'm1']);
      expect(bundle.countOf('morning'), 2);
    });
  });

  group('الذكر', () {
    test('عددٌ صفريّ أو سالب يعود إلى واحد — مسبحةٌ حدُّها صفر لا تُكبَس', () {
      expect(Dhikr.fromJson(item('a', repeat: 0)).repeat, 1);
      expect(Dhikr.fromJson(item('a', repeat: -5)).repeat, 1);
    });

    test('عبارةُ التكرار عربيّةٌ صحيحة', () {
      expect(Dhikr.fromJson(item('a', repeat: 1)).repeatLabel, '');
      expect(Dhikr.fromJson(item('a', repeat: 2)).repeatLabel, 'مرّتان');
      expect(Dhikr.fromJson(item('a', repeat: 3)).repeatLabel, '3 مرّات');
      expect(Dhikr.fromJson(item('a', repeat: 100)).repeatLabel, '100 مرّة');
    });

    test('استجابةٌ ناقصة لا تُسقط الشاشة', () {
      final d = Dhikr.fromJson(const {'key': 'a', 'category': 'x'});
      expect(d.text, '');
      expect(d.repeat, 1);
      expect(d.hasAudio, isFalse);
    });

    test('ولا صوتَ إلّا من رابطِ شبكةٍ صريح', () {
      Dhikr at(String url) =>
          Dhikr.fromJson({'key': 'a', 'category': 'x', 'audioUrl': url});

      expect(at('https://cdn.example.com/a.mp3').hasAudio, isTrue);
      expect(at('  https://cdn.example.com/a.mp3  ').hasAudio, isTrue);

      // و`http` المكشوف تمنعه iOS من نفسها، فلا يُعرَض له زرٌّ يسقط
      // في يد صاحبه على الآيفون وحده
      expect(at('http://cdn.example.com/a.mp3').hasAudio, isFalse);

      // ما يُسلَّم إلى مشغّل المنصّة يُفتَح به ما يدلّ عليه
      expect(at('file:///etc/passwd').hasAudio, isFalse);
      expect(at('/assets/a.mp3').hasAudio, isFalse);
      expect(at('cdn.example.com/a.mp3').hasAudio, isFalse);
      expect(at('https://').hasAudio, isFalse);
    });
  });

  group('الأصل المرفق', () {
    test('يُقرأ ويطابق ما في الخادم', () {
      // يُقرأ من القرص لا عبر rootBundle: الاختبار يتحقّق من الملف
      // المولَّد نفسه، وهو ما يُرفَق في البناء
      final file = File('assets/dhikr.json');
      expect(file.existsSync(), isTrue,
          reason: 'شغّل scripts/build-dhikr-asset.js');

      final bundle = DhikrBundle.fromJson(
          Map<String, dynamic>.from(jsonDecode(file.readAsStringSync()) as Map));

      expect(bundle.version, greaterThan(0));
      expect(bundle.categories, isNotEmpty);
      expect(bundle.items, isNotEmpty);

      // كلُّ ذكرٍ في بابٍ موجود، وله نصّ.
      //
      // **وإسنادٌ** — وموضعُه يختلف باختلاف الباب والقاعدةُ واحدة:
      // الأذكارُ مرجعُها حقلٌ مستقلّ، ومتونُ الحفظ تخريجُها مذيَّلٌ
      // بمتنها في أصلها المطبوع («… [رواه مسلم]»). ولو انتُزع منه
      // ليُوضَع في الحقل لَقُصَّ المتن — وقصُّه بالحدس أخطرُ من حقلٍ
      // فارغ. فيُختبَر المعنى لا موضعُه.
      final keys = bundle.categories.map((c) => c.key).toSet();
      final paged = bundle.categories
          .where((c) => c.isPaged)
          .map((c) => c.key)
          .toSet();
      final isnad = RegExp(
          r'(رواه|رويناه|أخرجه|متفق عليه|الصحيحين|صحيحيهما|رواية)');
      final harakat = RegExp('[\u064B-\u0652\u0670\u0640]');
      String bare(String t) => t.replaceAll(harakat, '');

      for (final d in bundle.items) {
        expect(keys, contains(d.category), reason: 'ذكرٌ بلا باب: ${d.key}');
        expect(d.text.trim(), isNotEmpty, reason: 'ذكرٌ بلا نصّ: ${d.key}');
        if (paged.contains(d.category)) {
          expect(
            d.source.trim().isNotEmpty || isnad.hasMatch(bare(d.text)),
            isTrue,
            reason: 'متنٌ بلا إسنادٍ في حقله ولا في نصّه: ${d.key}',
          );
        } else {
          expect(d.source.trim(), isNotEmpty, reason: 'ذكرٌ بلا مرجع: ${d.key}');
        }
      }

      // ولا مفتاحَ مكرَّر
      final itemKeys = bundle.items.map((i) => i.key).toList();
      expect(itemKeys.toSet().length, itemKeys.length);
    });

    test('وأذكارُ الاستخارة فيه', () {
      final file = File('assets/dhikr.json');
      final bundle = DhikrBundle.fromJson(
          Map<String, dynamic>.from(jsonDecode(file.readAsStringSync()) as Map));
      expect(bundle.itemsOf('istikhara'), isNotEmpty);
    });

    /// والمتونُ فيه كذلك — ومن لا شبكةَ عنده يحفظ منها، فلا تُترك
    /// للخادم وحده.
    test('والمتونُ مرفقةٌ معه: الأربعون والجزرية', () {
      final file = File('assets/dhikr.json');
      final bundle = DhikrBundle.fromJson(
          Map<String, dynamic>.from(jsonDecode(file.readAsStringSync()) as Map));

      expect(bundle.itemsOf('nawawi40'), isNotEmpty);

      final jaz = bundle.itemsOf('jazariyyah');
      expect(jaz, hasLength(17), reason: 'فصلٌ لكل صفحة — سبعةَ عشرَ فصلاً');
      expect(jaz.first.title, 'المقدمة');
      expect(jaz.last.title, 'الخاتمة');

      // مئةٌ وتسعةُ أبيات، كلُّ بيتٍ شطران
      final verses = jaz.expand((d) => d.text.split('\n\n')).toList();
      expect(verses, hasLength(109));
      for (final v in verses) {
        expect(v.split('\n'), hasLength(2), reason: 'بيتٌ ليس شطرين: $v');
      }

      // **والبابُ نظمٌ** — وعليه يُوسَّط ولا تُسوَّى أطرافُه
      final cat = bundle.categoryOf('jazariyyah');
      expect(cat, isNotNull);
      expect(cat!.isVerse, isTrue);
      expect(cat.isPaged, isTrue);
      // والأذكارُ نثرٌ تُقرأ قائمةً — فالفرقُ محفوظٌ لا مُسوّى
      expect(bundle.categoryOf('morning')!.isVerse, isFalse);
      expect(bundle.categoryOf('nawawi40')!.isVerse, isFalse);
    });
  });
}
