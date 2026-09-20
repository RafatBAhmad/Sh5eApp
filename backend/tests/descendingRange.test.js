const {
  generateSchedule,
  partFirstPage,
  partLastPage
} = require('../src/utils/planSchedule');

/**
 * **النازلُ ليس عكسَ الصاعد: صاعدٌ داخل الجزء، نازلٌ بين الأجزاء.**
 *
 * وصفَها صاحبُ الدار بحالةٍ بعينها: طالبٌ حفظ الثلاثين والتاسع
 * والعشرين، فاتجاهُه نازلٌ يُستنبَط. وخطّتُه الفرديّةُ **من ٥٢٢ إلى
 * ٥٦١** — تُكتَب صاعدةً كما يُكتَب كلُّ مدى، ولا يُكلَّف أن يكتبها
 * معكوسة.
 *
 * فيلزم أن يبدأ من **٥٤٢** (أوّلِ الجزء ٢٨) فيمضي إلى ٥٦١، **ثمّ
 * يرجع إلى ٥٢٢** (أوّلِ الجزء ٢٧) فيمضي إلى ٥٤١ — وبه تنتهي الخطة.
 *
 * وكان المولِّدُ يمشي صاعداً دائماً ولا يقبل وسمَ الاتجاه أصلاً، فكان
 * يسوقه من ٥٢٢ — **وهو لا يحفظ هكذا**.
 */
