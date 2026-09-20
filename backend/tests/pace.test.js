const { paceFor, generateSchedule } = require('../src/utils/planSchedule');

/**
 * **الكميةُ في اللقاء تُحسَب ولا تُقسَم قسمةً ساذجة.**
 *
 * قال صاحبُ الدار: «يقسم المادة المطلوبة على عدد اللقاءات». وظاهرُ
 * القسمة `صفحات ÷ لقاءات` — **وهو خطأ**: الاختباراتُ لقاءاتٌ أيضاً ولا
 * مقرَّرَ جديدَ فيها، فمن قسم على عددها كلِّه خرج جدولُه أطولَ من فصله
 * بمقدار اختباراته. **ولا يظهر ذلك إلّا بعد فوات الفصل.**
 */
describe('كميةُ اللقاء المحسوبة', () => {
  /** كم لقاءً يُنتجه هذا المكيال فعلاً — به يُقاس الجواب */
  const needs = (cfg, step) =>
    generateSchedule({ ...cfg, pagesPerMeeting: step, meetings: null })
      .items.length;

  test('**تسع الفصلَ ولا تفيض عنه**', () => {
    const cfg = { unit: 'part', from: 1, to: 1, testsPerPart: 4 };
    const got = paceFor({ ...cfg, meetings: 30 });
    expect(needs(cfg, got.pagesPerMeeting)).toBeLessThanOrEqual(30);
    expect(got.meetingsNeeded).toBe(needs(cfg, got.pagesPerMeeting));
  });

  /**
   * الجزءُ الأوّل إحدى وعشرون صفحة، وأربعةُ اختباراتٍ تزيدها إلى خمسٍ
   * وعشرين بمكيال الصفحة. والقسمةُ الساذجة ٢١÷٣٠ تُعطي نصفَ صفحة —
   * وهي تحتاج ستّةً وأربعين لقاءً، أي ستّةَ عشرَ فوق الفصل.
   */
  test('ولا تُقسَم على اللقاءات قسمةً تُهمل الاختبارات', () => {
    const cfg = { unit: 'part', from: 1, to: 1, testsPerPart: 4 };
    expect(paceFor({ ...cfg, meetings: 30 }).pagesPerMeeting).toBe(1);

    // وهذا ما كانت تُعطيه القسمةُ الساذجة، وهذا ما يقع بها
    expect(needs(cfg, 0.5)).toBeGreaterThan(30);
  });

  test('وتتبدّل بتبدّل الاختبارات — فهي جزءٌ من الحساب', () => {
    const base = { unit: 'part', from: 1, to: 3, meetings: 24 };
    const withTests = paceFor({ ...base, testsPerPart: 4 });
    const without = paceFor({ ...base, testsPerPart: 0 });
    expect(withTests.pagesPerMeeting)
      .toBeGreaterThan(without.pagesPerMeeting);
  });

  test('ويُؤخذ أصغرُ ما يسع الفصل — أرفقُ بالطالب', () => {
    const cfg = { unit: 'part', from: 1, to: 1, testsPerPart: 4 };
    const got = paceFor({ ...cfg, meetings: 30 });
    // وما دونه بنصفٍ يفيض
    expect(needs(cfg, got.pagesPerMeeting - 0.5)).toBeGreaterThan(30);
  });

  test('وتعمل بالسور كما تعمل بالأجزاء', () => {
    const got = paceFor({
      unit: 'surah', from: 67, to: 114, testsPerPart: 4, meetings: 30
    });
    expect(got).not.toBeNull();
    expect(got.meetingsNeeded).toBeLessThanOrEqual(30);
  });

  test('ولا تخرج عمّا يقبله النموذج: نصفٌ فأكثر، وأنصافٌ كاملة', () => {
    for (const meetings of [1, 5, 12, 30, 60, 200]) {
      const got = paceFor({
        unit: 'part', from: 1, to: 5, testsPerPart: 4, meetings
      });
      expect(got.pagesPerMeeting).toBeGreaterThanOrEqual(0.5);
      expect(got.pagesPerMeeting).toBeLessThanOrEqual(20);
      expect(Number.isInteger(got.pagesPerMeeting * 2)).toBe(true);
    }
  });

  /**
   * **ولو لم يسعه الفصلُ بأوسع مكيالٍ رُدَّ أوسعُه ولم يُردّ فارغاً.**
   *
   * فيُقال للشيخ «يلزمك كذا لقاءً» ويرى الرقمَ، ولا يُترك أمام حقلٍ
   * خالٍ لا يدري لِمَ خلا.
   */
  test('ومدىً لا يسعه الفصلُ يُردّ بأوسع مكيالٍ مع عدد ما يلزم', () => {
    const got = paceFor({
      unit: 'part', from: 1, to: 30, testsPerPart: 4, meetings: 10
    });
    expect(got).not.toBeNull();
    expect(got.pagesPerMeeting).toBe(20);
    expect(got.meetingsNeeded).toBeGreaterThan(10);
  });

  test('وما لا يصحّ يُردّ فارغاً لا يُقوَّم', () => {
    expect(paceFor({ unit: 'part', from: 1, to: 1, meetings: 0 })).toBeNull();
    expect(paceFor({ unit: 'part', from: 5, to: 1, meetings: 10 })).toBeNull();
    expect(paceFor({ unit: 'part', from: 1, to: 1 })).toBeNull();
    expect(paceFor()).toBeNull();
  });
});

/**
 * **ولا يُقترَح ما لا يُعرَض في الشاشة.**
 *
 * فسقفُ الحفظ خمسُ صفحاتٍ وسقفُ المراجعة عشرون — والحافظُ لا يحفظ
 * خمساً فما فوق. وكان الحسابُ يبحث إلى العشرين في المسارَين، فيردُّ
 * لمسارِ حفظٍ عشرين، فتُكتَب في الخطة **ولا يُوافقها خيارٌ معروض** —
 * فينظر الشيخُ فلا يرى شيئاً مختاراً ولا يدري لِمَ.
 */
