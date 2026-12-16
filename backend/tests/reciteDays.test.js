const request = require('supertest');
const app = require('../src/server');
const { loginUser } = require('./helpers');
const ReciteDay = require('../src/models/ReciteDay');
const { SURAH_FIRST_AYAH } = require('../src/utils/ayahs');

/**
 * الهدفُ اليومي وأيامُ المواظبة.
 *
 * **ولا اشتراكَ في هذا الباب.** عدُّ الآيات وحفظُ يومٍ في جدولٍ لا
 * يكلّف تشغيلاً، والمدفوعُ ما يُستهلَك بالثانية. ومن حُبس هذا عنه
 * بقي عدّادُه صفراً أبداً وهو جمهورُ الميزة الأول.
 */
describe('الهدف اليومي وأيام المواظبة', () => {
  let token;

  beforeEach(async () => {
    const me = await loginUser({
      phoneNumber: '+970590000011',
      name: 'طالب بشير أحمد المواظب'
    });
    token = me.token;
  });

  const get = (query = '') => request(app)
    .get(`/api/ai/recite-days${query}`)
    .set('Authorization', `Bearer ${token}`);

  const post = (body) => request(app)
    .post('/api/ai/recite-days')
    .set('Authorization', `Bearer ${token}`)
    .send(body);

  it('يُقرأ بلا اشتراكٍ ولا رصيد — والهدفُ خمسٌ ابتداءً', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.data.goal).toBe(5);
    expect(res.body.data.today.ayahs).toBe(0);
    expect(res.body.data.streakDays).toBe(0);
    expect(res.body.data.week).toHaveLength(7);
  });

  it('يُسجَّل المدى فيُعَدّ، ويُسجَّل بلا اشتراكٍ كذلك', async () => {
    const res = await post({ surah: 18, from: 1, to: 5, source: 'read' });
    expect(res.status).toBe(200);
    expect(res.body.data.added).toBe(5);
    expect(res.body.data.today.ayahs).toBe(5);
    expect(res.body.data.today.read).toBe(5);
    expect(res.body.data.today.met).toBe(true);
  });

  /**
   * **من أعاد آيةً عشراً لم يتلُ عشراً.** ولو عُدّ البلاغُ لا الآية
   * لَبلغ هدفَ اليومِ من يضغط الزرَّ على آيةٍ واحدةٍ خمسَ مرّات.
   */
  it('المُعادُ لا يُعَدّ مرّتين', async () => {
    await post({ surah: 18, from: 1, to: 5 });
    const res = await post({ surah: 18, from: 3, to: 7 });
    expect(res.body.data.added).toBe(2);
    expect(res.body.data.today.ayahs).toBe(7);
  });

  it('تُحفَظ الآياتُ بالترقيم المتّصل — وهو ترقيمُ المصحف المرفق', async () => {
    await post({ surah: 18, from: 1, to: 3 });
    const row = await ReciteDay.findOne({ day: { $exists: true } }).lean();
    const first = SURAH_FIRST_AYAH[17];
    expect(row.ayahs.sort((a, b) => a - b)).toEqual([first, first + 1, first + 2]);
  });

  it('يُفصَل ما جاء من تسميعٍ عمّا جاء من قراءة', async () => {
    await post({ surah: 1, from: 1, to: 3, source: 'read' });
    const res = await post({ surah: 1, from: 4, to: 7, source: 'check' });
    expect(res.body.data.today.read).toBe(3);
    expect(res.body.data.today.checked).toBe(4);
  });

  it('مدىً خارج السورة يُردّ — ولا يُصدَّق العميل', async () => {
    const res = await post({ surah: 1, from: 1, to: 20 });
    expect(res.status).toBe(400);
  });

  /**
   * **وسورةٌ كاملةٌ تُسجَّل في بلاغٍ واحد.** المنتقي يسمح باختيار
   * الكهف كلِّها، فلو رُدَّ ما جاوز خمسين آيةً لَسقط التسجيلُ صامتاً
   * على من فعل ما سُمح له به.
   */
  it('سورةٌ كاملةٌ تُسجَّل في بلاغٍ واحد', async () => {
    const res = await post({ surah: 18, from: 1, to: 110 });
    expect(res.status).toBe(200);
    expect(res.body.data.added).toBe(110);
    expect(res.body.data.today.ayahs).toBe(110);
  });

  it('يُغيَّر الهدفُ فيَسري على اليوم الجاري', async () => {
    await post({ surah: 18, from: 1, to: 5 });
    const res = await request(app)
      .patch('/api/ai/recite-days/goal')
      .set('Authorization', `Bearer ${token}`)
      .send({ goal: 20 });
    expect(res.status).toBe(200);
    expect(res.body.data.goal).toBe(20);
    expect(res.body.data.today.met).toBe(false);
    expect(res.body.data.week[6].goal).toBe(20);
  });

  it('هدفٌ خارج الحدّ يُردّ', async () => {
    const res = await request(app)
      .patch('/api/ai/recite-days/goal')
      .set('Authorization', `Bearer ${token}`)
      .send({ goal: 0 });
    expect(res.status).toBe(400);
  });
});

