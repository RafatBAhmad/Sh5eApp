const { surahPageRange, SURAHS, LAST_PAGE } = require('../src/utils/surahs');
const { generateSchedule } = require('../src/utils/planSchedule');

/**
 * المدى بالسور: «من الملك إلى الناس» لا «من ٥٦٢ إلى ٦٠٤».
 *
 * والمزلقةُ فيه أنّ **الصفحة الواحدة تحمل أكثر من سورة**، فآخرُ صفحةٍ
 * في سورةٍ ليست «أوّلَ التي بعدها ناقصةً واحدة» على إطلاقه.
 */
describe('مدى السور', () => {
  test('سورةٌ طويلةٌ تُعطي مداها', () => {
    expect(surahPageRange(2, 2)).toEqual({ firstPage: 2, lastPage: 49 });
    expect(surahPageRange(6, 6)).toEqual({ firstPage: 128, lastPage: 150 });
  });

  test('ومدىً بين سورتين يمتدّ من أولى الأولى إلى آخرة الثانية', () => {
    expect(surahPageRange(67, 114)).toEqual({ firstPage: 562, lastPage: 604 });
  });

  test('والمصحفُ كلُّه من الفاتحة إلى الناس', () => {
    expect(surahPageRange(1, 114))
      .toEqual({ firstPage: 1, lastPage: LAST_PAGE });
  });

  /**
   * ثلاثُ سورٍ في صفحةٍ واحدة — ولو حُسبت النهايةُ بالطرح وحدَه لخرجت
   * قبلَ البداية، فيصير المدى معكوساً ويسقط المولِّد أو يُخرج جدولاً
   * فارغاً بلا أن يقول لأحدٍ لِمَ.
   */
  test('**وسورةٌ تُشارِك صفحتَها غيرَها لا تسبق نهايتُها بدايتَها**', () => {
    // العصر والهُمَزة والفيل كلُّها تبدأ في ٦٠١
    expect(SURAHS[102][2]).toBe(601);
    expect(SURAHS[103][2]).toBe(601);
    expect(surahPageRange(103, 103)).toEqual({ firstPage: 601, lastPage: 601 });

    // والإخلاص والفلق والناس في ٦٠٤
    expect(surahPageRange(112, 112)).toEqual({ firstPage: 604, lastPage: 604 });
    expect(surahPageRange(113, 113)).toEqual({ firstPage: 604, lastPage: 604 });
    expect(surahPageRange(114, 114)).toEqual({ firstPage: 604, lastPage: 604 });

    // والفاتحةُ وحدها في صفحتها
    expect(surahPageRange(1, 1)).toEqual({ firstPage: 1, lastPage: 1 });
  });

  test('وما لا يصحّ يُردّ فارغاً لا يُقوَّم', () => {
    expect(surahPageRange(5, 3)).toBeNull();
    expect(surahPageRange(0, 5)).toBeNull();
    expect(surahPageRange(1, 115)).toBeNull();
    expect(surahPageRange(null, 5)).toBeNull();
    expect(surahPageRange('س', 'ر')).toBeNull();
  });
});

describe('الجدولُ يُولَّد من مدىً بالسور', () => {
  test('كما يُولَّد من مدىً بالصفحات سواءً بسواء', () => {
    const bySurah = generateSchedule({
      unit: 'surah', from: 112, to: 114, pagesPerMeeting: 1, testsPerPart: 0
    });
    const byPage = generateSchedule({
      unit: 'page', from: 604, to: 604, pagesPerMeeting: 1, testsPerPart: 0
    });
    expect(bySurah.items).toEqual(byPage.items);
    expect(bySurah.totalPages).toBe(1);
  });

  test('ومدىً أوسع: الملك إلى الناس ثلاثٌ وأربعون صفحة', () => {
    const r = generateSchedule({
      unit: 'surah', from: 67, to: 114, pagesPerMeeting: 1, testsPerPart: 0
    });
    expect(r.totalPages).toBe(604 - 562 + 1);
    expect(r.items[0].fromPage).toBe(562);
  });

  test('ووحدةٌ لا تُعرَف لا تُقرأ صفحاتٍ خُلسةً', () => {
    // المدى ٦٧→١١٤ بالصفحات يقع خارج المصحف، فلو أُسقطت الوحدةُ
    // وقُرئ رقمُ السورة صفحةً لَخرج جدولٌ لا معنى له
    const r = generateSchedule({
      unit: 'surah', from: 1, to: 200, pagesPerMeeting: 1
    });
    expect(r.items).toEqual([]);
  });
});
