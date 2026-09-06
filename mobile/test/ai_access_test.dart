import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/ai_access.dart';

/// حالُ «شيخي AI» كما تُقرأ في شاشة الاشتراك.
void main() {
  group('الرصيد', () {
    AiAccess withCredit(int seconds) => AiAccess.fromJson({
          'allowed': seconds > 0,
          'creditSeconds': seconds,
        });

    test('الثواني تُعرَض ثوانيَ ما لم تبلغ دقيقة', () {
      expect(withCredit(45).creditLabel, '45 ثانية');
      expect(withCredit(45).creditMinutes, 0);
    });

    test('والعبارةُ عربيّةٌ صحيحة في الإفراد والتثنية والجمع', () {
      expect(withCredit(60).creditLabel, 'دقيقة واحدة');
      expect(withCredit(120).creditLabel, 'دقيقتان');
      expect(withCredit(300).creditLabel, '5 دقائق');
      expect(withCredit(1800).creditLabel, '30 دقيقة');
    });

    test('ولا رصيدَ يُقال لا «صفر دقيقة»', () {
      expect(withCredit(0).creditLabel, 'لا رصيد');
    });
  });

  group('الحال', () {
    test('المشترك يرى مدّته الباقية', () {
      final a = AiAccess.fromJson({
        'allowed': true,
        'subscribed': true,
        'reason': 'ok',
        'expiresAt':
            DateTime.now().add(const Duration(days: 10)).toIso8601String(),
      });

      expect(a.title, 'اشتراكك فعّال');
      expect(a.daysLeft, inInclusiveRange(9, 10));
      expect(a.subtitle, contains('يبقى'));
    });

    test('ومن انقضى اشتراكه يُدعى للتجديد لا للاشتراك', () {
      final a = AiAccess.fromJson({
        'allowed': false,
        'reason': 'expired',
        'expiresAt':
            DateTime.now().subtract(const Duration(days: 1)).toIso8601String(),
      });

      expect(a.title, 'انتهت مدّة اشتراكك');
      expect(a.subtitle, contains('جدّد'));
      expect(a.daysLeft, isNull);
    });

    test('ومن لم يشترك قطّ يُعرَض عليه ما يفتحه الاشتراك', () {
      final a = AiAccess.fromJson(const {
        'allowed': false,
        'reason': 'no_access',
      });

      expect(a.title, contains('مدفوعة'));
      expect(a.subtitle, contains('تسميع'));
    });

    test('وصاحبُ الرصيد بلا اشتراكٍ يرى رصيدَه في العنوان', () {
      final a = AiAccess.fromJson(const {
        'allowed': true,
        'reason': 'ok',
        'creditSeconds': 600,
      });

      expect(a.title, 'رصيدك: 10 دقائق');
      expect(a.subtitle, contains('يُخصَم'));
    });

    test('واستجابةٌ ناقصة لا تفتح الباب', () {
      final a = AiAccess.fromJson(const {});
      expect(a.allowed, isFalse);
      expect(a.subscribed, isFalse);
      expect(a.creditSeconds, 0);
    });
  });
}
