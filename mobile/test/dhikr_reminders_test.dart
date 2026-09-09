import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/services/dhikr_reminders.dart';

/// مواقيتُ الأذكار: ساعةٌ يختارها صاحبُها فيُنبَّه في مثلها كلَّ يوم.
void main() {
  group('صياغةُ الساعة', () {
    test('الفجرُ صباحاً والعشاءُ مساءً', () {
      expect(const DhikrReminder(hour: 5, minute: 0).label, '5:00 ص');
      expect(const DhikrReminder(hour: 18, minute: 0).label, '6:00 م');
      expect(const DhikrReminder(hour: 22, minute: 30).label, '10:30 م');
    });

    test('منتصفُ الليل والظهرُ لا يُقالان صفراً', () {
      expect(const DhikrReminder(hour: 0, minute: 5).label, '12:05 ص');
      expect(const DhikrReminder(hour: 12, minute: 0).label, '12:00 م');
    });
  });

  group('قراءةُ المحفوظ', () {
    test('تُقرأ الساعةُ والدقيقةُ والحال', () {
      final r = DhikrReminder.fromJson(
          {'hour': 6, 'minute': 15, 'enabled': false});
      expect(r, isNotNull);
      expect(r!.hour, 6);
      expect(r.minute, 15);
      expect(r.enabled, isFalse);
    });

    test('القائمُ هو الأصل إن لم يُذكَر الحال', () {
      expect(DhikrReminder.fromJson({'hour': 6, 'minute': 0})!.enabled, isTrue);
    });

    // ملفٌّ تالفٌ لا يُبنى عليه موعد: يُطرح ويعود الافتراضيّ
    test('ساعةٌ خارج اليوم تُطرح ولا تُقوَّم', () {
      expect(DhikrReminder.fromJson({'hour': 24, 'minute': 0}), isNull);
      expect(DhikrReminder.fromJson({'hour': -1, 'minute': 0}), isNull);
      expect(DhikrReminder.fromJson({'hour': 6, 'minute': 60}), isNull);
      expect(DhikrReminder.fromJson({'hour': 'ستّ', 'minute': 0}), isNull);
      expect(DhikrReminder.fromJson('ليس بشيء'), isNull);
    });
  });

  group('أوّلُ وقوعٍ بعد الآن', () {
    test('اليومَ إن لم تمضِ الساعة', () {
      final now = DateTime(2026, 9, 8, 4, 30);
      expect(DhikrReminders.nextLocal(5, 0, now: now), DateTime(2026, 9, 8, 5));
    });

    test('وغداً إن مضت', () {
      final now = DateTime(2026, 9, 8, 6, 0);
      expect(DhikrReminders.nextLocal(5, 0, now: now), DateTime(2026, 9, 9, 5));
    });

    // الحزمةُ ترفض موعداً ليس في المستقبل، والمساواةُ ليست مستقبلاً
    test('الساعةُ عينُها الآن تُدفع إلى الغد', () {
      final now = DateTime(2026, 9, 8, 5, 0);
      expect(DhikrReminders.nextLocal(5, 0, now: now), DateTime(2026, 9, 9, 5));
    });

    test('آخرُ يومٍ في الشهر ينقلب إلى أوّل الذي بعده', () {
      final now = DateTime(2026, 9, 30, 23, 30);
      expect(DhikrReminders.nextLocal(22, 0, now: now),
          DateTime(2026, 10, 1, 22));
    });
  });

  group('معرّفُ الإشعار', () {
    test('ثابتٌ للباب الواحد', () {
      expect(DhikrReminders.notificationId('morning'),
          DhikrReminders.notificationId('morning'));
    });

    // **وأبوابُ البذرة كلُّها** لا عيّنةٌ منها: تصادمُ معرّفين يجعل
    // موعداً يمحو موعداً بلا خطأ يظهر — فيُقاس على الأسماء الحقيقيّة،
    // ومن زاد باباً في `dhikrSeed.js` زاده هنا فيُقاس معها
    test('يفترق بافتراق الأبواب', () {
      const keys = [
        'morning',
        'evening',
        'after_prayer',
        'sleep',
        'istikhara',
        'tasbih',
        'nawawi40',
        'jazariyyah',
      ];
      final ids = {for (final k in keys) DhikrReminders.notificationId(k)};
      expect(ids, hasLength(keys.length));
    });

    // مدىً خاصّ لا تزاحمه إشعاراتُ المحادثات ولا الدار
    test('في مداه لا يتعدّاه', () {
      for (final k in ['morning', 'evening', 'sleep', 'tasbih', 'istikhara']) {
        final id = DhikrReminders.notificationId(k);
        expect(id, greaterThanOrEqualTo(900000));
        expect(id, lessThan(990000));
      }
    });
  });

  group('المواقيتُ المعتادة', () {
    test('الصباحُ خمساً والمساءُ ستّاً والنومُ عشراً', () {
      expect(DhikrReminders.defaults['morning']!.label, '5:00 ص');
      expect(DhikrReminders.defaults['evening']!.label, '6:00 م');
      expect(DhikrReminders.defaults['sleep']!.label, '10:00 م');
    });

    // هذه أوقاتُها المعروفة: تقوم من أوّل مرّة، ومن لم يُردها أطفأها
    test('قائمةٌ لا تنتظر إشعالاً', () {
      for (final r in DhikrReminders.defaults.values) {
        expect(r.enabled, isTrue);
      }
    });

    // والإطفاءُ المحفوظ يعلو الافتراضيَّ، وإلّا عاد في كلّ إقلاع
    test('الإطفاءُ يُكتب صريحاً فيَغلِب', () {
      final off = DhikrReminders.defaults['sleep']!.copyWith(enabled: false);
      final saved = DhikrReminder.fromJson(off.toJson());
      expect(saved!.enabled, isFalse);
      expect(({...DhikrReminders.defaults, 'sleep': saved})['sleep']!.enabled,
          isFalse);
    });
  });
}
