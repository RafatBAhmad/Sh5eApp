const request = require('supertest');
const app = require('../src/server');
const { RECITERS, DEFAULT_RECITER } = require('../src/data/reciters');
const { TOTAL_AYAHS } = require('../src/utils/ayahs');

/**
 * القرّاء — **مفتوحون بلا توثيق، وروابطُهم تُقرأ من الخادم.**
 *
 * الصوتُ يُبثّ من شبكةٍ عامّة لا من خادمنا، فلا كلفةَ فيه ولا بابَ
 * يُغلَق. ولو حُبس خلف `protect` لَرُدّ عنه من لم يدخل بعد، ولو كُتب
 * الجدولُ في التطبيق لَلزم إصدارٌ في المتجر لكلّ قارئٍ يُسحَب.
 */
describe('القرّاء وروابط تلاواتهم', () => {
  const ask = () => request(app).get('/api/public/quran/reciters');

  it('يُجاب بلا توثيق', async () => {
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.reciters.length).toBeGreaterThan(0);
  });

  it('يحمل ترقيمَ المصحف المتّصل — وبه يعرف التطبيق حدودَ ما يطلب', async () => {
    const res = await ask();
    expect(res.body.data.totalAyahs).toBe(TOTAL_AYAHS);
  });

  it('يُسمّي مصدرَ الصوت — وذكرُه شرطُ استعماله', async () => {
    const res = await ask();
    expect(res.body.data.source.name).toBeTruthy();
    expect(res.body.data.source.url).toMatch(/^https:\/\//);
  });

  /**
   * القارئُ الافتراضيُّ لا بدّ أن يكون في الجدول. ولو سُحب قارئٌ وبقي
   * اسمُه افتراضاً لَفتح التطبيقُ على قارئٍ لا رابطَ له: أزرارُ سماعٍ
   * تظهر ولا تعمل.
   */
  it('القارئُ الافتراضيُّ في الجدول', async () => {
    const res = await ask();
    const keys = res.body.data.reciters.map((r) => r.key);
    expect(keys).toContain(res.body.data.defaultReciter);
    expect(res.body.data.defaultReciter).toBe(DEFAULT_RECITER);
  });

  it('لا مفتاحَ مكرَّراً', () => {
    const keys = RECITERS.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  /**
   * **وكلُّ رابطٍ يحمل `{ayah}`.** فمن كتب رابطاً بلا موضعٍ لرقم الآية
   * شحن قارئاً يُسمع الآيةَ الأولى دائماً مهما اختار المستخدم — وذاك
   * عطبٌ لا يُرى إلا بالأذن.
   */
  it('كلُّ رابطٍ آمنٌ ويحمل موضعَ رقم الآية', () => {
    RECITERS.forEach((r) => {
      expect(r.url).toContain('{ayah}');
      expect(r.url).toMatch(/^https:\/\//);
      expect(r.name).toBeTruthy();
      expect(r.key).toMatch(/^[a-z0-9-]+$/);
    });
  });
});
