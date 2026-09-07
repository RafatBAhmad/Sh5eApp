const {
  SURAH_AYAHS,
  PAGE_FIRST_AYAH,
  TOTAL_AYAHS,
  pageAyahs,
  ayahsOnPage,
  surahAyahOf,
  pageOfAyah
} = require('../src/utils/ayahs');
const { SURAHS } = require('../src/utils/surahs');
const { PART_START_PAGE } = require('../src/utils/planSchedule');

/**
 * جدولا الآيات — وصدقُهما يُعاد إثباتُه في كل بناء.
 *
 * وُلّدا من حزمة `quran-meta` (رواية حفص) لا من ذاكرةٍ ولا تقدير. ثم
 * قُوبلا بما في المستودع من جداولَ كُتبت قبلهما وعلى غير طريقهما:
 * أوائلُ صفحات السور ال١١٤، وأوائلُ الأجزاء الثلاثين. فإن تطابقت
 * كلُّها صدّق كلُّ جدولٍ صاحبَه — وهذه المقابلة هي الحجّة، لا قولي.
 */
describe('جدول الآيات', () => {
  it('١١٤ سورةً مجموعُ آياتها ٦٢٣٦', () => {
    expect(SURAH_AYAHS).toHaveLength(114);
    expect(SURAH_AYAHS.reduce((a, b) => a + b, 0)).toBe(TOTAL_AYAHS);
    // ومعالمُ معلومة: البقرة والفاتحة والناس والكوثر
    expect(SURAH_AYAHS[0]).toBe(7);
    expect(SURAH_AYAHS[1]).toBe(286);
    expect(SURAH_AYAHS[107]).toBe(3);
    expect(SURAH_AYAHS[113]).toBe(6);
  });

  it('٦٠٤ صفحةً وحدٌّ بعدها', () => {
    expect(PAGE_FIRST_AYAH).toHaveLength(605);
    expect(PAGE_FIRST_AYAH[0]).toBe(1);
    expect(PAGE_FIRST_AYAH[604]).toBe(TOTAL_AYAHS + 1);
    // ولا تنقص صفحةٌ عن آية ولا تتراجع
    for (let p = 1; p <= 604; p += 1) {
      expect(ayahsOnPage(p)).toBeGreaterThan(0);
    }
  });

  it('تُصدّقها أوائلُ صفحات السور ال١١٤ المكتوبةُ على غير طريقها', () => {
    for (const [n, name, start] of SURAHS) {
      const firstAyah = SURAH_AYAHS
        .slice(0, n - 1)
        .reduce((a, b) => a + b, 1);
      expect(`${name}:${pageOfAyah(firstAyah)}`).toBe(`${name}:${start}`);
    }
  });

  it('وتُصدّقها أوائلُ الأجزاء الثلاثين', () => {
    // أوّلُ آيةٍ في أوّل صفحةٍ من الجزء تقع في تلك الصفحة نفسِها
    for (let j = 1; j <= 30; j += 1) {
      const page = PART_START_PAGE[j - 1];
      expect(pageOfAyah(pageAyahs(page).first)).toBe(page);
    }
  });

  it('من الترقيم المتّصل إلى السورة وموضعها', () => {
    expect(surahAyahOf(1)).toEqual({ surah: 1, ayah: 1 });
    expect(surahAyahOf(8)).toEqual({ surah: 2, ayah: 1 });
    expect(surahAyahOf(TOTAL_AYAHS)).toEqual({ surah: 114, ayah: 6 });
    // ٥٤٢ أوّلُ المجادلة (٥٨) — كما في جدول السور
    expect(surahAyahOf(pageAyahs(542).first)).toEqual({ surah: 58, ayah: 1 });
    // و٥٨٢ أوّلُ النبأ (٧٨)، وهي أوّلُ الجزء الثلاثين
    expect(surahAyahOf(pageAyahs(582).first)).toEqual({ surah: 78, ayah: 1 });
  });

  it('وآخرُ صفحةٍ فيها الإخلاصُ والفلقُ والناس — خمسَ عشرة آية', () => {
    expect(ayahsOnPage(604)).toBe(4 + 5 + 6);
  });

  it('وما خرج عن الحدّ يُردّ لا يُخمَّن', () => {
    expect(pageAyahs(0)).toBeNull();
    expect(pageAyahs(605)).toBeNull();
    expect(surahAyahOf(0)).toBeNull();
    expect(surahAyahOf(TOTAL_AYAHS + 1)).toBeNull();
    expect(pageOfAyah('كلام')).toBeNull();
  });
});
