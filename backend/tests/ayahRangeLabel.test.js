const { rangeOf, fullLabel, labelParts } = require('../src/utils/planLabel');
const { pageAyahs, pageOfAyah } = require('../src/utils/ayahs');

/**
 * **وصفُ المدى بالآيات — «الصفحة القادمة + آيتين».**
 *
 * قال صاحبُ الدار: الصفحةُ فيها عشرُ آياتٍ وقد حفظ ثمانياً، فمقرَّرُه
 * القادم «الصفحةُ التالية + هاتان الآيتان». والمدى بعد الترحيل
 * **متّصلٌ واحد** — القرآنُ خطٌّ واحد — فلو وُصف بطرفيه لَقُرئ «عبس ٩
 * إلى النازعات ١٥»: صادقٌ ولا يُفهَم.
 *
 * فيُقسَم ثلاثةَ أقسام: رأسٌ مكسور، وصفحاتٌ تامّةٌ في الوسط، وذيلٌ
 * مكسور — ويُقال كلٌّ بلفظه.
 */

/** صفحةُ النبأ: ٥٨٢، وفيها ثلاثون آية */
const NABA_PAGE = 582;
const naba = pageAyahs(NABA_PAGE);
const nazi = pageAyahs(583);

/** لقاءٌ مداه بالآيات */
const byAyah = (from, to) => ({
  pages: 1,
  units: to - from + 1,
  fromAyah: from,
  toAyah: to,
  fromPage: pageOfAyah(from),
  toPage: pageOfAyah(to)
});

describe('الصفحةُ التامّةُ تُقال صفحةً', () => {
  it('مقرَّرٌ بالصفحات لا يُمَسّ', () => {
    expect(fullLabel({ pages: 1, fromPage: NABA_PAGE, toPage: NABA_PAGE }))
      .toBe('الصفحة 582 — النبأ');
  });

  it('ومدىً بالآيات يملأ صفحةً تامّةً يُقال صفحةً لا آيات', () => {
    expect(rangeOf(byAyah(naba.first, naba.last))).toBe('الصفحة 582');
  });

  it('وصفحتان تامّتان تُقالان صفحتين بسورهما', () => {
    expect(rangeOf(byAyah(naba.first, nazi.last)))
      .toBe('الصفحات 582-583 (النبأ، النازعات)');
  });
});

describe('المكسورُ يُقال بالآيات', () => {
  it('**حفظ ثماني آياتٍ من ثلاثين**', () => {
    expect(fullLabel(byAyah(naba.first, naba.first + 7))).toBe('النبأ 1–8');
  });

  it('**واللقاءُ القادم: الباقي ثمّ الصفحةُ التالية** — وهو المطلوب', () => {
    expect(fullLabel(byAyah(naba.first + 8, nazi.last)))
      .toBe('النبأ 9–30 ثمّ الصفحة 583 (النازعات)');
  });

  it('وآيتان وحدهما تُقالان آيتين', () => {
    expect(fullLabel(byAyah(naba.first + 8, naba.first + 9))).toBe('النبأ 9–10');
  });

  it('وآيةٌ واحدةٌ بلا شَرطة', () => {
    expect(fullLabel(byAyah(naba.first, naba.first))).toBe('النبأ 1');
  });

  it('وصفحاتٌ تامّةٌ بينها ذيلٌ مكسور', () => {
    const out = fullLabel(byAyah(naba.first, pageAyahs(584).first + 2));
    expect(out).toBe('الصفحات 582-583 (النبأ، النازعات) ثمّ النازعات 16–18');
  });
});

describe('ولا يتكرّر الوصف', () => {
  it('**مدىً بالآيات لا يُذيَّل بسورِه ثانيةً**', () => {
    // وإلّا قُرئ «النبأ ١–٨ — النبأ ١–٨»
    const parts = labelParts(byAyah(naba.first, naba.first + 7));
    expect(parts.surahs).toBe('');
    expect(parts.label).toBe('النبأ 1–8');
    expect(parts.label).not.toMatch(/النبأ.*النبأ/);
  });

  it('ومدىً بالصفحات يبقى مذيَّلاً كما كان', () => {
    const parts = labelParts({ pages: 1, fromPage: NABA_PAGE, toPage: NABA_PAGE });
    expect(parts.surahs).toBe('النبأ');
    expect(parts.label).toBe('الصفحة 582 — النبأ');
  });
});

describe('ما لا يُوصَف بالآيات', () => {
  it('لقاءٌ لا مقرَّرَ له', () => {
    expect(rangeOf({ pages: 0, units: 0, fromPage: 582, toPage: 582 })).toBe('');
  });

  it('ومدىً بطرفٍ واحدٍ لا يُقرأ آياتٍ — يرجع إلى الصفحات', () => {
    const out = rangeOf({ pages: 1, fromAyah: naba.first, toAyah: null,
      fromPage: NABA_PAGE, toPage: NABA_PAGE });
    expect(out).toBe('الصفحة 582');
  });

  it('**ومدىً مقلوبٌ لا يُخرج هُراءً**', () => {
    const out = rangeOf({ pages: 1, fromAyah: naba.last, toAyah: naba.first,
      fromPage: NABA_PAGE, toPage: NABA_PAGE });
    expect(out).toBe('الصفحة 582');
  });

  it('ونصفُ صفحةٍ يبقى على وصفه بالأنصاف', () => {
    const out = rangeOf({
      pages: 0.5, fromPage: 342, toPage: 342, fromHalf: 0, toHalf: 0
    });
    expect(out).toBe('نصف صفحة 342 (الأعلى)');
  });
});
