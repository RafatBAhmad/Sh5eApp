jest.mock('../src/utils/logger', () => ({
  warn: jest.fn(), error: jest.fn(), info: jest.fn()
}));
const logger = require('../src/utils/logger');
const { zonedNow, zonedDayStart } = require('../src/utils/zonedTime');

/**
 * ساعةُ الدار لا ساعةُ الخادم.
 *
 * والحالةُ التي كشفت العطب محفوظةٌ هنا بأرقامها: إشعارٌ وصل الساعةَ
 * ٧:٥٧ مساءً يقول «تبدأ حلقتك بعد ساعة (18:00)». ولا يستقيم إلا أن
 * تكون الساعةُ المقروءة متأخّرةً ثلاثَ ساعات — وهي ساعةُ الخادم على
 * UTC والدارُ على UTC+3.
 */
describe('ساعة الدار', () => {
  // اللحظةُ التي وصل فيها الإشعار في الشكوى
  const MOMENT = new Date('2026-09-07T16:57:00Z');

  it('تقرأ الساعة في منطقة الدار', () => {
    expect(zonedNow(MOMENT, 'UTC').minutes).toBe(16 * 60 + 57);
    expect(zonedNow(MOMENT, 'Asia/Riyadh').minutes).toBe(19 * 60 + 57);
  });

  it('وبها يظهر العطب: الموعد ١٨:٠٠ ليس بعد ساعة', () => {
    const start = 18 * 60;
    // بساعة الخادم: ٦٣ دقيقة — فيقع في نافذة «قبل ساعة» ويُرسَل
    expect(start - zonedNow(MOMENT, 'UTC').minutes).toBe(63);
    // وبساعة الدار: مضى الموعد بمئةٍ وسبعَ عشرة دقيقة
    expect(start - zonedNow(MOMENT, 'Asia/Riyadh').minutes).toBe(-117);
  });

  it('واليومُ يوم الدار — ينقلب قبل يوم الخادم أو بعده', () => {
    const late = new Date('2026-09-07T22:30:00Z');
    expect(zonedNow(late, 'UTC').ymd).toBe('2026-09-07');
    expect(zonedNow(late, 'Asia/Tokyo').ymd).toBe('2026-09-08');
    expect(zonedNow(late, 'Asia/Tokyo').dayName).toBe('tuesday');

    // ومنتصفُ ليل الدار صفرُ دقائقها لا صفرُ دقائق الخادم
    const flip = new Date('2026-09-07T21:00:00Z');
    expect(zonedNow(flip, 'Asia/Riyadh')).toMatchObject({
      dayName: 'tuesday',
      minutes: 0,
      ymd: '2026-09-08'
    });
  });

  it('ويومُ الدار يُكتب منتصفَ ليل UTC كما تُكتب التواريخ التقويمية', () => {
    expect(zonedDayStart(MOMENT, 'Asia/Riyadh').toISOString())
      .toBe('2026-09-07T00:00:00.000Z');
    expect(zonedDayStart(MOMENT, 'Asia/Riyadh', 1).toISOString())
      .toBe('2026-09-08T00:00:00.000Z');
    // وغدُ طوكيو ليلةَ الاثنين هو التاسع لا الثامن
    expect(zonedDayStart(new Date('2026-09-07T22:30:00Z'), 'Asia/Tokyo', 1)
      .toISOString()).toBe('2026-09-09T00:00:00.000Z');
  });

  /**
   * ومنطقةٌ لا يعرفها النظامُ تُقرأ UTC ولا تُسقِط الدورة.
   *
   * **وعلى هذا يُبنى رجوعُ `instituteToday` إلى المنطقة الافتراضية**
   * عند تعذُّر قراءة إعدادات الدار: لو رمت هذه لَسقط الطلبُ كلُّه.
   * ومعها الفراغُ وغلطةُ الهجاء — فـ`Asia/Riyad` تُكتَب ولا تُقرأ.
   */
  it('ومنطقةٌ لا يعرفها النظام تُقرأ UTC ولا تُسقِط الدورة', () => {
    for (const bad of ['Nowhere/Nope', 'Not/AZone', '', 'Asia/Riyad', '???']) {
      expect(() => zonedNow(MOMENT, bad)).not.toThrow();
      expect(zonedNow(MOMENT, bad)).toEqual(zonedNow(MOMENT, 'UTC'));
    }
  });

  /**
   * **ومنطقةٌ مجهولةٌ تُقال، ومرّةً واحدة.**
   *
   * فالصمتُ عليها هو العطبُ الأوّل عائداً: دارٌ في `Asia/Hebron`
   * تُكتَب `Asia/Hebrn` فتُقرأ ساعتُها UTC، فيُرسَل تذكيرُها بفرق
   * التوقيت — وهو عينُ ما كُتب هذا الملفُّ لإصلاحه، ولا يُرى في شيء.
   *
   * **ومرّةً لا في كلّ نداء**: `cache` تحفظ الفشلَ، ولو قيل في كلّ
   * نداءٍ لَغرق السجلُّ فلم يُقرأ.
   */
  it('**وتُقال المنطقةُ المجهولةُ مرّةً لا في كلّ نداء**', () => {
    logger.warn.mockClear();
    const typo = `Asia/Hebrn_${Date.now()}`;
    for (let i = 0; i < 5; i += 1) zonedNow(MOMENT, typo);
    const mine = logger.warn.mock.calls
      .filter((c) => JSON.stringify(c).includes(typo));
    expect(mine).toHaveLength(1);
    expect(JSON.stringify(mine[0])).toContain('UTC');
  });

  it('وتُراعى فروقُ الصيف بنفسها', () => {
    // لندن صيفاً على UTC+1، وشتاءً على UTC
    const summer = new Date('2026-07-01T12:00:00Z');
    const winter = new Date('2026-01-01T12:00:00Z');
    expect(zonedNow(summer, 'Europe/London').minutes).toBe(13 * 60);
    expect(zonedNow(winter, 'Europe/London').minutes).toBe(12 * 60);
  });
});
