const request = require('supertest');
const app = require('../src/server');
const { loginUser } = require('./helpers');
const muaalem = require('../src/services/muaalemService');
const { transcribeWords } = require('../src/services/geminiTranscribe');
const { isFreeRegion, SNAPSHOT } = require('../src/services/incomeTier');

// والتفريغُ مُزيَّفٌ هنا: طريقُ المدود مُختبَرٌ في `tajweed.test.js`،
// والمقصودُ ها هنا أيُسلَك أصلاً أم لا
jest.mock('../src/services/geminiTranscribe', () => {
  const actual = jest.requireActual('../src/services/geminiTranscribe');
  return { ...actual, transcribeWords: jest.fn().mockResolvedValue([]) };
});

/**
 * «معلّم القرآن» — محرّكُ التجويد على الفونيمات.
 *
 * **ولا نموذجَ في هذه الاختبارات ولا خدمة.** النموذجُ بايثونٌ على وحدة
 * رسوميات، والمقصودُ هنا ما يفعله الخادمُ بردّه: أيُقابل الموضعَ بما
 * اختاره الطالب؟ أيرجع إلى قياس المدود إن لم تُشغَّل الخدمة؟ أيَفتح
 * البابَ لمن ألزمت الرخصةُ بفتحه له؟
 */
describe('محرّك معلّم القرآن', () => {
  let token;

  beforeEach(async () => {
    const me = await loginUser({
      phoneNumber: '+970590000051',
      name: 'طالب بشير أحمد المتقن'
    });
    token = me.token;
    delete process.env.MUAALEM_URL;
    jest.restoreAllMocks();
    transcribeWords.mockResolvedValue([]);
  });

  afterAll(() => {
    delete process.env.MUAALEM_URL;
  });

  const analyze = (body) => request(app)
    .post('/api/ai/tajweed')
    .set('Authorization', `Bearer ${token}`)
    .send({
      surah: 1,
      from: 1,
      to: 7,
      regionCode: 'PS',
      audio: Buffer.from('fake-wav').toString('base64'),
      ...body
    });

  /** ردٌّ بشكل الخدمة كما توثّقه */
  const report = ({ surah = 1, errors = [] } = {}) => ({
    surah,
    ayahFrom: 1,
    ayahTo: 7,
    uthmaniText: 'ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ',
    errors
  });

  it('بلا عنوانِ خدمةٍ يرجع إلى قياس المدود ولا تنكسر الشاشة', async () => {
    expect(muaalem.configured()).toBe(false);
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.data.engine).toBe('timing');
  });

  it('بعنوانِها يُقدَّم عليها، ويُصرَّح بما قِيسَ', async () => {
    process.env.MUAALEM_URL = 'http://muaalem.test';
    jest.spyOn(muaalem, 'correctRecitation').mockResolvedValue(report({
      errors: [{
        kind: 'tajweed',
        how: 'replace',
        rule: 'الغنّة',
        ruleNote: 'غنّةٌ بمقدار حركتين'
      }]
    }));

    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.data.engine).toBe('muaalem');
    expect(res.body.data.measures).toEqual(['phoneme', 'sifat', 'tajweed']);
    expect(res.body.data.errors).toHaveLength(1);
    expect(res.body.data.errors[0].rule).toBe('الغنّة');
  });

  /**
   * **والخدمةُ تجد الموضعَ بنفسها ولا يُرسَل إليها النصُّ المطلوب.**
   *
   * فإن ردّت سورةً غير التي اختار الطالبُ فقد سمّع غيرَها، ويُقال له
   * ذلك — ولا تُعرَض عليه أخطاءٌ في آياتٍ لم يقصدها فيظنّ أنه أخطأ
   * فيما أصاب.
   */
  it('من سمّع غيرَ ما اختار قيل له، ولم تُعرَض أخطاءُ آياتٍ لم يقصدها', async () => {
    process.env.MUAALEM_URL = 'http://muaalem.test';
    jest.spyOn(muaalem, 'correctRecitation').mockResolvedValue(report({
      surah: 18,
      errors: [{ kind: 'letter', how: 'replace', rule: '' }]
    }));

    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.data.elsewhere).toBe(true);
    expect(res.body.data.errors).toEqual([]);
    expect(res.body.data.note).toContain('ليس المقطعَ');
  });

  it('عطلُ الخدمة يُردّ ٥٠٣ لا ٥٠٠', async () => {
    process.env.MUAALEM_URL = 'http://muaalem.test';
    jest.spyOn(muaalem, 'correctRecitation')
      .mockRejectedValue(new muaalem.MuaalemUnavailable('ساقطة'));

    const res = await analyze();
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('tajweed_unavailable');
  });
});

/**
 * تصنيفُ البنك الدولي — شرطٌ في الرخصة، فيُختبَر كما تُختبَر الأحكام.
 */
