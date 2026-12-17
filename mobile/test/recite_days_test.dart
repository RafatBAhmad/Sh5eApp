import 'package:flutter_test/flutter_test.dart';
import 'package:sh5eapp/models/recite_days.dart';

/// المواظبةُ كما تصل من الخادم.
///
/// **واليومُ نصٌّ لا لحظة.** الخادمُ قسم الأيامَ بتوقيت صاحبها، فمن
/// قرأها بساعة الجهاز أعادها إلى توقيتٍ آخر فزحف حرفُ اليوم يوماً.
void main() {
  group('يومٌ في شريط الأسبوع', () {
    test('حرفُ اليوم من تاريخه لا من ترتيبه', () {
      // ١٦ ديسمبر ٢٠٢٦ أربعاء
      const day = ReciteDay(day: '2026-12-16', ayahs: 5, goal: 5, met: true);
      expect(day.letter, 'ر');
      expect(
        const ReciteDay(day: '2026-12-18', ayahs: 0, goal: 5, met: false)
            .letter,
        'ج',
      );
      expect(
        const ReciteDay(day: '2026-12-20', ayahs: 0, goal: 5, met: false)
            .letter,
        'ح',
      );
    });

    test('يومٌ بلا تاريخٍ صالحٍ لا يُسقط الشاشة', () {
      expect(
        const ReciteDay(day: '', ayahs: 0, goal: 5, met: false).letter,
        '',
      );
    });

    test('يُقرأ من الخادم كما يُرسَل', () {
      final day = ReciteDay.fromJson(const {
        'day': '2026-12-15',
        'ayahs': 7,
        'goal': 5,
        'met': true,
      });
      expect(day.ayahs, 7);
      expect(day.met, isTrue);
      expect(day.letter, 'ث');
    });
  });

  group('ملخّص المواظبة', () {
    test('يُقرأ كاملاً، واليومُ من داخل `today`', () {
      final summary = ReciteSummary.fromJson(const {
        'day': '2026-12-16',
        'goal': 5,
        'today': {'ayahs': 3, 'checked': 2, 'read': 1, 'met': false},
        'streakDays': 4,
        'week': [
          {'day': '2026-12-15', 'ayahs': 5, 'goal': 5, 'met': true},
          {'day': '2026-12-16', 'ayahs': 3, 'goal': 5, 'met': false},
        ],
      });
      expect(summary.goal, 5);
      expect(summary.todayAyahs, 3);
      expect(summary.todayChecked, 2);
      expect(summary.todayRead, 1);
      expect(summary.todayMet, isFalse);
      expect(summary.streakDays, 4);
      expect(summary.week, hasLength(2));
      expect(summary.remaining, 2);
    });

    /// جوابٌ ناقصٌ لا يُسقط البوّابة: البطاقةُ زينةٌ لا عمادٌ، ومن وصله
    /// نصفُ الجواب يرى أصفاراً لا شاشةً حمراء
    test('جوابٌ ناقصٌ يُقرأ أصفاراً', () {
      final summary = ReciteSummary.fromJson(const {});
      expect(summary.goal, 5);
      expect(summary.todayAyahs, 0);
      expect(summary.streakDays, 0);
      expect(summary.week, isEmpty);
      expect(summary.remaining, 5);
    });

    test('ما بقي لا ينزل عن صفرٍ ولو جاوز الهدف', () {
      final summary = ReciteSummary.fromJson(const {
        'goal': 5,
        'today': {'ayahs': 12, 'met': true},
      });
      expect(summary.remaining, 0);
      expect(summary.todayMet, isTrue);
    });
  });
}
