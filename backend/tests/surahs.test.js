const {
  SURAHS,
  surahAt,
  surahsInRange,
  surahLabel
} = require('../src/utils/surahs');
const { partFirstPage } = require('../src/utils/planSchedule');

/**
 * جدولُ السور بياناتٌ لا حساب، وخطؤه لا يُمسَك بمنطق — يُمسَك بمراسٍ
 * معلومةٍ يعرفها كلُّ حافظ. فتُثبَّت هنا: من قال «الصفحة ٥٤٢» فقد قال
 * «المجادلة»، ومن قال «أوّل جزء عمّ» فقد قال «النبأ».
 */
describe('السور وصفحاتها', () => {
  it('مراسٍ معلومة', () => {
    expect(surahAt(1)).toBe('الفاتحة');
    expect(surahAt(2)).toBe('البقرة');
    expect(surahAt(293)).toBe('الكهف');
    expect(surahAt(440)).toBe('يس');
    expect(surahAt(542)).toBe('المجادلة');
    expect(surahAt(562)).toBe('الملك');
    expect(surahAt(582)).toBe('النبأ');
  });

  it('وأوائلُ الأجزاء المشهورة', () => {
    // جزء عمّ يبدأ بالنبأ، وتبارك بالملك، وقد سمع الله بالمجادلة
    expect(surahAt(partFirstPage(30))).toBe('النبأ');
    expect(surahAt(partFirstPage(29))).toBe('الملك');
    expect(surahAt(partFirstPage(28))).toBe('المجادلة');
    expect(surahAt(partFirstPage(1))).toBe('الفاتحة');
  });

  it('مئةٌ وأربع عشرة سورةً بترتيب المصحف', () => {
    expect(SURAHS).toHaveLength(114);
    expect(SURAHS[0][0]).toBe(1);
    expect(SURAHS[113][0]).toBe(114);
    expect(SURAHS[113][1]).toBe('الناس');
    // الصفحاتُ لا تتناقص: سورةٌ بعد سورةٍ لا تسبقها في المصحف
    for (let i = 1; i < SURAHS.length; i += 1) {
      expect(SURAHS[i][2]).toBeGreaterThanOrEqual(SURAHS[i - 1][2]);
    }
  });

  it('والصفحةُ الواحدة قد تحمل أكثر من سورة', () => {
    // آخرُ صفحةٍ فيها ثلاث
    expect(surahsInRange(604, 604)).toEqual(['الإخلاص', 'الفلق', 'الناس']);
  });

  it('ووسطُ سورةٍ طويلةٍ يُنسَب إليها وإن لم تبدأ فيه', () => {
    // البقرة تبدأ في ٢ وتمتدّ، فصفحةُ ٣٠ منها
    expect(surahAt(30)).toBe('البقرة');
  });

  it('والوصفُ يُقصَر فلا يصير فهرساً', () => {
    expect(surahLabel(542, 542)).toBe('المجادلة');
    // جزءٌ كاملٌ فيه سورٌ كثيرة: ثلاثٌ ثم «…»
    const many = surahLabel(542, 561);
    expect(many.endsWith('…')).toBe(true);
    expect(many.split('،')).toHaveLength(3);
  });

  it('ومدىً غيرُ صالحٍ لا يرمي', () => {
    expect(surahsInRange(10, 5)).toEqual([]);
    expect(surahsInRange(null, null)).toEqual([]);
    expect(surahLabel(0, 0)).toBe('');
  });
});