describe('تصنيف الدخل', () => {
  it('فلسطينُ ومصرُ من المجّان، والسعوديةُ ليست', async () => {
    expect(await isFreeRegion('PS')).toBe(true);
    expect(await isFreeRegion('EG')).toBe(true);
    expect(await isFreeRegion('SA')).toBe(false);
  });

  /**
   * **والأردنُّ ليس منها** — وكنتُ قلتُ إنه منها فأخطأت: البحثَ أعطاني
   * جدولاً قديماً، وبيانُ البنك الحيُّ يصنّفه «متوسط الدخل الأعلى».
   */
  it('الأردنُّ متوسطُ الدخل الأعلى فلا يدخل في المجّان', async () => {
    expect(await isFreeRegion('JO')).toBe(false);
  });

  it('ما لم يُعرَف بلدُه يُعطى المجّان', async () => {
    expect(await isFreeRegion(null)).toBe(true);
    expect(await isFreeRegion('')).toBe(true);
    expect(await isFreeRegion('XYZ')).toBe(true);
  });

  it('الحروفُ الصغيرة كالكبيرة', async () => {
    expect(await isFreeRegion('ps')).toBe(true);
  });

  it('النسخةُ المؤرَّخةُ ليست فارغةً — وإلّا حُرم مستحقٌّ عند أول عطل', () => {
    expect(SNAPSHOT.size).toBeGreaterThan(50);
  });
});

/**
 * تشكيلُ ردّ الخدمة — وهو موضعُ الزلل: أربعُ قوائمَ للقواعد في كل خطأ،
 * وحقلٌ مكتوبٌ عندهم بخطأٍ إملائيّ.
 */
describe('قراءة ردّ الخدمة', () => {
  const rule = (ar) => ({ name: { ar, en: 'x' }, description: { ar: `${ar}ٌ بيانُها` } });

  /**
   * **المتروكةُ قبل المبدَلة قبل المُقحَمة.** والقائمةُ المرجعيّة
   * (`ref_tajweed_rules`) ليست خطأً: فيها ما أصابه الطالبُ كذلك، فمن
   * عرضها عرض عليه حكماً أتقنه على أنه زلّتُه.
   */
  it('يُعرَض ما أخلَّ به لا ما أصابه', () => {
    const shaped = muaalem.shapeError({
      error_type: 'tajweed',
      speech_error_type: 'replace',
      ref_tajweed_rules: [rule('مدٌّ متصل')],
      missing_tajweed_rules: [rule('الغنّة')],
      replaced_tajweed_rules: [rule('القلقلة')]
    });
    expect(shaped.rule).toBe('الغنّة');
    expect(shaped.rules).toEqual(['الغنّة', 'القلقلة']);
    expect(shaped.kind).toBe('tajweed');
  });

  /** و«preditected» بهذا الرسم في الخدمة، فيُقرأ الرسمان */
  it('يُقرأ الحقلُ بالرسمين — تصحيحُهم يوماً لا يُسقطه', () => {
    expect(muaalem.shapeError({ preditected_ph: 'د' }).said).toBe('د');
    expect(muaalem.shapeError({ predicted_ph: 'د' }).said).toBe('د');
  });

  it('نوعُ الخطأ يُترجَم، وما لم يُعرَف يُعَدّ حرفاً', () => {
    expect(muaalem.shapeError({ error_type: 'tashkeel' }).kind).toBe('tashkeel');
    expect(muaalem.shapeError({ error_type: 'normal' }).kind).toBe('letter');
    expect(muaalem.shapeError({ error_type: 'ما لا يُعرَف' }).kind).toBe('letter');
  });

  /** وشكلُ الموضع قد يكون كائناً أو رقماً، فلا يُفترَض أحدُهما */
  it('الموضعُ يُقرأ كائناً ورقماً، وما لم يُفهَم يُترَك بلا موضع', () => {
    expect(muaalem.placeOf({ sura_idx: 2, aya_idx: 5, uthmani_word_idx: 3 }))
      .toEqual({ surah: 2, ayah: 5, wordIndex: 3 });
    expect(muaalem.placeOf(7)).toEqual({ wordIndex: 7 });
    expect(muaalem.placeOf(null)).toEqual({});
    expect(muaalem.placeOf('غير مفهوم')).toEqual({});
  });

  // ——— ما كشفته تجربةُ الخدمة الحيّة ———

  test('إزاحةُ الحرف تُردُّ إلى كلمتها لا إلى الكلمة الأولى', () => {
    // ردٌّ حقيقيٌّ من الخدمة لتلاوةٍ حُذف منها جزءٌ عمداً: الأخطاءُ
    // الأربعةُ كلُّها في «المستقيم» وهي الكلمةُ الثالثة
    const uthmaniText = 'ٱهْدِنَا ٱلصِّرَٰطَ ٱلْمُسْتَقِيمَ';
    const ctx = { uthmaniText, ayahFrom: 6, ayahTo: 6, wordOffset: 0 };
    const shaped = muaalem.shapeError(
      { uthmani_pos: [23, 25], error_type: 'normal',
        speech_error_type: 'replace', expected_ph: 'مُ', preditected_ph: 'كِ' },
      ctx
    );
    expect(shaped.wordIndex).toBe(2);
    expect(shaped.word).toBe('ٱلْمُسْتَقِيمَ');
    expect(shaped.ayah).toBe(6);
  });

  test('ما امتدّ على آيتين لا يُخمَّن له موضعٌ تُضاء به كلمة', () => {
    const shaped = muaalem.shapeError(
      { uthmani_pos: [6, 8] },
      { uthmaniText: 'كلمةٌ أخرى هنا', ayahFrom: 5, ayahTo: 6, wordOffset: 0 }
    );
    expect(shaped.wordIndex).toBeUndefined();
    expect(shaped.ayah).toBeUndefined();
    // والكلمةُ تبقى معروضةً وإن لم يُضَأْ موضعُها
    expect(shaped.word).toBe('أخرى');
  });

  test('الموضعُ يُزاح بأوّل كلمةٍ طابقتها الخدمة', () => {
    const shaped = muaalem.shapeError(
      { uthmani_pos: [0, 2] },
      { uthmaniText: 'أولى ثانية', ayahFrom: 3, ayahTo: 3, wordOffset: 4 }
    );
    expect(shaped.wordIndex).toBe(4);
  });

  test('wordAtChar يحرس حدودَه', () => {
    expect(muaalem.wordAtChar('أ ب ج', 0)).toEqual({ index: 0, word: 'أ' });
    expect(muaalem.wordAtChar('أ ب ج', 999)).toEqual({ index: 2, word: 'ج' });
    expect(muaalem.wordAtChar('', 3)).toEqual({ index: 0, word: '' });
    expect(muaalem.wordAtChar(null, 3)).toBeNull();
    expect(muaalem.wordAtChar('أ ب', NaN)).toBeNull();
  });
});

