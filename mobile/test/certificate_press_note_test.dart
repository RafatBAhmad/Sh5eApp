import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/certificate_model.dart';

/// **أُرسلت هذه الشهادةُ إلى المطبعة أم لا؟**
///
/// سؤالٌ لم يكن له جواب. و`requested` حالةُ كلِّ شهادةٍ تُصدَر،
/// والإرسالُ إلى المطبعة لا يُغيّرها، وإلغاءُ الطلب **يُعيدها إليها**.
/// فثلاثُ حالاتٍ مختلفاتٍ تُقرأ وسماً واحداً:
///
/// - شهادةٌ صدرت ولم تُرسَل قطّ،
/// - وشهادةٌ أُرسلت وهي عند المطبعة تنتظر،
/// - وشهادةٌ أُرسلت فأُلغي طلبُها.
///
/// **فشكا صاحبُ الدار أنّ المطبعة لا يصلها شيء**: عنده إحدى عشرة
/// «بانتظار الطباعة» وعند المطبعة طلبٌ واحد — ولم يضع شيء.
void main() {
  Map<String, dynamic> json(String? orderStatus) => {
        '_id': 'c1',
        'certificateNumber': 'SH-1',
        'student': {'_id': 's1', 'name': 'زيد'},
        'status': 'requested',
        if (orderStatus != null) 'printOrder': {'status': orderStatus},
      };

  group('خبرُ المطبعة يُقرأ من الطلب لا من الوسم', () {
    test('**فشهادةٌ لم تُرسَل قطّ لا خبرَ لها**', () {
      final c = Certificate.fromJson(json(null));
      expect(c.printOrderStatus, isNull);
      expect(c.pressNote, isNull);
      expect(c.atPress, isFalse);
    });

    test('والمرسَلةُ المنتظِرةُ عند المطبعة', () {
      final c = Certificate.fromJson(json('pending'));
      expect(c.atPress, isTrue);
      expect(c.pressNote, contains('أُرسلت للمطبعة'));
    });

    test('والتي تُطبع الآن عندها أيضاً — فلا تُرسَل ثانية', () {
      final c = Certificate.fromJson(json('printing'));
      expect(c.atPress, isTrue);
      expect(c.pressNote, isNotNull);
    });

    /// **والمكتملُ ليس «عند المطبعة»**: فرغت منه، فله أن يُرسَل ثانيةً
    /// إن أراد صاحبُه نسخةً أخرى.
    test('والمكتملُ ليس عندها — وله خبرُه', () {
      final c = Certificate.fromJson(json('completed'));
      expect(c.atPress, isFalse);
      expect(c.pressNote, isNotNull);
    });

    /// **والملغى يُقال ولا يُطوى**: يُعيد الخادمُ الشهادةَ إلى
    /// `requested`، فتختلط بمن لم تُرسَل — وصاحبُها يظنّها ماضية.
    test('**والملغى يُقال صريحاً ولا يُطوى في الوسم**', () {
      final c = Certificate.fromJson(json('cancelled'));
      expect(c.atPress, isFalse);
      expect(c.pressNote, contains('أُلغى'));
      // ووسمُها هو وسمُ من لم تُرسَل بعينه — فلولا الخبرُ لَاستوَيا
      expect(c.status, 'requested');
    });

    test('وحالٌ لا تُعرَف لا تُختلَق لها عبارة', () {
      final c = Certificate.fromJson(json('شيءٌ آخر'));
      expect(c.pressNote, isNull);
      expect(c.atPress, isFalse);
    });

    test('و`printOrder` فاسدٌ لا يُسقِط القراءة', () {
      for (final Object? bad in [null, 'نصّ', 5, <String>[]]) {
        final c = Certificate.fromJson(
            <String, dynamic>{...json(null), 'printOrder': bad});
        expect(c.printOrderStatus, isNull);
        expect(c.pressNote, isNull);
      }
    });

    /// **وحالةٌ جاءت غيرَ نصّ لا تُسقِط الشهادةَ كلَّها.**
    ///
    /// `as String?` تُلقي `TypeError` — فتسقط قراءةُ الشهادة بأسرها
    /// لأجل حقلٍ زائدٍ عليها، وهو أشدُّ من أن يُطرَح الحقلُ وحدَه.
    test('**وحالةٌ غيرُ نصٍّ تُطرَح ولا تُلقي**', () {
      for (final Object? bad in [7, true, <String>[], <String, String>{}]) {
        late Certificate c;
        expect(
          () => c = Certificate.fromJson(<String, dynamic>{
            ...json(null),
            'printOrder': {'status': bad}
          }),
          returnsNormally,
        );
        expect(c.printOrderStatus, isNull);
        expect(c.pressNote, isNull);
        // والشهادةُ نفسُها تُقرأ سليمةً
        expect(c.certificateNumber, 'SH-1');
      }
    });

    /// **ولا يُقال «لم تُرسَل» لما لا يُعلَم.**
    ///
    /// فخلوُّ الخبر يُقرأ «لم تُرسَل قطّ» — وهو المعنى الذي قام هذا
    /// العملُ ليرفعه. فلو تعثّر استعلامُ الطلبات وسكتَ التطبيقُ
    /// لَعادت العلّةُ من باب الخطأ: الصمتُ ههنا دعوى.
    test('**وخبرٌ متعذّرٌ يُقال ولا يُسكَت عنه**', () {
      final c = Certificate.fromJson(
          <String, dynamic>{...json(null), 'printOrderUnknown': true});
      expect(c.printOrderUnknown, isTrue);
      expect(c.pressNote, contains('تعذّر'));
      // ولا يُدّعى أنّها عند المطبعة، فالخادمُ يحرس التكرار
      expect(c.atPress, isFalse);
    });

    /// **والملغى خبرٌ عن حاضرها لا عن ماضيها.**
    ///
    /// فطلبٌ أُلغي ثمّ مضت الشهادةُ في طريقها — نُقلت يداً إلى
    /// «مطبوعة» أو «مسلَّمة» — لا يُقال لصاحبها «أَعِد إرسالها» وهي
    /// مطبوعةٌ في يده.
    test('**وملغىً تجاوزته الشهادةُ لا يُدعى إلى إعادته**', () {
      for (final moved in ['printed', 'delivered', 'in_printing']) {
        final c = Certificate.fromJson(<String, dynamic>{
          ...json('cancelled'),
          'status': moved,
        });
        expect(c.printOrderStatus, 'cancelled');
        expect(c.pressNote, isNull, reason: moved);
      }
    });

    test('ومن وقف حيث رُدّ يُدعى', () {
      final c = Certificate.fromJson(json('cancelled'));
      expect(c.status, 'requested');
      expect(c.pressNote, contains('أَعِد إرسالها'));
    });

    test('وغيابُ الوسم لا يُعَدّ تعذُّراً', () {
      final c = Certificate.fromJson(json(null));
      expect(c.printOrderUnknown, isFalse);
      expect(c.pressNote, isNull);
    });

    test('و`printOrder` بلا حقل حالةٍ أصلاً', () {
      final c = Certificate.fromJson(
          <String, dynamic>{...json(null), 'printOrder': <String, dynamic>{}});
      expect(c.printOrderStatus, isNull);
    });
  });

  /// وحالةُ صاحب الدار بعينها: إحدى عشرة بوسمٍ واحدٍ تنفكّ إلى حالين
  test('**إحدى عشرة بوسمٍ واحدٍ تنفكّ إلى واحدةٍ وعشر**', () {
    final list = List.generate(
      11,
      (i) => Certificate.fromJson(json(i == 0 ? 'pending' : null)),
    );
    expect(list.where((c) => c.pressNote != null), hasLength(1));
    expect(list.where((c) => c.pressNote == null), hasLength(10));
    expect(list.every((c) => c.status == 'requested'), isTrue);
  });
}
