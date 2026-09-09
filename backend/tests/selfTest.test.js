/**
 * **فحصُ الإشعارات: إشعارٌ إلى نفسك، وجوابٌ يقول ما جرى.**
 *
 * «لا يصلني إشعار» سؤالٌ لم يكن له جواب: الدفعُ يقع في الخلفية بعد
 * الردّ، فما فشل منه لا يبلغ صاحبَه ولا يُسجَّل. فيبقى الشكُّ موزَّعاً
 * بين الإذن ورمز الجهاز ومفتاح APNs واعتماد فايربيس — وكلُّها صامتة.
 *
 * وهذه الاختباراتُ تحرس الجوابَ نفسَه: أن يُسمّي العلّةَ باسمها، وأن
 * يُقلّم ما بان موتُه، وأن يقرأ أجهزةَ **مالك الحساب** لا الملفّ.
 */

// ويُبدَّل `sendPush` وحده: بلا اعتمادِ فايربيس يردّ الأصلُ
// `no-credentials` أبداً، فلا تُبلَغ بقيّةُ الفروع ولا يُختبر منها شيء
jest.mock('../src/utils/push', () => ({ sendPush: jest.fn() }));

const request = require('supertest');
const app = require('../src/server');
const { loginUser } = require('./helpers');
const { sendPush } = require('../src/utils/push');
const User = require('../src/models/User');

describe('فحص الإشعارات', () => {
  let me;

  const selfTest = () =>
    request(app)
      .post('/api/notifications/self-test')
      .set('Authorization', `Bearer ${me.token}`);

  const replies = (result) => {
    sendPush.mockReset();
    sendPush.mockResolvedValue({
      sent: 0,
      invalidTokens: [],
      failures: [],
      ...result
    });
  };

  beforeEach(async () => {
    me = await loginUser({
      phoneNumber: '+966500000090',
      name: 'رأفت بشير أحمد الفاحص'
    });
    replies({});
  });

  it('لا يُفتح لغير مسجّل', async () => {
    const res = await request(app).post('/api/notifications/self-test');
    expect(res.statusCode).toBe(401);
  });

  it('يُفتح لمن لا دارَ له — الإشعاراتُ تخصّه هو', async () => {
    const res = await selfTest();
    expect(res.statusCode).toBe(200);
  });

  it('لا رمزَ فلا إرسال، ويُقال له لِمَ', async () => {
    replies({ failures: ['no-tokens'] });
    const res = await selfTest();
    expect(res.body.data.devices).toBe(0);
    expect(res.body.data.sent).toBe(0);
    expect(res.body.data.hint).toContain('لا رمزَ لهذا الحساب');
  });

  it('يُرسل إلى الرموز المسجَّلة ويعدّها', async () => {
    await User.findByIdAndUpdate(me.user.id, {
      fcmTokens: ['tok-a', 'tok-b']
    });
    replies({ sent: 2 });

    const res = await selfTest();
    expect(res.body.data.devices).toBe(2);
    expect(res.body.data.sent).toBe(2);
    expect(sendPush).toHaveBeenCalledTimes(1);
    expect(sendPush.mock.calls[0][0].tokens).toEqual(['tok-a', 'tok-b']);
  });

  /**
   * وأخطرُ ما كان يُبتلَع: قولُ فايربيس إنّ مفتاح APNs غائبٌ أو منتهٍ.
   * أي أنّ إشعارات الآيفون كلَّها لا تصل، وأندرويد يعمل فيُظنّ الأمرُ
   * بخير. فيُسمَّى هنا باسمه ويُقال أين يُعالَج.
   */
  it('رفضُ آبل يُسمَّى ويُدَلّ على موضعه', async () => {
    await User.findByIdAndUpdate(me.user.id, { fcmTokens: ['tok-a'] });
    replies({ failures: ['messaging/third-party-auth-error'] });

    const res = await selfTest();
    expect(res.body.data.failures)
      .toContain('messaging/third-party-auth-error');
    expect(res.body.data.hint).toContain('يرفض التسليم');
  });

  it('«لا اعتمادَ لفايربيس» يفترق عن «لا جهاز»', async () => {
    replies({ failures: ['no-credentials'] });
    const res = await selfTest();
    expect(res.body.data.hint).toContain('بلا اعتماد');
  });

  // الفحصُ يُصلح ما يكشف: رمزٌ بان موتُه لا يُترك يُرسَل إليه أبداً
  it('يُقلّم الرمزَ الميّت من الحساب', async () => {
    await User.findByIdAndUpdate(me.user.id, {
      fcmTokens: ['tok-dead', 'tok-live']
    });
    replies({ sent: 1, invalidTokens: ['tok-dead'] });

    const res = await selfTest();
    expect(res.body.data.pruned).toBe(1);

    const after = await User.findById(me.user.id).select('fcmTokens').lean();
    expect(after.fcmTokens).toEqual(['tok-live']);
  });

  it('لا رموزَ تُقلَّم إن لم يبِنْ موتُ شيء', async () => {
    await User.findByIdAndUpdate(me.user.id, { fcmTokens: ['tok-a'] });
    replies({ sent: 1 });

    await selfTest();
    const after = await User.findById(me.user.id).select('fcmTokens').lean();
    expect(after.fcmTokens).toEqual(['tok-a']);
  });

  // إشعاراتُ الملفّات الفرعية تصل هاتفَ المالك، فأجهزتُه هي المسؤولة
  it('يقرأ أجهزةَ مالك الحساب لا أجهزةَ الملفّ', async () => {
    await User.create({
      name: 'أنس رأفت بشير أحمد',
      phoneNumber: '+966500000091',
      accountOwner: me.user.id,
      fcmTokens: ['tok-child']
    });
    await User.findByIdAndUpdate(me.user.id, { fcmTokens: ['tok-owner'] });

    // نسأل بهوية المالك: يجب أن تُقرأ رموزُه هو
    replies({ sent: 1 });
    await selfTest();
    expect(sendPush.mock.calls[0][0].tokens).toEqual(['tok-owner']);
  });

  it('تعثُّرُ الدفع لا يُسقط الطلب', async () => {
    sendPush.mockReset();
    sendPush.mockRejectedValue(new Error('boom'));
    const res = await selfTest();
    expect(res.statusCode).toBe(500);
    expect(res.body.success).toBe(false);
  });
});
