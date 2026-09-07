const {
  generateSchedule,
  partFirstPage,
  partLastPage,
  partOfPage,
  LAST_PAGE
} = require('../src/utils/planSchedule');

/**
 * جدول الخطة حسابٌ خالص لا يمسّ قاعدة بيانات، فيُختبر وحده — وهو موضع
 * الخطأ: تقسيمُ الصفحات على اللقاءات ومواضع الاختبارات.
 */

describe('حدود الأجزاء', () => {
  it('يغطّي المصحف كلَّه بلا فجوةٍ ولا تداخل', () => {
    expect(partFirstPage(1)).toBe(1);
    expect(partLastPage(30)).toBe(LAST_PAGE);
    for (let n = 1; n < 30; n++) {
      expect(partLastPage(n) + 1).toBe(partFirstPage(n + 1));
    }
  });

  it('الجزء الأول إحدى وعشرون صفحة لا عشرون', () => {
    // لو قسمنا ٦٠٤ على ٣٠ لأخطأنا حدَّ الجزء، فوقع اختباره الأخير في
    // وسط الجزء التالي
    expect(partLastPage(1) - partFirstPage(1) + 1).toBe(21);
  });

  it('يردّ رقم الجزء من الصفحة', () => {
    expect(partOfPage(1)).toBe(1);
    expect(partOfPage(21)).toBe(1);
    expect(partOfPage(22)).toBe(2);
    expect(partOfPage(604)).toBe(30);
  });
});

describe('التقسيم الذي وصفته الدار', () => {
  // صفحةٌ في اللقاء: يتراكم ١ ثم ٢ ثم ٣ ثم ٤ ثم ٥، ثم اختبارٌ يجمع
  // الخمس، ثم يُستأنف من واحد والاختبار الثاني يجمع العشر
  const items = generateSchedule({
    unit: 'page', from: 1, to: 21, pagesPerMeeting: 1
  }).items;

  it('اللقاءات الخمسة الأولى تتراكم صفحةً صفحة', () => {
    for (let i = 0; i < 5; i++) {
      expect(items[i].type).toBe('new');
      expect(items[i].fromPage).toBe(1);
      expect(items[i].toPage).toBe(i + 1);
      expect(items[i].pages).toBe(i + 1);
    }
  });

  it('اللقاء السادس اختبارٌ بخمس صفحات', () => {
    expect(items[5]).toMatchObject({
      type: 'test', testNumber: 1, fromPage: 1, toPage: 5, pages: 5
    });
  });

  it('اللقاء السابع يستأنف من الصفحة السادسة بصفحةٍ واحدة', () => {
    expect(items[6]).toMatchObject({
      type: 'new', fromPage: 6, toPage: 6, pages: 1
    });
  });

  it('اللقاء الثاني عشر اختبارٌ بعشر صفحات من أول الجزء', () => {
    expect(items[11]).toMatchObject({
      type: 'test', testNumber: 2, fromPage: 1, toPage: 10, pages: 10
    });
  });

  it('اختبارات الجزء أربعة لا خمسة، وآخرها يجمعه كلَّه', () => {
    const tests = items.filter((i) => i.type === 'test');
    expect(tests).toHaveLength(4);
    expect(tests.map((t) => t.toPage)).toEqual([5, 10, 15, 21]);
    // الصفحة الحادية والعشرون الزائدة تدخل في الكتلة الأخيرة، ولا
    // تُترك كتلةً خامسة يتبعها اختبارٌ خامس
    expect(tests[3].pages).toBe(21);
  });
});

describe('المصحف كلّه', () => {
  const res = generateSchedule({
    unit: 'part', from: 1, to: 30, pagesPerMeeting: 1
  });

  it('لكل جزءٍ أربعة اختبارات — مئةٌ وعشرون', () => {
    expect(res.items.filter((i) => i.type === 'test')).toHaveLength(120);
  });

  it('كل صفحةٍ تُحفظ مرةً واحدة بلا فجوةٍ ولا تكرار', () => {
    let expected = 1;
    for (const it of res.items.filter((i) => i.type === 'new')) {
      expect(it.newFromPage).toBe(expected);
      expected = it.newToPage + 1;
    }
    expect(expected).toBe(LAST_PAGE + 1);
    expect(res.totalPages).toBe(LAST_PAGE);
  });

  it('لا يتخطّى اختبارُ جزءٍ حدَّ جزئه', () => {
    for (const t of res.items.filter((i) => i.type === 'test')) {
      expect(t.fromPage).toBe(partFirstPage(t.part));
      expect(t.toPage).toBeLessThanOrEqual(partLastPage(t.part));
    }
  });
});

