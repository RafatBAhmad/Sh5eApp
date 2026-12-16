const request = require('supertest');
const app = require('../src/server');
const { loginUser } = require('./helpers');
const User = require('../src/models/User');
const { uthmaniWords } = require('../src/utils/quranText');
const { letterCount } = require('../src/utils/maddTiming');
const {
  transcribeWords,
  TranscribeUnavailable
} = require('../src/services/geminiTranscribe');

jest.mock('../src/services/geminiTranscribe', () => {
  const actual = jest.requireActual('../src/services/geminiTranscribe');
  return { ...actual, transcribeWords: jest.fn() };
});

/**
 * تحليلُ التجويد — المدفوعُ وحدَه مع التسميع.
 *
 * **ولا نموذجَ في هذه الاختبارات.** التفريغُ مُستبدَلٌ بمُزيَّفٍ يُعطي
 * الكلماتِ بتوقيتاتها، لأنّ المقصودَ ها هنا الحسابُ لا النموذج: أنّ
 * التوقيتَ يُنسَب إلى صاحبه، وأنّ المدَّ يُقاس بإيقاع الطالب، وأنّ
 * البابَ لا يُفتَح لمن لم يدفع.
 */
describe('تحليل التجويد', () => {
  let token;
  let userId;

  const fatiha = uthmaniWords(1, 1, 7);
  const MADD_AT = 28;

  /** تلاوةٌ منتظمة: مئةُ مليّ ثانيةٍ للحرف، والمدُّ مُشبَعٌ بحركاته */
  const said = (words, { maddMs } = {}) => words.map((word, i) => {
    const letters = letterCount(word);
    const ms = i === MADD_AT && maddMs !== undefined
      ? maddMs
      : letters * 100;
    return { text: word, startMs: i * 1000, endMs: i * 1000 + ms, ms };
  });

  /** مدٌّ لازمٌ أُعطيَ ستَّ حركات: حرفان زائدان على الطبيعيّ */
  const full = (letters) => (letters + 2) * 100;

  beforeEach(async () => {
    const me = await loginUser({
      phoneNumber: '+970590000031',
      name: 'طالب بشير أحمد المجوّد'
    });
    token = me.token;
    userId = me.user._id || me.user.id;
    transcribeWords.mockReset();
  });

  const analyze = (body) => request(app)
    .post('/api/ai/tajweed')
    .set('Authorization', `Bearer ${token}`)
    .send({
      surah: 1,
      from: 1,
      to: 7,
      audio: Buffer.from('fake-wav').toString('base64'),
      ...body
    });

  const grant = () => User.findByIdAndUpdate(userId, {
    'ai.creditSeconds': 600
  });

  /**
   * **وهذا هو الشرطُ الذي اشترطه صاحبُ التطبيق نصّاً**: ما كلّفه
   * تشغيلُه مالاً لا يُعطى بلا اشتراك. والتحليلُ يُرسل التسجيلَ إلى
   * نموذجٍ يُحاسِب على ثوانيه.
   */
  it('بلا اشتراكٍ ولا رصيدٍ يُردّ — والتفريغُ لا يُنادى أصلاً', async () => {
    const res = await analyze();
    expect(res.status).toBe(402);
    expect(transcribeWords).not.toHaveBeenCalled();
  });

  it('مدٌّ أُعطيَ ستَّ حركاتٍ لا يُنبَّه عليه', async () => {
    await grant();
    transcribeWords.mockResolvedValue(
      said(fatiha, { maddMs: full(letterCount(fatiha[MADD_AT])) })
    );

    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.data.calibrated).toBe(true);
    expect(res.body.data.beat).toBe(100);
    expect(res.body.data.judged).toBe(1);
    expect(res.body.data.findings).toHaveLength(0);
    expect(res.body.data.measures).toEqual(['madd']);
  });

  it('مدٌّ قُصِّر يُنبَّه عليه بالحركات', async () => {
    await grant();
    transcribeWords.mockResolvedValue(
      said(fatiha, { maddMs: letterCount(fatiha[MADD_AT]) * 100 })
    );

    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.data.findings).toHaveLength(1);
    expect(res.body.data.findings[0].index).toBe(MADD_AT);
    expect(res.body.data.findings[0].harakat).toBe(6);
    expect(res.body.data.findings[0].shortByHarakat).toBe(4);
  });

  /**
   * **وهذا هو موضعُ الزلل في الباب كلِّه.** التوقيتُ يأتي مرقَّماً
   * بترتيب ما نُطق، والمدودُ مرقَّمةٌ بترتيب المصحف. فمن تَرَك كلمةً
   * انزاح كلُّ ما بعدها بواحد — فيُنسَب زمنُ «أَنعَمتَ» إلى
   * «ٱلضَّآلِّينَ» ويُقال للطالب «قصّرتَ» في مدٍّ أشبعه.
   *
   * ولذلك تُقابَل كلماتُ التفريغ نفسُها ويُؤخَذ `actualIndex`.
   */
  it('كلمةٌ تُركت لا تُزحزح التوقيتَ عن صاحبه', async () => {
    await grant();
    const spoken = said(fatiha, {
      maddMs: full(letterCount(fatiha[MADD_AT]))
    });
    // تُركت «مَٰلِكِ» (الكلمةُ الثامنة) فنقص المنطوقُ واحداً
    spoken.splice(7, 1);
    transcribeWords.mockResolvedValue(spoken);

    const res = await analyze();
    expect(res.status).toBe(200);
    // ولو انزاح التوقيتُ لَظهر هنا تقصيرٌ لم يقع
    expect(res.body.data.findings).toHaveLength(0);
    expect(res.body.data.skipped).toBe(0);
  });

  it('تسجيلٌ لم يُفهَم منه كلامٌ لا يُحكَم عليه', async () => {
    await grant();
    transcribeWords.mockResolvedValue([]);

    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.data.calibrated).toBe(false);
    expect(res.body.data.findings).toHaveLength(0);
  });

  it('تعذُّرُ التفريغ يُردّ ٥٠٣ لا ٥٠٠ — عطلٌ لا خطأُ طالب', async () => {
    await grant();
    transcribeWords.mockRejectedValue(new TranscribeUnavailable('معطّل'));

    const res = await analyze();
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('transcribe_unavailable');
  });

  it('مقطعٌ أطولُ من حدّ التحليل يُردّ قبل أن يُنفَق عليه', async () => {
    await grant();
    const res = await analyze({ surah: 2, from: 1, to: 40 });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('too_long');
    expect(transcribeWords).not.toHaveBeenCalled();
  });

  it('آيةٌ خارج السورة تُردّ', async () => {
    await grant();
    const res = await analyze({ surah: 1, from: 1, to: 9 });
    expect(res.status).toBe(400);
    expect(transcribeWords).not.toHaveBeenCalled();
  });

  it('بلا تسجيلٍ يُردّ', async () => {
    await grant();
    const res = await analyze({ audio: '' });
    expect(res.status).toBe(400);
    expect(transcribeWords).not.toHaveBeenCalled();
  });
});