describe('سببُ تعذّر الوصول', () => {
  // `fetch` في Node يقول «fetch failed» دائماً والرمزُ في `cause`،
  // فكان السجلُّ لا يدلّ على شيءٍ وصاحبُ المنصّة يخمّن
  test('الرمزُ يُقرأ من cause لا من الرسالة', () => {
    expect(muaalem.codeOf({ cause: { code: 'ENOTFOUND' } })).toBe('ENOTFOUND');
    expect(muaalem.codeOf({ code: 'ECONNREFUSED' })).toBe('ECONNREFUSED');
    expect(muaalem.codeOf({ name: 'AbortError' })).toBe('ETIMEDOUT');
    expect(muaalem.codeOf(new Error('fetch failed'))).toBe('');
  });

  test('ولكلّ رمزٍ عبارةٌ تدلّ على ما يُصلَح', () => {
    expect(muaalem.reasonOf({ cause: { code: 'ENOTFOUND' } }))
      .toContain('MUAALEM_URL');
    expect(muaalem.reasonOf({ cause: { code: 'ECONNREFUSED' } }))
      .toContain('المنفذ');
    expect(muaalem.reasonOf({ name: 'AbortError' })).toContain('الوقت');
    // وما لم يُعرَف يبقى عامّاً ولا يُدّعى فيه علم
    expect(muaalem.reasonOf(new Error('x'))).toContain('تعذّر الوصول');
  });
});

describe('تقريرُ الأسماء حين لا يُعرَف العنوان', () => {
  const muaalem = require('../src/services/muaalemService');

  // رسالةُ «لا يُعرَف» وحدَها لا تفرّق بين اسمٍ خاطئٍ وخدمةٍ ساقطة،
  // والثانيةُ أكثرُ وقوعاً: لا سجلَّ في Railway لخدمةٍ لا تعمل.
  test('يقول إنّ الاسمَ لا سجلَّ له', async () => {
    const was = process.env.MUAALEM_URL;
    process.env.MUAALEM_URL = 'http://no-such-service.railway.internal:8001';
    const report = await muaalem.diagnose();
    expect(report.host).toBe('no-such-service.railway.internal');
    expect(report.aaaa).toEqual([]);
    expect(report.error).toBeTruthy();
    process.env.MUAALEM_URL = was;
  });

  test('ولا يُسأل شيءٌ إن لم يُضبَط العنوان', async () => {
    const was = process.env.MUAALEM_URL;
    delete process.env.MUAALEM_URL;
    const report = await muaalem.diagnose();
    expect(report.host).toBe('');
    expect(report.error).toBe('');
    if (was !== undefined) process.env.MUAALEM_URL = was;
  });
});
