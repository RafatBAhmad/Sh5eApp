const { validateArabicFullName, normalizeName } =
  require('../src/utils/arabicName');

/** الاسم الرباعي بالعربية — قاعدة التسجيل وإنشاء الملفات */
describe('Arabic full name', () => {
  it('accepts a four-part Arabic name', () => {
    const r = validateArabicFullName('محمد أديب عثمان الأحمد');
    expect(r.ok).toBe(true);
    expect(r.name).toBe('محمد أديب عثمان الأحمد');
  });

  it('squeezes stray spaces before storing', () => {
    const r = validateArabicFullName('  محمد   أديب  عثمان   الأحمد  ');
    expect(r.ok).toBe(true);
    expect(r.name).toBe('محمد أديب عثمان الأحمد');
  });

  it('refuses a three-part name', () => {
    expect(validateArabicFullName('محمد أديب عثمان').ok).toBe(false);
  });

  it('refuses latin letters and digits', () => {
    expect(validateArabicFullName('Mohammad Adeeb Othman Ahmad').ok).toBe(false);
    expect(validateArabicFullName('محمد أديب عثمان أحمد2').ok).toBe(false);
  });

  it('refuses a one-letter part', () => {
    expect(validateArabicFullName('محمد أ عثمان الأحمد').ok).toBe(false);
  });

  it('refuses an empty name', () => {
    expect(validateArabicFullName('   ').ok).toBe(false);
    expect(validateArabicFullName(undefined).ok).toBe(false);
  });

  it('normalizes on its own too', () => {
    expect(normalizeName(' أ   ب ')).toBe('أ ب');
  });
});