describe('الجدولُ النازل', () => {
  /** أرقامُ الصفحات بترتيب ما يُسمَّع جديداً */
  const newPages = (cfg) =>
    generateSchedule({ testsPerPart: 0, pagesPerMeeting: 1, ...cfg })
      .items.filter((i) => i.type === 'new')
      .map((i) => i.newFromPage);

  test('حدودُ الجزأين كما قالها صاحبُ الدار', () => {
    expect([partFirstPage(27), partLastPage(27)]).toEqual([522, 541]);
    expect([partFirstPage(28), partLastPage(28)]).toEqual([542, 561]);
  });

  test('**يبدأ بالجزء ٢٨ ثمّ ينزل إلى ٢٧** — والمدى مكتوبٌ صاعداً', () => {
    const pages = newPages({ unit: 'page', from: 522, to: 561, direction: 'desc' });

    expect(pages[0]).toBe(542);
    expect(pages[19]).toBe(561);
    expect(pages[20]).toBe(522);
    expect(pages[39]).toBe(541);
    expect(pages).toHaveLength(40);
  });

  test('ولا تُهمَل صفحةٌ ولا تُكرَّر', () => {
    const pages = newPages({ unit: 'page', from: 522, to: 561, direction: 'desc' });
    expect(new Set(pages).size).toBe(40);
    expect([...pages].sort((a, b) => a - b)[0]).toBe(522);
    expect([...pages].sort((a, b) => a - b)[39]).toBe(561);
  });

  test('والصاعدُ على حاله لم يُمَسّ', () => {
    const pages = newPages({ unit: 'page', from: 522, to: 561, direction: 'asc' });
    expect(pages[0]).toBe(522);
    expect(pages[39]).toBe(561);
  });

  test('وبلا وسمٍ يُمشى صاعداً — فالخططُ القائمة لا تنقلب', () => {
    const noFlag = newPages({ unit: 'page', from: 522, to: 561 });
    const asc = newPages({ unit: 'page', from: 522, to: 561, direction: 'asc' });
    expect(noFlag).toEqual(asc);
  });

  test('ويعمل بالأجزاء كما يعمل بالصفحات', () => {
    const pages = newPages({ unit: 'part', from: 27, to: 28, direction: 'desc' });
    expect(pages[0]).toBe(542);
    expect(pages[20]).toBe(522);
  });

  /**
   * ثلاثةُ أجزاءٍ نازلةً: ٣٠ ثمّ ٢٩ ثمّ ٢٨ — كلٌّ صاعدٌ في نفسه.
   */
  test('وثلاثةُ أجزاءٍ تُزار من أعلاها إلى أدناها', () => {
    const pages = newPages({ unit: 'part', from: 28, to: 30, direction: 'desc' });
    expect(pages[0]).toBe(partFirstPage(30));
    expect(pages[pages.length - 1]).toBe(partLastPage(28));

    // وكلُّ جزءٍ صاعدٌ في نفسه
    const at30 = pages.indexOf(partFirstPage(30));
    expect(pages[at30 + 1]).toBe(partFirstPage(30) + 1);
  });

  test('وجزءٌ واحدٌ لا فرقَ فيه بين الاتجاهين', () => {
    expect(newPages({ unit: 'part', from: 28, to: 28, direction: 'desc' }))
      .toEqual(newPages({ unit: 'part', from: 28, to: 28, direction: 'asc' }));
  });

  /**
   * **والاختباراتُ تتبع الأجزاءَ لا ترتيبَ الزيارة.**
   *
   * فلكلِّ جزءٍ اختباراتُه الأربعة يجمع بها الجزءَ من أوّله — ولا
   * يتبدّل ذلك بأن زِيرَ الجزءُ أوّلاً أو آخراً.
   */
  test('ولكلِّ جزءٍ اختباراتُه وإن زِير آخِراً', () => {
    const r = generateSchedule({
      unit: 'page', from: 522, to: 561, pagesPerMeeting: 1,
      testsPerPart: 4, direction: 'desc'
    });
    const tests = r.items.filter((i) => i.type === 'test');
    expect(tests.filter((t) => t.part === 28)).toHaveLength(4);
    expect(tests.filter((t) => t.part === 27)).toHaveLength(4);

    // وأوّلُ اختبارٍ في الجدول هو أوّلُ اختبارات الجزء ٢٨ — إذ زِير أوّلاً
    expect(tests[0].part).toBe(28);
    expect(tests[0].testNumber).toBe(1);
    expect(tests[0].fromPage).toBe(542);
  });

  /**
   * **والمُستأنَفُ يرفع البدءَ في أوّل جزءٍ يُزار وحدَه.**
   *
   * فالصاعدُ يُستأنَف برفع قاع المدى، والنازلُ لا — إذ ترتيبُ زيارته
   * ليس ترتيبَ الأرقام. فمن أتمّ ٥٤٢-٥٥٠ بقي عليه ٥٥١-٥٦١ **ثمّ
   * الجزءُ ٢٧ كلُّه**، ولو رُفع القاعُ إلى ٥٥١ سقط الجزءُ ٢٧ صامتاً.
   */
  test('**المُستأنَفُ يرفع البدءَ ولا يُسقط ما تحته**', () => {
    const pages = newPages({
      unit: 'page', from: 522, to: 561, direction: 'desc', resumeFrom: 551
    });
    expect(pages[0]).toBe(551);
    expect(pages[10]).toBe(561);
    expect(pages[11]).toBe(522);
    expect(pages[pages.length - 1]).toBe(541);
    expect(pages).toHaveLength(31);
  });

  test('ولا يُعمَل به في الصاعد: قاعُ مداه مُستأنَفُه', () => {
    const withResume = newPages({
      unit: 'page', from: 1, to: 30, direction: 'asc', resumeFrom: 15
    });
    expect(withResume[0]).toBe(1);
  });

  test('ومُستأنَفٌ خارجَ المدى أو فاسدٌ لا يُغيّر شيئاً', () => {
    const plain = newPages({ unit: 'page', from: 522, to: 561, direction: 'desc' });
    for (const bad of [null, undefined, 0, -5, 'س', 522, 700, NaN]) {
      expect(newPages({
        unit: 'page', from: 522, to: 561, direction: 'desc', resumeFrom: bad
      })).toEqual(plain);
    }
  });

  test('ومُستأنَفٌ عند أوّل جزءٍ آخَرَ يُتمّ ما تحته كاملاً', () => {
    // أُتمّ الجزءُ ٢٨ كلُّه، فالباقي الجزءُ ٢٧ وحدَه
    const pages = newPages({
      unit: 'page', from: 522, to: partLastPage(27), direction: 'desc'
    });
    expect(pages[0]).toBe(522);
    expect(pages[pages.length - 1]).toBe(541);
    expect(pages).toHaveLength(20);
  });

  test('وحدُّ لقاءات الفصل يقصّ من آخر النازل لا من آخر الصاعد', () => {
    const r = generateSchedule({
      unit: 'page', from: 522, to: 561, pagesPerMeeting: 1,
      testsPerPart: 0, direction: 'desc', meetings: 5
    });
    expect(r.items).toHaveLength(5);
    expect(r.items[0].newFromPage).toBe(542);
    expect(r.items[4].newFromPage).toBe(546);
    expect(r.truncated).toBe(true);
  });
});