/**
 * قسمةُ الأيام وحسابُ السلسلة — حسابٌ خالصٌ لا قاعدةَ فيه.
 *
 * وخطؤه بساعةٍ يُقصّر سلسلةَ مواظبةٍ بيومٍ كامل، ولا شيءَ في الشاشة
 * يقول أين وقع.
 */
describe('قسمة الأيام', () => {
  it('اليومُ يومُ صاحبه لا يومُ الخادم', () => {
    const at = new Date('2026-12-16T22:30:00.000Z');
    // في فلسطين (+٢) الساعةُ نصفُ الواحدة من ليلة السابع عشر
    expect(ReciteDay.dayKey(at, 120)).toBe('2026-12-17');
    expect(ReciteDay.dayKey(at, 0)).toBe('2026-12-16');
    // وفي لوس أنجلوس (−٨) ما زالت ظهيرةَ السادس عشر
    expect(ReciteDay.dayKey(at, -480)).toBe('2026-12-16');
  });

  it('أمسُ يُحسَب على النصّ — وعلى أوّل الشهر والسنة', () => {
    expect(ReciteDay.previousDay('2026-12-17')).toBe('2026-12-16');
    expect(ReciteDay.previousDay('2026-03-01')).toBe('2026-02-28');
    expect(ReciteDay.previousDay('2027-01-01')).toBe('2026-12-31');
    // ٢٠٢٨ كبيسة
    expect(ReciteDay.previousDay('2028-03-01')).toBe('2028-02-29');
  });

  const met = (day, ayahs, goal = 5) => ({ day, ayahs, goal });

  it('السلسلةُ أيامٌ متتالية بلغت أهدافَها', () => {
    const days = [
      met('2026-12-16', 6),
      met('2026-12-15', 5),
      met('2026-12-14', 9)
    ];
    expect(ReciteDay.streakOf(days, '2026-12-16')).toBe(3);
  });

  /**
   * **ويومُ اليوم لا يُطالَب ببلوغ هدفه.** من هدفُه خمسٌ وقد تلا ثلاثاً
   * ما زال في يومه بقيّة. فلو عُدّ كسائر الأيام لَرأى سلسلتَه تنهار كلَّ
   * صباحٍ ثم تعود — وذلك يُيئس لا يُحفّز.
   */
  it('يومٌ ناقصٌ لم ينتهِ بعدُ لا يكسر السلسلة', () => {
    const days = [
      met('2026-12-16', 3),
      met('2026-12-15', 5),
      met('2026-12-14', 5)
    ];
    expect(ReciteDay.streakOf(days, '2026-12-16')).toBe(2);
  });

  it('يومٌ فائتٌ يكسرها', () => {
    const days = [
      met('2026-12-16', 5),
      met('2026-12-14', 5),
      met('2026-12-13', 5)
    ];
    expect(ReciteDay.streakOf(days, '2026-12-16')).toBe(1);
  });

  /**
   * هدفُ كلِّ يومٍ محفوظٌ معه: من رفع هدفَه اليومَ من خمسٍ إلى عشرين
   * لا تُهدَم مواظبةُ شهرٍ مضى لأنّ أيامَه لم تبلغ العشرين.
   */
  it('يُقاس كلُّ يومٍ بهدفه هو', () => {
    const days = [
      met('2026-12-16', 20, 20),
      met('2026-12-15', 6, 5),
      met('2026-12-14', 6, 20)
    ];
    expect(ReciteDay.streakOf(days, '2026-12-16')).toBe(2);
  });

  it('بلا أيامٍ لا سلسلة', () => {
    expect(ReciteDay.streakOf([], '2026-12-16')).toBe(0);
  });
});
