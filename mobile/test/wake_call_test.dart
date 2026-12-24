import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/wake_call.dart';

/// منبّهُ الصلاة كما يصل من الخادم.
///
/// **والساعةُ المعروضة ليست من حساب التطبيق.** الخادمُ يحسب وقتَ الصلاة
/// ويُرسله في `todayTime`، وهو عينُ الوقت الذي تُطلَق عنده المكالمة. فلو
/// حسبه التطبيقُ بمكتبةٍ من عنده لَرأى صاحبُه ساعةً ورنّ هاتفُه أخرى.
void main() {
  Map<String, dynamic> json(Map<String, dynamic> over) => {
        '_id': 'a1',
        'phoneNumber': '+970590000000',
        'prayer': 'asr',
        'time': '00:00',
        'isActive': true,
        ...over,
      };

  group('ساعةُ العرض', () {
    test('المحسوبةُ لليوم تسبق المكتوبة', () {
      final alarm = WakeCall.fromJson(json({
        'mode': 'prayer',
        'time': '00:00',
        'todayTime': '14:23',
      }));
      expect(alarm.isComputed, isTrue);
      expect(alarm.displayTime, '14:23');
    });

    test('وبلا محسوبةٍ تُعرَض المكتوبة', () {
      final alarm = WakeCall.fromJson(json({'mode': 'fixed', 'time': '04:30'}));
      expect(alarm.isComputed, isFalse);
      expect(alarm.displayTime, '04:30');
    });
  });

  group('ما يُقرأ تحت الساعة', () {
    test('يقول إنّ الوقت محسوبٌ من المدينة', () {
      final alarm = WakeCall.fromJson(json({
        'mode': 'prayer',
        'todayTime': '14:23',
        'location': {
          'latitude': 31.9038,
          'longitude': 35.2034,
          'cityLabel': 'رام الله، فلسطين'
        },
      }));
      expect(alarm.latitude, 31.9038);
      expect(alarm.sourceLabel, contains('رام الله'));
      expect(alarm.sourceLabel, contains('كلَّ يوم'));
    });

    test('وتُذكَر الإزاحةُ بوجهها: قبل الأذان أو بعده', () {
      final before = WakeCall.fromJson(json({
        'mode': 'prayer',
        'offsetMinutes': -15,
        'location': {'latitude': 31.9, 'longitude': 35.2, 'cityLabel': 'الخليل'}
      }));
      expect(before.offsetLabel, 'قبل الأذان بـ15 دقيقة');
      expect(
        WakeCall.fromJson(json({'mode': 'prayer', 'offsetMinutes': -5}))
            .offsetLabel,
        'قبل الأذان بـ5 دقائق',
      );
      expect(before.sourceLabel, contains('قبل الأذان'));

      final after = WakeCall.fromJson(json({
        'mode': 'prayer',
        'offsetMinutes': 2,
      }));
      expect(after.offsetLabel, 'بعد الأذان بـدقيقتين');

      expect(WakeCall.fromJson(json({'mode': 'prayer'})).offsetLabel, '');
    });

    test('والساعةُ الثابتة تُقال ثابتةً', () {
      final alarm = WakeCall.fromJson(json({'mode': 'fixed'}));
      expect(alarm.sourceLabel, 'ساعةٌ ثابتة');
    });
  });

  group('عنوانُ المنبّه', () {
    test('اسمُ الصلاة حين يكون لصلاة', () {
      expect(WakeCall.fromJson(json({'prayer': 'asr'})).prayerLabel, 'العصر');
    });

    /// ومن سمّى منبّهه «سحوراً» لا يُعرَض له «تذكير»: الاسمُ هو الذي
    /// يُقال في المكالمة، فهو الذي يُعرَض على الشاشة
    test('والاسمُ الذي سمّاه به حين لا يكون لصلاة', () {
      final alarm =
          WakeCall.fromJson(json({'prayer': 'custom', 'label': 'السحور'}));
      expect(alarm.prayerLabel, 'السحور');
      expect(WakeCall.fromJson(json({'prayer': 'custom'})).prayerLabel,
          'تذكير');
    });
  });

  group('المنبّهاتُ المحفوظةُ من قبلُ', () {
    /// حقلُ `mode` لم يكن موجوداً، ومنبّهاتُ الناس ساعاتٌ كتبوها بأيديهم.
    /// فلو قُرئت محسوبةً لَتبدّل وقتُها كلُّها في أوّل تحديث.
    test('تُقرأ ساعاتٍ ثابتةً لا محسوبة', () {
      final old = WakeCall.fromJson({
        '_id': 'a0',
        'phoneNumber': '+970590000000',
        'prayer': 'fajr',
        'time': '04:30',
      });
      expect(old.mode, 'fixed');
      expect(old.isComputed, isFalse);
      expect(old.displayTime, '04:30');
    });
  });

  group('مدينةُ الحساب', () {
    test('تُقرأ من الخادم باسمها وإحداثيّها وطريقةِ بلدها', () {
      final city = PrayerLocation.fromJson({
        'key': 'ramallah',
        'city': 'رام الله',
        'country': 'فلسطين',
        'latitude': 31.9038,
        'longitude': 35.2034,
        'method': 'jordan',
      });
      expect(city.label, 'رام الله، فلسطين');
      expect(city.method, 'jordan');
      expect(city.longitude, 35.2034);
    });
  });
}