describe('الإدخال بالجزء وبالصفحة سواء', () => {
  it('«الجزء ٣٠» و«٥٨٢-٦٠٤» يولّدان الجدول نفسه', () => {
    const byPart = generateSchedule({ unit: 'part', from: 30, to: 30, pagesPerMeeting: 2 });
    const byPage = generateSchedule({ unit: 'page', from: 582, to: 604, pagesPerMeeting: 2 });
    expect(byPart.items).toEqual(byPage.items);
  });
});

describe('الحدود والمدخلات المعطوبة', () => {
  it('حدّ لقاءات الفصل يقصّ الجدول ويُعلِم أنه قُصّ', () => {
    const res = generateSchedule({
      unit: 'page', from: 1, to: 21, pagesPerMeeting: 1, meetings: 4
    });
    expect(res.items).toHaveLength(4);
    expect(res.truncated).toBe(true);
  });

  it('بلا اختبارات: لقاءاتٌ متراكمة إلى آخر الجزء', () => {
    const res = generateSchedule({
      unit: 'page', from: 1, to: 4, pagesPerMeeting: 1, testsPerPart: 0
    });
    expect(res.items.every((i) => i.type === 'new')).toBe(true);
    expect(res.items).toHaveLength(4);
  });

  it('مدىً مقلوب أو ناقص يردّ جدولاً فارغاً لا جدولاً معطوباً', () => {
    expect(generateSchedule({ from: 10, to: 5 }).items).toHaveLength(0);
    expect(generateSchedule({}).items).toHaveLength(0);
    expect(generateSchedule({ unit: 'part', from: 1, to: 31 }).items).toHaveLength(0);
    expect(generateSchedule({ unit: 'page', from: 1, to: 700 }).items).toHaveLength(0);
  });

  it('كسرُ الصفحة مرفوض: يجعل الكتلة صفحةً فيقع اختبارٌ بعد كل لقاء', () => {
    expect(
      generateSchedule({ from: 1, to: 5, pagesPerMeeting: 0.5 }).items
    ).toHaveLength(0);
    expect(
      generateSchedule({ from: 1, to: 5, pagesPerMeeting: 0 }).items
    ).toHaveLength(0);
  });
});

/**
 * وعاءُ المراجعة: ما حفظه الطالب لا ما هو فيه.
 *
 * وهذا ما شكا منه أهلُ الدار في أوّل استعمال: بطاقةُ اللقاء تقول
 * «الحفظ: ص٥٤٢» و«المراجعة: ص٥٤٢» — الصفحةُ نفسُها تُسمَّع مرّتين في
 * اليوم الواحد. والمراجعةُ إنّما تكون فيما استقرّ، فوعاؤها ما أتمّه.
 */
describe('مدى المحفوظ', () => {
  const { memorizedSpan } = require('../src/utils/planSchedule');

  it('النازلُ يبدأ مراجعتَه بأوّل ما حفظ — الجزء الثلاثين', () => {
    // من حفظ ٣٠ و٢٩: وعاؤه ٥٨٢ فما بعدها، ٤٣ صفحةً (٢٣ + ٢٠)
    expect(memorizedSpan([30, 29], 'desc')).toEqual({
      firstPage: 582,
      pages: 43
    });
  });

  it('والصاعدُ بالجزء الأول', () => {
    // الجزء الأول ٢١ صفحةً والثاني ٢٠
    expect(memorizedSpan([1, 2], 'asc')).toEqual({ firstPage: 1, pages: 41 });
  });

  it('ولا يُعَدّ إلا المتتابع — فالمنقطعُ ليس وعاءً متّصلاً', () => {
    // حفظ ٣٠ و٢٨ ولم يحفظ ٢٩: المتتابع من الثلاثين واحدٌ فقط
    expect(memorizedSpan([30, 28], 'desc')).toEqual({
      firstPage: 582,
      pages: 23
    });
  });

  it('ومن لا محفوظَ له لا مراجعةَ عليه', () => {
    expect(memorizedSpan([], 'desc')).toBeNull();
    expect(memorizedSpan([15], 'asc')).toBeNull();
  });

  it('ووعاءُ المراجعة غيرُ موضع الحفظ — وهذا أصلُ الشكوى', () => {
    const parts = [30, 29];
    const review = memorizedSpan(parts, 'desc');
    // الحفظُ التالي: أوّلُ الجزء ٢٨
    const memorize = partFirstPage(28);
    expect(review.firstPage).not.toBe(memorize);
    expect(review.firstPage).toBe(582);
    expect(memorize).toBe(542);
  });
});
