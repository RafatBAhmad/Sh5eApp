const {
  timesForDay,
  localMinutesOfPrayer,
  formatMinutes,
  METHODS
} = require('../src/services/prayerTimes');

/**
 * حسابُ المواقيت.
 *
 * والمقصودُ هنا ليس اختبارَ المكتبة — تلك مُختبَرةٌ عند أصحابها — بل
 * اختبارُ ما نحن مسؤولون عنه: أن يُقرأ يومُ صاحبه لا يومُ الخادم، وأن
 * تُطبَّق الإزاحةُ والمذهب، وأن يُردّ `null` حيث لا وقت.
 */
describe('مواقيت الصلاة', () => {
  // رام الله، ٢٤ كانون الأول ٢٠٢٦، توقيتُها +٢ شتاءً
  const ramallah = {
    latitude: 31.9038,
    longitude: 35.2034,
    localDate: '2026-12-24',
    utcOffsetMinutes: 120
  };

  const at = (over = {}) =>
    formatMinutes(localMinutesOfPrayer({ ...ramallah, ...over }));

  it('يحسب مواقيت رام الله كما تنشرها دائرة الإفتاء', () => {
    // قيمٌ مرجعية — تُراجَع إن تبدّلت المكتبة أو الطريقة
    expect(at({ prayer: 'fajr' })).toBe('05:09');
    expect(at({ prayer: 'dhuhr' })).toBe('11:39');
    expect(at({ prayer: 'asr' })).toBe('14:23');
    expect(at({ prayer: 'maghrib' })).toBe('16:41');
    expect(at({ prayer: 'isha' })).toBe('18:08');
  });

  /**
   * **وهذا هو جوهرُ الميزة**: العصرُ في كانون الأول غيرُه في حزيران بساعتين
   * ونصف. فمن كتب ساعته بيده كتبها خطأً بعد أسابيع — ولذلك حُسبت.
   */
  it('والعصرُ يتبدّل بتبدّل اليوم — وهو سببُ الحساب كلِّه', () => {
    const winter = localMinutesOfPrayer({ ...ramallah, prayer: 'asr' });
    const summer = localMinutesOfPrayer({
      ...ramallah,
      prayer: 'asr',
      localDate: '2026-06-24',
      utcOffsetMinutes: 180
    });
    expect(summer - winter).toBeGreaterThan(100);
  });

  /**
   * الخادمُ قد يكون في قارّةٍ أخرى. والمكتبةُ تقرأ أجزاء التاريخ بتوقيته
   * المحلّي، فلولا بناءُ التاريخ على الظهيرة لَاختلف الوقتُ باختلاف
   * قارّة الخادم — ولا شيءَ في الطلب يدلّ على ذلك.
   */
  it('ولا يتبدّل بتبدّل توقيت الخادم', () => {
    const original = process.env.TZ;
    const seen = new Set();
    for (const tz of ['UTC', 'America/Los_Angeles', 'Pacific/Auckland']) {
      process.env.TZ = tz;
      seen.add(at({ prayer: 'fajr' }));
    }
    process.env.TZ = original;
    expect(seen.size).toBe(1);
  });

  it('ويُحسب العصرُ عند الحنفية متأخّراً عنه عند الجمهور', () => {
    const shafi = localMinutesOfPrayer({ ...ramallah, prayer: 'asr' });
    const hanafi = localMinutesOfPrayer({
      ...ramallah, prayer: 'asr', madhab: 'hanafi'
    });
    expect(hanafi).toBeGreaterThan(shafi);
    // قريبٌ من ساعة، فمن أهمله أرنّ منبّهه في غير وقت صاحبه
    expect(hanafi - shafi).toBeGreaterThan(20);
  });

  it('وتُطرَح الإزاحةُ قبل الأذان وتُضاف بعده', () => {
    const base = localMinutesOfPrayer({ ...ramallah, prayer: 'fajr' });
    expect(localMinutesOfPrayer({
      ...ramallah, prayer: 'fajr', offsetMinutes: -15
    })).toBe(base - 15);
    expect(localMinutesOfPrayer({
      ...ramallah, prayer: 'fajr', offsetMinutes: 20
    })).toBe(base + 20);
  });

  it('وإزاحةٌ تعبر منتصف الليل تُلفّ ولا تخرج عن اليوم', () => {
    const minutes = localMinutesOfPrayer({
      ...ramallah, prayer: 'isha', offsetMinutes: 120
    });
    expect(minutes).toBeGreaterThanOrEqual(0);
    expect(minutes).toBeLessThan(1440);
  });

  it('وتُفرّق الطرائقُ في الفجر فرقاً يُعتدّ به', () => {
    const jordan = localMinutesOfPrayer({ ...ramallah, prayer: 'fajr' });
    const egypt = localMinutesOfPrayer({
      ...ramallah, prayer: 'fajr', method: 'egypt'
    });
    // ١٨ درجةً مقابل ١٩٫٥ — ستُّ دقائقَ أو نحوُها، وليست سواءً
    expect(jordan).not.toBe(egypt);
  });

  it('وطريقةٌ مجهولة تُردّ إلى الافتراض ولا تُسقِط المنبّه', () => {
    expect(at({ prayer: 'fajr', method: 'لا-وجود-لها' }))
      .toBe(at({ prayer: 'fajr' }));
  });

  it('و`custom` ليست صلاةً فلا وقتَ لها يُحسب', () => {
    expect(localMinutesOfPrayer({ ...ramallah, prayer: 'custom' })).toBeNull();
    expect(localMinutesOfPrayer({ ...ramallah, prayer: 'sahur' })).toBeNull();
  });

  it('وتاريخٌ غير صالح لا يُحسب', () => {
    expect(timesForDay({ ...ramallah, localDate: '24-12-2026' })).toBeNull();
    expect(timesForDay({ ...ramallah, localDate: '' })).toBeNull();
  });

  /**
   * في العروض العالية قد لا يغيب الشفقُ أصلاً، فلا فجرَ ولا عشاء.
   * و`null` تعني «لا يرنّ» — وذاك أهونُ من رنينٍ على وقتٍ مُخترَع.
   */
  it('وحيث لا فجرَ في الصيف يُردّ لا شيء ولا يُخترَع وقت', () => {
    const tromso = timesForDay({
      latitude: 69.6492,
      longitude: 18.9553,
      localDate: '2026-06-21',
      method: 'mwl'
    });
    expect(tromso).not.toBeNull();
    expect(tromso.fajr).toBeNull();
  });

  it('وكلُّ طريقةٍ معروضةٍ تُبنى فعلاً', () => {
    for (const key of Object.keys(METHODS)) {
      expect(localMinutesOfPrayer({ ...ramallah, prayer: 'dhuhr', method: key }))
        .toEqual(expect.any(Number));
    }
  });
});
