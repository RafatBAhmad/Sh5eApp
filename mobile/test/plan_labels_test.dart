import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/plan_schedule.dart';
import 'package:sh5eapp/models/term_plan.dart';
import 'package:sh5eapp/services/chat_notifications.dart';

/// وصفُ مقرَّر اللقاء كما يُقرأ — والقسمةُ صارت بمكيالين، فللوصف حالان.
void main() {
  group('لقاءٌ لا مقرَّر له', () {
    PlanItem item(Map<String, dynamic> extra) => PlanItem.fromJson({
          'index': 1,
          'type': 'new',
          'fromPage': 547,
          'toPage': 547,
          'pages': 0,
          ...extra,
        });

    test('لا يُسمّى له صفحة', () {
      // البياناتُ تحمل للفارغ رقمَ الصفحة التالية (الحقلان مطلوبان)،
      // فكان يُقرأ «الصفحة ٥٤٧ — ٠ ص» ثم يليه «الصفحة ٥٤٧ — ١ ص»
      final rest = item(const {});
      expect(rest.isRest, isTrue);
      expect(rest.rangeLabel, 'لا مقرّر');
    });

    test('ولا تُذكَر له سورة', () {
      final rest = item(const {'surahs': 'المجادلة'});
      expect(rest.rangeWithSurah, 'لا مقرّر');
    });

    test('وما له مقرَّرٌ يُسمّى بصفحته وسورته', () {
      final full = item(const {'pages': 1, 'surahs': 'المجادلة'});
      expect(full.isRest, isFalse);
      expect(full.rangeWithSurah, 'الصفحة 547 — المجادلة');
    });
  });

  group('المقسوم بالآيات', () {
    test('ليس فارغاً وإن قُرِّب كسرُ صفحته إلى صفر', () {
      // كسرُ الصفحة قد يُقرَّب إلى صفرٍ وفيه آياتٌ تُسمَّع — فلو حُكم
      // بـ`pages` وحده لَقيل «لا مقرّر» لأحدَ عشرةَ آية
      final side = MeetingSide.fromJson(const {
        'progressId': 'p1',
        'type': 'new',
        'fromPage': 542,
        'toPage': 542,
        'pages': 0,
        'fromAyah': 5105,
        'toAyah': 5115,
        'surahs': 'المجادلة 1–11',
      });
      expect(side.byAyah, isTrue);
      expect(side.isEmpty, isFalse);
      expect(side.pagesLabel, '11 آية');
      expect(side.rangeWithSurah, contains('المجادلة'));
    });

    /// **والمعدودُ يُعدّ على مذاهب العربية الأربعة.**
    ///
    /// وكان يُكتب «$n آية» لكلّ ما فوق الواحد، فيُقرأ «٢ آية» و«٥ آية» —
    /// خطآن لا يُغتفران في تطبيقٍ يقرؤه طلبةُ علمٍ يُقوَّم لسانُهم فيه.
    /// ولم يكن الاختبارُ يقيس إلّا الأحدَ عشرة، وهي الحالُ الوحيدة التي
    /// كانت صحيحةً بالمصادفة.
    test('والعددُ على مذاهبه: واحدةٌ ومثنّىً وقلّةٌ وكثرة', () {
      String ayahs(int from, int to) => MeetingSide.fromJson({
            'progressId': 'p1',
            'type': 'new',
            'fromPage': 542,
            'toPage': 542,
            'pages': 0,
            'fromAyah': from,
            'toAyah': to,
          }).pagesLabel;

      expect(ayahs(5105, 5105), 'آية واحدة');
      expect(ayahs(5105, 5106), 'آيتان');
      expect(ayahs(5105, 5107), '3 آيات');
      expect(ayahs(5105, 5114), '10 آيات');
      expect(ayahs(5105, 5115), '11 آية');
    });

    test('وكذلك الصفحات', () {
      String pages(num n) => MeetingSide.fromJson({
            'progressId': 'p1',
            'type': 'new',
            'fromPage': 1,
            'toPage': 3,
            'pages': n,
          }).pagesLabel;

      expect(pages(1), 'صفحة واحدة');
      expect(pages(2), 'صفحتان');
      expect(pages(3), '3 صفحات');
      expect(pages(10), '10 صفحات');
      expect(pages(11), '11 صفحة');
      // والكسرُ لا مثنّى له ولا جمعَ قلّة
      expect(pages(1.55), '1.55 صفحات');
      expect(pages(2.5), '2.50 صفحات');
    });

    test('وكسرُ الصفحة يُكتب كسراً لا يُبتَر', () {
      final side = MeetingSide.fromJson(const {
        'progressId': 'p1',
        'type': 'new',
        'fromPage': 1,
        'toPage': 2,
        'pages': 1.55,
      });
      expect(side.pagesLabel, '1.55 صفحات');
    });

    test('والصحيحُ يُكتب صحيحاً', () {
      final side = MeetingSide.fromJson(const {
        'progressId': 'p1',
        'type': 'new',
        'fromPage': 1,
        'toPage': 3,
        'pages': 3,
      });
      expect(side.pagesLabel, '3 صفحات');
    });

    test('وحقاً فارغٌ حين لا آيةَ ولا صفحة', () {
      final side = MeetingSide.fromJson(const {
        'progressId': 'p1',
        'type': 'new',
        'fromPage': 5,
        'toPage': 5,
        'pages': 0,
      });
      expect(side.isEmpty, isTrue);
      expect(side.rangeLabel, 'لا مقرّر');
      expect(side.pagesLabel, '—');
    });
  });

  group('رقمُ إشعار المحادثة', () {
    test('ثابتٌ للمحادثة الواحدة', () {
      // ولا `hashCode`: يتبدّل بين تشغيلات Dart فتتكرّر إشعاراتُ
      // المحادثة الواحدة بدل أن يُحدَّث إشعارُها
      expect(ChatNotifications.idFor('circle_abc'),
          ChatNotifications.idFor('circle_abc'));
    });

    test('ويختلف باختلافها', () {
      expect(ChatNotifications.idFor('circle_abc'),
          isNot(ChatNotifications.idFor('circle_abd')));
    });

    test('ولا يصطدم برقم الملخّص ولا بالصفر', () {
      for (final id in ['a', 'ab', '', 'circle_1', 'general_9']) {
        final n = ChatNotifications.idFor(id);
        expect(n, greaterThanOrEqualTo(2));
        expect(n, isNot(ChatNotifications.summaryId));
      }
    });
  });
}
