const { meetingDates, dayName } = require('../src/utils/meetingDates');

const ymd = (d) => d.toISOString().slice(0, 10);

/**
 * تواريخُ اللقاءات — حلقةٌ دوامُها السبتَ والثلاثاءَ والخميس.
 *
 * وهذه حالُ «أبطال الإسلام» بعينها: فصلٌ يبدأ ٢٠٢٦/٠٧/٠١ (أربعاء)،
 * فاللقاءُ الأوّل الخميسُ الذي يليه لا الأربعاءُ نفسُه.
 */
describe('تواريخ اللقاءات', () => {
  const days = [
    { day: 'saturday', startTime: '18:00' },
    { day: 'tuesday', startTime: '18:00' },
    { day: 'thursday', startTime: '15:00' }
  ];

  it('تبدأ من أوّل يومٍ من أيام الحلقة يقع في البدء أو بعده', () => {
    // ٢٠٢٦/٠٧/٠١ أربعاء — وليس من أيامها، فأوّلُها الخميس ٠٢
    const out = meetingDates({ startDate: '2026-07-01', days, count: 4 });
    expect(out.map(ymd)).toEqual([
      '2026-07-02', // الخميس
      '2026-07-04', // السبت
      '2026-07-07', // الثلاثاء
      '2026-07-09' // الخميس
    ]);
  });

  it('ويومُ البدء نفسُه لقاءٌ إن كان من أيامها', () => {
    // ٢٠٢٦/٠٧/٠٤ سبت — وهو من أيامها، فهو اللقاء الأوّل
    const out = meetingDates({ startDate: '2026-07-04', days, count: 2 });
    expect(out.map(ymd)).toEqual(['2026-07-04', '2026-07-07']);
  });

  it('ولا تنقص عن العدد المطلوب ولو طال الفصل', () => {
    const out = meetingDates({ startDate: '2026-07-01', days, count: 40 });
    expect(out).toHaveLength(40);
    // ثلاثةٌ في الأسبوع: الأربعون تقع في نحوِ ثلاثةَ عشرَ أسبوعاً
    const weeks =
      (out[39].getTime() - out[0].getTime()) / (7 * 24 * 3600 * 1000);
    expect(weeks).toBeGreaterThan(12);
    expect(weeks).toBeLessThan(14);
  });

  it('ويومٌ واحدٌ في الأسبوع يُعطي أسبوعاً بين لقاءَين', () => {
    const out = meetingDates({
      startDate: '2026-07-01', days: ['friday'], count: 3
    });
    expect(out.map(ymd)).toEqual(['2026-07-03', '2026-07-10', '2026-07-17']);
  });

  it('وتُقبل الأيامُ مجرّدةً كما تُقبل بجدولها', () => {
    const a = meetingDates({ startDate: '2026-07-01', days, count: 3 });
    const b = meetingDates({
      startDate: '2026-07-01',
      days: ['saturday', 'tuesday', 'thursday'],
      count: 3
    });
    expect(a.map(ymd)).toEqual(b.map(ymd));
  });

  /**
   * وما لا يُحسَب لا يُخمَّن: حلقةٌ بلا أيام دوامٍ لا تواريخَ للقاءاتها،
   * فتُترك البطاقةُ بلا تاريخٍ ولا يُكتب لها يومٌ من عندنا.
   */
  it('وبلا أيامٍ أو بلا تاريخِ بدءٍ لا تُخترَع تواريخ', () => {
    expect(meetingDates({ startDate: '2026-07-01', days: [], count: 5 }))
      .toEqual([]);
    expect(meetingDates({ startDate: null, days, count: 5 })).toEqual([]);
    expect(meetingDates({ startDate: 'ليس تاريخاً', days, count: 5 }))
      .toEqual([]);
    expect(meetingDates({ startDate: '2026-07-01', days, count: 0 }))
      .toEqual([]);
  });

  it('ويومٌ مكرَّرٌ في الجدول لا يُعَدُّ مرّتين', () => {
    const out = meetingDates({
      startDate: '2026-07-01',
      days: [{ day: 'friday' }, { day: 'friday' }],
      count: 2
    });
    expect(out.map(ymd)).toEqual(['2026-07-03', '2026-07-10']);
  });

  it('واسمُ اليوم عربيّ', () => {
    expect(dayName('2026-07-02')).toBe('الخميس');
    expect(dayName('2026-07-04')).toBe('السبت');
    expect(dayName('2026-07-07')).toBe('الثلاثاء');
    expect(dayName(null)).toBe('');
    expect(dayName('ليس تاريخاً')).toBe('');
  });
});
