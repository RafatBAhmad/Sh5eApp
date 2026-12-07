jest.mock('../src/utils/logger', () => ({
  warn: jest.fn(), error: jest.fn(), info: jest.fn()
}));
const logger = require('../src/utils/logger');
const {
  zonedNow, zonedDayStart, isKnownZone, DEFAULT_TZ
} = require('../src/utils/zonedTime');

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

/**
 * **عطبُ تشرين: الافتراضُ كان منطقةً لا تُبدّل.**
 *
 * شكوى صاحب الدار: «إذا حطّيت حلقة الساعة ٢ ظهراً التنبيه بيجي إنّها
 * الساعة ١ ظهراً — هذه المشكلة بدأت من لمّا صار توقيت شتوي».
 *
 * وأصلُها أنّ `settings.timezone` كان يُقرأ في ستّة مواضع ولا يكتبه
 * مناولٌ ولا شاشة — فكلُّ دارٍ على الافتراض، وكان `Asia/Riyadh`.
 * والرياضُ UTC+3 طولَ السنة، والخليلُ يُبدّل. فمن نيسان إلى تشرين
 * كانت المنطقتان متطابقتين **فلم يظهر شيء**، ولمّا رجعت الساعةُ
 * افترقتا ساعةً.
 */
describe('عطب تشرين — والافتراضُ منطقةٌ تُبدّل', () => {
  const SUMMER = new Date('2026-07-15T10:00:00Z');
  const WINTER = new Date('2026-12-07T10:00:00Z');

  it('الرياضُ والخليلُ يتطابقان صيفاً — ولذلك لم يُرَ العطبُ سبعةَ أشهر', () => {
    expect(zonedNow(SUMMER, 'Asia/Riyadh').minutes)
      .toBe(zonedNow(SUMMER, 'Asia/Hebron').minutes);
  });

  it('ويفترقان ساعةً شتاءً — فظهر', () => {
    expect(
      zonedNow(WINTER, 'Asia/Riyadh').minutes
      - zonedNow(WINTER, 'Asia/Hebron').minutes
    ).toBe(60);
  });

  it('فتذكيرُ حلقةِ الثانية كان يُرسَل قبلها بساعتين', () => {
    const start = 14 * 60; // حلقةٌ موعدُها «14:00» بساعة الدار
    // الدورةُ تُرسل «قبل ساعة» حين يكون الفرقُ ستّين دقيقة.
    // وبساعة الرياض يقع ذلك حين تكون ساعةُ الخليل الثانيةَ عشرة:
    const atNoonHebron = new Date('2026-12-07T10:00:00Z');
    expect(zonedNow(atNoonHebron, 'Asia/Hebron').minutes).toBe(12 * 60);
    expect(start - zonedNow(atNoonHebron, 'Asia/Riyadh').minutes).toBe(60);
    // فيُرسَل التذكيرُ وقد بقي للحلقة ساعتان لا ساعة
    expect(start - zonedNow(atNoonHebron, 'Asia/Hebron').minutes).toBe(120);
  });

  /**
   * **وهذا هو الحارس**: لو عاد الافتراضُ منطقةً لا تُبدّل لَسقط ههنا.
   * فمنطقةٌ ثابتةٌ تصحّ نصفَ السنة وتُخطئ نصفَها بساعة — بلا شكوى من
   * أحد، إذ المواعيدُ تامّةُ الصورة مُزاحة.
   */
  it('والافتراضُ اليوم منطقةٌ تُبدّل بين الصيف والشتاء', () => {
    const summer = zonedNow(SUMMER, DEFAULT_TZ).minutes;
    const winter = zonedNow(WINTER, DEFAULT_TZ).minutes;
    expect(summer - winter).toBe(60);
  });
});

describe('المنطقةُ تُفحَص قبل أن تُكتَب', () => {
  it('تُقبَل أسماءُ IANA وUTC', () => {
    expect(isKnownZone('Asia/Hebron')).toBe(true);
    expect(isKnownZone('America/New_York')).toBe(true);
    expect(isKnownZone('UTC')).toBe(true);
  });

  it('وتُردّ المنطقةُ المجهولة — حرفٌ ناقصٌ كان يُقرأ UTC صامتاً', () => {
    expect(isKnownZone('Asia/Hebrn')).toBe(false);
    expect(isKnownZone('')).toBe(false);
    expect(isKnownZone(null)).toBe(false);
    expect(isKnownZone('   ')).toBe(false);
  });

  /**
   * **والإزاحةُ الثابتة تُردّ وإن قبلها `Intl`** — وهي تقبلها فعلاً.
   * وهي الداءُ نفسُه: لا تعرف التوقيتَ الصيفيَّ.
   */
  it('وتُردّ الإزاحةُ الثابتة وإن قبلها Intl', () => {
    let intlAccepts = true;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: '+03:00' });
    } catch (_) {
      intlAccepts = false;
    }
    expect(intlAccepts).toBe(true); // فالردُّ ههنا لازمٌ لا زائد
    expect(isKnownZone('+03:00')).toBe(false);
    expect(isKnownZone('+0300')).toBe(false);
    expect(isKnownZone('3')).toBe(false);
  });
});
