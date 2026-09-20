/**
 * **الدخولُ بالبصمة — رمزٌ للجهاز لا كلمةُ مرورٍ مخزَّنة.**
 *
 * جلسةُ المستخدم تنقضي بعد سبعة أيّام من تركها فيُطلَب منه كتابةُ كلمة
 * مروره. والمطلوبُ أن يدخل ببصمته — **ولا تُحفَظ كلمتُه في الجهاز لأجل
 * ذلك**: هي واحدةٌ يُعيدها الناسُ في مواضعَ أخرى، ولا تُبطَل عن بُعد
 * إلّا بتغييرها كلِّها. فيُمنَح الجهازُ رمزاً له وحده.
 *
 * **والبصمةُ حارسُ الجهاز لا حجّةٌ عند الخادم**: الخادمُ يعلم أنّ الرمزَ
 * الذي أصدره جاءه، لا أنّ لمساً وقع.
 */

const request = require('supertest');
const { loginUser, app, TEST_PASSWORD } = require('./helpers');
const TrustedDevice = require('../src/models/TrustedDevice');
const User = require('../src/models/User');

describe('رمزُ الجهاز المأذون', () => {
  let me;

  const enroll = (body = {}) => request(app)
    .post('/api/auth/devices')
    .set('Authorization', `Bearer ${me.token}`)
    .send({ name: 'هاتفي', platform: 'android', ...body });

  const loginWith = (deviceToken) => request(app)
    .post('/api/auth/devices/login')
    .send({ deviceToken });

  beforeEach(async () => {
    me = await loginUser({
      phoneNumber: '+966500000081', name: 'رأفت بشير أحمد الداخل'
    });
  });

  it('**يُصدَر الرمزُ ويُدخَل به بلا كلمة سر**', async () => {
    const made = await enroll().expect(201);
    const token = made.body.data.deviceToken;
    expect(typeof token).toBe('string');
    expect(token.length).toBeGreaterThan(20);

    const res = await loginWith(token).expect(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.phoneNumber).toBe('+966500000081');
  });

  /**
   * **ولا يُكتب الخامُ في القاعدة**: من قرأها لم يجد ما يدخل به. ورمزُ
   * التجديد في هذا المستودع يُخزَّن خاماً، وعمرُه سبعةُ أيّام — وهذا
   * عمرُه شهور، فلا يُسوَّى به.
   */
  it('**والمخزونُ جُزاءتُه لا هو**', async () => {
    const made = await enroll().expect(201);
    const token = made.body.data.deviceToken;

    const doc = await TrustedDevice.findOne({ user: me.user.id }).lean();
    expect(doc.tokenHash).not.toBe(token);
    expect(doc.tokenHash).toBe(TrustedDevice.hash(token));
    // ولا حقلَ فيه الخام
    expect(JSON.stringify(doc)).not.toContain(token);
  });

  it('ورمزٌ لا يُعرَف يُردّ', async () => {
    await enroll().expect(201);
    const res = await loginWith('ليس رمزاً').expect(401);
    expect(res.body.code).toBe('DEVICE_NOT_TRUSTED');
  });

  it('ورمزٌ فارغ يُردّ ولا يُفتَح به أوّلُ ما في القاعدة', async () => {
    await enroll().expect(201);
    await loginWith('').expect(401);
  });

  it('**والمُبطَلُ لا يُدخَل به** — وهو بابُ الجهاز الضائع', async () => {
    const made = await enroll().expect(201);
    const token = made.body.data.deviceToken;

    const list = await request(app)
      .get('/api/auth/devices')
      .set('Authorization', `Bearer ${me.token}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].name).toBe('هاتفي');

    await request(app)
      .delete(`/api/auth/devices/${made.body.data.deviceId}`)
      .set('Authorization', `Bearer ${me.token}`)
      .expect(200);

    await loginWith(token).expect(401);
  });

  /** ولا يُبطل أحدٌ أجهزةَ غيره */
  it('ولا يُبطَل جهازُ حسابٍ آخر', async () => {
    const made = await enroll().expect(201);
    const other = await loginUser({
      phoneNumber: '+966500000082', name: 'سعيد بن عليّ الآخر'
    });

    await request(app)
      .delete(`/api/auth/devices/${made.body.data.deviceId}`)
      .set('Authorization', `Bearer ${other.token}`)
      .expect(404);

    // ويبقى عاملاً
    await loginWith(made.body.data.deviceToken).expect(200);
  });

  /** وحسابٌ أُوقف لا يُفتَح برمزٍ قديم */
  it('وحسابٌ مُوقَفٌ لا يُدخَل إليه برمزه', async () => {
    const made = await enroll().expect(201);
    await User.updateOne({ _id: me.user.id }, { $set: { isActive: false } });
    await loginWith(made.body.data.deviceToken).expect(401);
  });

  /** ومن كتب اسماً طويلاً قُصَّ ولم يُردّ طلبُه */
  it('واسمُ الجهاز يُقَصّ على حدّه', async () => {
    await enroll({ name: 'ط'.repeat(200) }).expect(201);
    const doc = await TrustedDevice.findOne({ user: me.user.id }).lean();
    expect(doc.name.length).toBe(60);
  });
});

/**
 * **وكلمةُ سرٍّ جديدةٍ من لوحة المطوِّر لمن نسيها.**
 *
 * فـ`changePassword` يشترط القديمةَ لمن له قديمة — وهو شرطٌ في موضعه
 * (من ترك جهازَه مفتوحاً لحظةً أُخذ حسابُه)، ولكنّه يسدّ البابَ على
 * الناسي. فيُفتَح للمطوِّر وحده.
 */
describe('تعيينُ كلمة سرٍّ من لوحة المطوِّر', () => {
  let dev;
  let victim;
  let savedPhones;

  beforeEach(async () => {
    savedPhones = process.env.PLATFORM_ADMIN_PHONES;
    process.env.PLATFORM_ADMIN_PHONES = '+966500000090';
    dev = await loginUser({
      phoneNumber: '+966500000090', name: 'رأفت بشير أحمد المطوّر'
    });
    victim = await loginUser({
      phoneNumber: '+966500000091', name: 'محمد أديب عثمان الناسي'
    });
  });

  afterEach(() => {
    // ولا يُترَك الضبطُ فيُفسد ما بعده: `process.env` واحدٌ للجَرْية
    if (savedPhones === undefined) delete process.env.PLATFORM_ADMIN_PHONES;
    else process.env.PLATFORM_ADMIN_PHONES = savedPhones;
  });

  const setPassword = (token, newPassword) => request(app)
    .put(`/api/admin/accounts/${victim.user.id}/password`)
    .set('Authorization', `Bearer ${token}`)
    .send({ newPassword });

  const loginAs = (password) => request(app)
    .post('/api/auth/login')
    .send({ phoneNumber: '+966500000091', password });

  it('**يُعيّنها المطوِّرُ بلا القديمة، فيدخل صاحبُها بالجديدة**', async () => {
    await setPassword(dev.token, 'جديدة-١٢٣').expect(200);
    await loginAs('جديدة-١٢٣').expect(200);
    // والقديمةُ لم تعد تُفتَح
    await loginAs(TEST_PASSWORD).expect(401);
  });

  it('**ولا يفعلها غيرُ المطوِّر**', async () => {
    await setPassword(victim.token, 'جديدة-١٢٣').expect(403);
    // وكلمتُه على حالها
    await loginAs(TEST_PASSWORD).expect(200);
  });

  it('وكلمةٌ دون الحدّ تُردّ', async () => {
    await setPassword(dev.token, '١٢٣').expect(400);
  });

  /**
   * **وتُنهى جلساتُه كلُّها** — بخلاف تغييرها من داخل الحساب. فهذا بابُ
   * «فقدتُها»، واحتمالُ أن يكون غيرُ صاحبها قد دخلها قائم.
   */
  it('**وتُبطَل أجهزتُه المأذونة ورموزُ تجديده**', async () => {
    const made = await request(app)
      .post('/api/auth/devices')
      .set('Authorization', `Bearer ${victim.token}`)
      .send({ name: 'هاتفه' })
      .expect(201);

    await setPassword(dev.token, 'جديدة-١٢٣').expect(200);

    await request(app)
      .post('/api/auth/devices/login')
      .send({ deviceToken: made.body.data.deviceToken })
      .expect(401);

    await request(app)
      .post('/api/auth/refresh-token')
      .send({ refreshToken: victim.refreshToken })
      .expect(401);
  });
});