describe('سقفُ المسار', () => {
  const wide = { unit: 'part', from: 1, to: 30, testsPerPart: 4, meetings: 10 };

  /**
   * **ولا يكفي السقفُ وحدَه: السلَّمُ متفاوتُ الدرجات.**
   *
   * سلَّمُ المراجعة أنصافٌ إلى الخمسة ثمّ ٦ و٨ و١٠ و١٥ و٢٠. وكان
   * الحسابُ يبحث نصفاً نصفاً إلى السقف، فيردُّ سبعةً أو أحدَ عشرَ —
   * **وهي داخلَ السقف ولا خيارَ لها معروض**. فتُكتَب في الخطة، فينظر
   * الشيخُ إلى صفِّ الخيارات فلا يرى شيئاً مختاراً ولا يدري لِمَ.
   */
  const REVIEW = [
    0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6, 8, 10, 15, 20
  ];

  test('**لا يُقترَح إلّا ما في سلَّم الشاشة**', () => {
    for (const to of [3, 7, 12, 20, 30]) {
      for (const meetings of [4, 9, 17, 40, 120]) {
        const got = paceFor({
          unit: 'part', from: 1, to, testsPerPart: 4, meetings, allowed: REVIEW
        });
        expect(REVIEW).toContain(got.pagesPerMeeting);
      }
    }
  });

  /** ثلاثةُ أجزاءٍ في ثمانيةَ عشرَ لقاءً: جوابُ الأنصاف **سبعةٌ** */
  const between = { unit: 'part', from: 1, to: 3, testsPerPart: 4, meetings: 18 };

  test('وبلا سلَّمٍ يردُّ ما بين درجتين فلا يُوافقه خيار', () => {
    const free = paceFor(between);
    expect(free.pagesPerMeeting).toBe(7);
    expect(REVIEW).not.toContain(7);

    const snapped = paceFor({ ...between, allowed: REVIEW });
    expect(snapped.pagesPerMeeting).toBe(8);
  });

  test('ويبقى أصغرَ ما يسع الفصلَ من درجات السلَّم', () => {
    const got = paceFor({ ...between, allowed: REVIEW });
    expect(REVIEW).toContain(got.pagesPerMeeting);
    expect(got.meetingsNeeded).toBeLessThanOrEqual(18);

    // والدرجةُ التي تحته في السلَّم تفيض عن الفصل
    const at = REVIEW.indexOf(got.pagesPerMeeting);
    expect(at).toBeGreaterThan(0);
    const below = REVIEW[at - 1];
    const needs = generateSchedule({
      ...between, pagesPerMeeting: below, meetings: null
    }).items.length;
    expect(needs).toBeGreaterThan(18);
  });

  test('وسلَّمُ الحفظِ لا يُتجاوَز ولو ضاق الفصل', () => {
    const MEMORIZE = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
    const got = paceFor({ ...wide, allowed: MEMORIZE });
    expect(got.pagesPerMeeting).toBe(5);
    expect(got.meetingsNeeded).toBeGreaterThan(10);
  });

  test('وسلَّمٌ فاسدٌ يعود إلى الأنصاف ولا يُسقِط الحساب', () => {
    for (const bad of [[], ['س', null], [0, -3, 1e9], 'سلّم', {}, null]) {
      const got = paceFor({ ...wide, allowed: bad });
      expect(got).not.toBeNull();
      expect(got.pagesPerMeeting).toBeGreaterThanOrEqual(0.5);
      expect(got.pagesPerMeeting).toBeLessThanOrEqual(20);
    }
  });

  test('ودرجاتٌ مبعثرةٌ أو مكرَّرةٌ أو فاسدةٌ تُرتَّب وتُنقَّى', () => {
    // سلَّمٌ مقلوبٌ فيه مكرَّرٌ وفاسدٌ وما يتجاوز الحدّ
    const got = paceFor({
      ...between, allowed: [20, 8, 'س', 8, 6, 99, 0.1, null]
    });
    // فيُؤخَذ أصغرُ الثلاثة الصحيحة الذي يسع الفصل — لا أوّلُ المكتوب
    expect(got.pagesPerMeeting).toBe(8);
    expect(got.meetingsNeeded).toBeLessThanOrEqual(18);
  });

  test('**الحفظُ لا يتجاوز خمساً ولو ضاق الفصل**', () => {
    expect(paceFor({ ...wide, maxPace: 5 }).pagesPerMeeting).toBe(5);
    // وبلا سقفٍ كان يردّ عشرين
    expect(paceFor(wide).pagesPerMeeting).toBe(20);
  });

  test('ولا يتجاوزه في حالٍ من الأحوال', () => {
    for (const to of [1, 5, 15, 30]) {
      for (const meetings of [1, 3, 10, 40, 300]) {
        const got = paceFor({
          unit: 'part', from: 1, to, testsPerPart: 4, meetings, maxPace: 5
        });
        expect(got.pagesPerMeeting).toBeLessThanOrEqual(5);
      }
    }
  });

  test('وسقفٌ فاسدٌ أو غائبٌ يعود إلى العشرين لا يُسقِط', () => {
    for (const bad of [null, undefined, 0, -3, 'س', NaN, 1e9]) {
      const got = paceFor({ ...wide, maxPace: bad });
      expect(got).not.toBeNull();
      expect(got.pagesPerMeeting).toBeLessThanOrEqual(20);
      expect(got.pagesPerMeeting).toBeGreaterThanOrEqual(0.5);
    }
  });
});
