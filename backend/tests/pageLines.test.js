const {
  linesOnPage,
  halvesOfPage,
  halfOf,
  surahStartsOn
} = require('../src/utils/pageLines');
const { SURAH_FIRST_AYAH, pageOfAyah, LAST_PAGE } = require('../src/utils/ayahs');

/**
 * أسطرُ صفحة المصحف — وبها يُقسَم نصفُها.
 *
 * أقلُّ ما يُطلَب من طالبٍ في لقاءٍ نصفُ صفحة، والنصفُ لا يستقيم بعدٍّ
 * أعمى: بانرُ اسم السورة سطرٌ وبسملتُها سطر، والتوبةُ وحدها بلا بسملة.
 */
describe('أسطر الصفحة', () => {
  const pageOfSurah = (surah) => pageOfAyah(SURAH_FIRST_AYAH[surah - 1]);

  it('الصفحةُ التي لا تبدأ فيها سورة خمسةَ عشرَ سطراً', () => {
    expect(surahStartsOn(334)).toEqual([]);
    expect(linesOnPage(334)).toBe(15);
  });

  it('التي تبدأ فيها سورةٌ ثلاثةَ عشر — سطرُ الاسم وسطرُ البسملة', () => {
    const page = pageOfSurah(23); // المؤمنون
    expect(surahStartsOn(page)).toEqual([23]);
    expect(linesOnPage(page)).toBe(13);
  });

  // التوبةُ وحدها بلا بسملة، فلا يُخصَم لها إلّا سطرُ الاسم
  it('صفحةُ التوبة أربعةَ عشر — لا بسملةَ لها', () => {
    const page = pageOfSurah(9);
    expect(surahStartsOn(page)).toEqual([9]);
    expect(linesOnPage(page)).toBe(14);
  });

  it('وما بعدها ثلاثةَ عشر كسائر السور', () => {
    expect(linesOnPage(pageOfSurah(10))).toBe(13); // يونس
  });

  // أواخرُ المصحف تتزاحم فيها السورُ القصار في الصفحة الواحدة
  it('تبدأ فيها سورتان فيُخصَم لكلٍّ سطراها', () => {
    const crowded = [];
    for (let p = 1; p <= LAST_PAGE; p++) {
      if (surahStartsOn(p).length >= 2) crowded.push(p);
    }
    expect(crowded.length).toBeGreaterThan(0);
    for (const p of crowded) {
      const starts = surahStartsOn(p);
      const expected = 15 - starts.reduce((n, s) => n + (s === 9 ? 1 : 2), 0);
      expect(linesOnPage(p)).toBe(Math.max(1, expected));
    }
  });

  it('لا سطرَ لصفحةٍ خارج المصحف', () => {
    expect(linesOnPage(0)).toBe(0);
    expect(linesOnPage(LAST_PAGE + 1)).toBe(0);
    expect(linesOnPage('صفحة')).toBe(0);
    expect(linesOnPage(null)).toBe(0);
  });

  it('ولا تنزل صفحةٌ عن سطرٍ مهما تزاحمت فيها السور', () => {
    for (let p = 1; p <= LAST_PAGE; p++) {
      expect(linesOnPage(p)).toBeGreaterThanOrEqual(1);
      expect(linesOnPage(p)).toBeLessThanOrEqual(15);
    }
  });
});

describe('نصفا الصفحة', () => {
  const pageOfSurah = (surah) => pageOfAyah(SURAH_FIRST_AYAH[surah - 1]);

  it('الخمسةَ عشرَ تنقسم ثمانيةً ثمّ سبعة', () => {
    expect(halvesOfPage(334)).toEqual({ top: 8, bottom: 7, lines: 15 });
  });

  // «نصفُ صفحة المؤمنين سبعةُ أسطرٍ ثمّ ستّة، لا سبعةٌ ونصف»
  it('والثلاثةَ عشرَ سبعةً ثمّ ستّة', () => {
    expect(halvesOfPage(pageOfSurah(23)))
      .toEqual({ top: 7, bottom: 6, lines: 13 });
  });

  it('وصفحةُ التوبة سبعةً ثمّ سبعة', () => {
    expect(halvesOfPage(pageOfSurah(9)))
      .toEqual({ top: 7, bottom: 7, lines: 14 });
  });

  // الأعلى أَولى بالزائد: هو الذي يُبدأ به
  it('الأعلى يأخذ الزائدَ عند الوتر', () => {
    for (let p = 1; p <= LAST_PAGE; p++) {
      const { top, bottom, lines } = halvesOfPage(p);
      expect(top + bottom).toBe(lines);
      expect(top).toBeGreaterThanOrEqual(bottom);
      expect(top - bottom).toBeLessThanOrEqual(1);
    }
  });

  it('ويُوصَف النصفُ باسمه وعدد أسطره', () => {
    const page = pageOfSurah(23);
    expect(halfOf(page, 0))
      .toEqual({ page, half: 0, label: 'الأعلى', lines: 7, pageLines: 13 });
    expect(halfOf(page, 1))
      .toEqual({ page, half: 1, label: 'الأسفل', lines: 6, pageLines: 13 });
  });

  it('وما ليس صفراً فهو الأسفل', () => {
    expect(halfOf(334, 1).label).toBe('الأسفل');
    expect(halfOf(334, 0).label).toBe('الأعلى');
  });
});
