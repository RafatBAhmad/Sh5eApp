import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/term_plan.dart';

/// قراءة الخطة الفصلية من الخادم وعرضُها.
///
/// وأكثر ما يُختبر هنا حالُ البطاقة: «منجَز جزئياً» ليست إتماماً ولا
/// غياباً، وحسابُ التقدّم يعدّها نصفَ لقاء — وهي أكثرُ ما يقع في الحلقة:
/// سمّع الحفظ ولم يسمّع المراجعة.
void main() {
  Map<String, dynamic> side({
    String status = 'pending',
    int from = 1,
    int to = 2,
    num pages = 2,
    num? score,
  }) =>
      {
        'progressId': 'p1',
        'type': 'new',
        'fromPage': from,
        'toPage': to,
        'newFromPage': from,
        'newToPage': to,
        'pages': pages,
        'part': 1,
        'status': status,
        'score': score,
      };

  group('بطاقة اللقاء', () {
    test('تقرأ المسارين معاً', () {
      final card = MeetingCard.fromJson({
        'index': 3,
        'status': 'done',
        'score': 92.5,
        'memorize': side(status: 'done', score: 95),
        'review': side(status: 'done', from: 1, to: 4, pages: 4, score: 90),
      });

      expect(card.index, 3);
      expect(card.isDone, isTrue);
      expect(card.score, 92.5);
      expect(card.memorize!.rangeLabel, 'الصفحات 1-2');
      expect(card.review!.rangeLabel, 'الصفحات 1-4');
    });

    test('«منجَز جزئياً» حالٌ قائمةٌ بنفسها', () {
      final card = MeetingCard.fromJson({
        'index': 1,
        'status': 'partial',
        'memorize': side(status: 'done'),
        'review': side(status: 'absent'),
      });

      expect(card.isPartial, isTrue);
      expect(card.isDone, isFalse);
      expect(card.isAbsent, isFalse);
      expect(card.statusLabel, 'منجَز جزئياً');
    });

    test('اللقاء القادم يُعلَّم، وما بعده لا', () {
      final next = MeetingCard.fromJson({'index': 2, 'isNext': true});
      final later = MeetingCard.fromJson({'index': 3});
      expect(next.statusLabel, 'اللقاء القادم');
      expect(later.statusLabel, 'لم يأتِ بعد');
    });

    test('الصفحة الواحدة تُفرَد، ولقاءٌ بلا مقرّر يُعلَن', () {
      final one = MeetingSide.fromJson(side(from: 7, to: 7, pages: 1));
      expect(one.rangeLabel, 'الصفحة 7');
      expect(one.pagesLabel, 'صفحة واحدة');

      final none = MeetingSide.fromJson(side(from: 20, to: 20, pages: 0));
      expect(none.rangeLabel, 'لا مقرّر');
      expect(none.pagesLabel, '—');
    });

    test('حالٌ غير معروفة تُقرأ معلَّقة لا تُسقط الشاشة', () {
      final card = MeetingCard.fromJson({'index': 1, 'status': 'حالة غريبة'});
      expect(card.isPending, isTrue);
    });
  });

  group('حصيلة اللقاءات', () {
    MeetingsReport report(int done, int partial, int absent, int pending) =>
        MeetingsReport.fromJson({
          'meetings': const [],
          'summary': {
            'total': done + partial + absent + pending,
            'done': done,
            'partial': partial,
            'absent': absent,
            'pending': pending,
          },
          'term': {'title': 'الفصل الأول'},
        });

    test('الجزئيّ نصفُ لقاء في حساب التقدّم', () {
      // عشرة لقاءات: أربعةٌ منجزة واثنان جزئيّان ← ٥ من ١٠
      expect(report(4, 2, 1, 3).progress, 0.5);
    });

    test('جدولٌ فارغ لا يقسم على صفر', () {
      expect(report(0, 0, 0, 0).progress, 0);
      expect(report(0, 0, 0, 0).isEmpty, isTrue);
    });

    test('التقدّم لا يتجاوز الواحد', () {
      final r = MeetingsReport.fromJson({
        'meetings': const [],
        'summary': {'total': 2, 'done': 3, 'partial': 0},
      });
      expect(r.progress, 1);
    });
  });

  group('الإطار الزمني', () {
    test('يقرأ الأهداف الكليّة', () {
      final term = TermInfo.fromJson({
        'totalMeetings': 40,
        'meetingsPerWeek': 3,
        'goalNote': 'تخريج دفعة جديدة من الحفظة',
        'memorizeParts': 200,
        'reviewParts': 350,
      });
      expect(term.totalMeetings, 40);
      expect(term.meetingsPerWeek, 3);
      expect(term.memorizeParts, 200);
      expect(term.isEmpty, isFalse);
    });

    test('إطارٌ خالٍ يُعرَف خالياً فلا تُعرَض بطاقتُه', () {
      expect(const TermInfo().isEmpty, isTrue);
      expect(TermInfo.fromJson(null).isEmpty, isTrue);
    });
  });

  group('مؤشرات الأداء', () {
    test('تقرأ المسارين والأهداف', () {
      final kpis = PlanKpis.fromJson({
        'plan': {
          'title': 'خطة حلقة الفرقان',
          'scope': 'group',
          'term': {'memorizeParts': 200},
        },
        'students': 12,
        'derivedPlans': 0,
        'elapsedPercent': 40,
        'onTrack': 9,
        'offTrack': 3,
        'tracks': {
          'memorize': {
            'enabled': true,
            'targetPages': 200,
            'coveredPages': 90,
            'coveredPercent': 45,
            'coveredParts': 4.5,
            'meetings': {'total': 100, 'done': 40, 'absent': 5},
          },
          'review': {'enabled': false},
        },
        'goals': {
          'note': 'تخريج دفعة',
          'memorizePartsDone': 4.5,
          'memorizePercent': 2.3,
        },
      });

      expect(kpis.students, 12);
      expect(kpis.onTrack, 9);
      // تجاوزَ نصفَ المقرّر (٤٥٪) وقد مضى ٤٠٪ من الفصل ← متقدّم
      expect(kpis.memorize.coveredPercent, 45);
      expect(kpis.elapsedPercent, 40);
      expect(kpis.memorize.meetingsDone, 40);
      expect(kpis.memorize.meetingsAbsent, 5);
      expect(kpis.review.enabled, isFalse);
      expect(kpis.goalNote, 'تخريج دفعة');
    });

    test('استجابةٌ ناقصة لا تُسقط الشاشة', () {
      final kpis = PlanKpis.fromJson(const {});
      expect(kpis.students, 0);
      expect(kpis.memorize.enabled, isFalse);
      expect(kpis.elapsedPercent, isNull);
    });
  });
  // **موعدُ اللقاء — والموعدُ تاريخٌ لا لحظة.**
  //
  // يبنيه الخادمُ منتصفَ ليلٍ بـUTC من أيام دوام الحلقة، فيجب أن يُقرأ
  // كما بُني. ولو قُرئ بساعة القارئ لَانزاح يوماً كاملاً عند من هو غربَ
  // غرينتش، فيُكتب تاريخُ الأربعاء واسمُ الخميس في سطرٍ واحد — وهذا
  // بالضبط ما يَنكسر صامتاً: لا يظهر في بلادٍ شرقَ غرينتش أبداً.
  group('موعد اللقاء', () {
    MeetingCard card(Map<String, dynamic> extra) =>
        MeetingCard.fromJson({'index': 1, ...extra});

    test('يُقرأ باليوم والتاريخ كما رسمه الخادم', () {
      final m = card(const {
        'plannedDate': '2026-07-02T00:00:00.000Z',
        'plannedDay': 'الخميس',
      });
      expect(m.whenLabel, 'الخميس 2026/07/02');
    });

    test('وما انعقد يُقرأ بيومه هو لا بيوم رسمه', () {
      final m = MeetingCard.fromJson({
        'index': 1,
        'plannedDate': '2026-07-02T00:00:00.000Z',
        'plannedDay': 'الخميس',
        'memorize': {
          'progressId': 'p1',
          'type': 'new',
          'fromPage': 1,
          'toPage': 1,
          'pages': 1,
          // انعقد في غير يومه — تأجيلٌ أو تعويض
          'doneAt': DateTime(2026, 7, 5, 12).toIso8601String(),
        },
      });
      expect(m.whenLabel, contains('2026/07/05'));
      expect(m.whenLabel, isNot(contains('07/02')));
      // واسمُه يُشتقّ من تاريخه لا من رسم الخادم
      expect(m.whenLabel, contains('الأحد'));
    });

    test('وبلا موعدٍ ولا انعقادٍ لا يُكتب شيء', () {
      expect(card(const {}).whenLabel, '');
    });
  });
}
