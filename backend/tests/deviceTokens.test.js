/**
 * **رموزُ الأجهزة تُقلَّم بالحدّ — وكانت تتراكم بلا نهاية.**
 *
 * `$addToSet` يضيف ولا يُخرج، ورمزُ الجهاز يتبدّل: يُعاد تثبيتُ التطبيق،
 * أو تُمحى بياناتُه، أو يُبنى بناءٌ جديد. فبلغت في حسابٍ واحدٍ **أربعون**
 * رمزاً، أكثرُها لأجهزةٍ لم تعد بيد صاحبها — فيُرسَل كلُّ إشعارٍ إلى
 * الأربعين، ويمتلئ سجلُّ الأعطال بأخطاءِ رموزٍ ميّتة تُخفي ما يهمّ.
 *
 * والتقليمُ بالموت وحده لا يكفي: رمزٌ فشل لعلّةٍ في الإعداد
 * (`third-party-auth-error`) ليس ميّتاً ولا يجوز حذفُه، فيبقى وإن كان
 * لجهازٍ هُجر.
 *
 * فيُحفَظ آخرُ ما استُعمل، ويسقط أقدمُه. وهذا يمسّ **كلَّ إقلاعٍ لكلّ
 * مستخدم** — فإن عطب لم تصل إشعاراتُ أحد.
 */

const request = require('supertest');
const { loginUser, app } = require('./helpers');
const User = require('../src/models/User');

describe('رموزُ الأجهزة', () => {
  let me;

  const register = (fcmToken) =>
    request(app)
      .post('/api/auth/fcm-token')
      .set('Authorization', `Bearer ${me.token}`)
      .send({ fcmToken });

  const tokensOf = async () =>
    (await User.findById(me.user.id).select('fcmTokens').lean()).fcmTokens;

  beforeEach(async () => {
    me = await loginUser({
      phoneNumber: '+966500000091',
      name: 'رأفت بشير أحمد المُسجِّل'
    });
  });

  it('يُسجَّل الرمزُ ولا يتكرّر مهما أُعيد', async () => {
    await register('tok-a').expect(200);
    await register('tok-a').expect(200);
    await register('tok-b').expect(200);

    expect(await tokensOf()).toEqual(['tok-a', 'tok-b']);
  });

  it('**ولا يتجاوز الحدَّ — ويسقط أقدمُ ما استُعمل**', async () => {
    // خمسةَ عشرَ رمزاً على حدٍّ عشرة
    for (let i = 0; i < 15; i += 1) {
      await register(`tok-${i}`).expect(200);
    }

    const after = await tokensOf();
    expect(after).toHaveLength(10);
    // الخمسةُ الأولى سقطت، والعشرةُ الأخيرة بقيت بترتيبها
    expect(after).toEqual([
      'tok-5', 'tok-6', 'tok-7', 'tok-8', 'tok-9',
      'tok-10', 'tok-11', 'tok-12', 'tok-13', 'tok-14'
    ]);
  });

  /**
   * **والجهازُ الذي يُفتَح يتقدّم**: فمن أعاد فتحَ التطبيق على هاتفه
   * القديم لا يجوز أن يسقط رمزُه لأنّ عشرةً سُجِّلت بعده يومَ سُجِّل.
   */
  it('ومن أُعيد تسجيلُه تقدّم فلم يسقط', async () => {
    for (let i = 0; i < 10; i += 1) {
      await register(`tok-${i}`).expect(200);
    }
    // أقدمُها يُستعمَل من جديد
    await register('tok-0').expect(200);
    // ثمّ يأتي جديد: فيسقط `tok-1` لا `tok-0`
    await register('tok-new').expect(200);

    const after = await tokensOf();
    expect(after).toHaveLength(10);
    expect(after).toContain('tok-0');
    expect(after).not.toContain('tok-1');
    expect(after[after.length - 1]).toBe('tok-new');
  });

  it('ورمزٌ فارغٌ يُردّ ولا يُكتب', async () => {
    await register('tok-a').expect(200);
    await request(app)
      .post('/api/auth/fcm-token')
      .set('Authorization', `Bearer ${me.token}`)
      .send({})
      .expect(400);

    expect(await tokensOf()).toEqual(['tok-a']);
  });

  /**
   * **وما ليس نصّاً يُردّ — والأنبوبُ لا يُقوّم ما يُكتب به.**
   *
   * كان `$addToSet` يمرّ بتقويم Mongoose على شكل الحقل (`[String]`).
   * والأنبوبُ يُكتَب خاماً، فكائنٌ في الجسم يصير كائناً في مصفوفة
   * الرموز — فيفسد الحقلُ ويرمي الإرسالُ بعد حين على مستخدمٍ لا ذنبَ له.
   */
  it('**وما ليس نصّاً يُردّ ولا يفسد به الحقل**', async () => {
    await register('tok-a').expect(200);

    for (const bad of [{ a: 1 }, ['x'], 5, true]) {
      await request(app)
        .post('/api/auth/fcm-token')
        .set('Authorization', `Bearer ${me.token}`)
        .send({ fcmToken: bad })
        .expect(400);
    }

    const after = await tokensOf();
    expect(after).toEqual(['tok-a']);
    expect(after.every((t) => typeof t === 'string')).toBe(true);
  });

  /**
   * **والفراغُ يمرّ من حارس «مطلوب» — فهو نصٌّ غيرُ فارغ.**
   *
   * `' '` صادقٌ عند `!fcmToken`، ونصٌّ عند `typeof` — فيُكتب رمزاً لا
   * يدلّ على جهاز، ويُرسَل إليه كلُّ إشعارٍ بعده فيفشل.
   */
  it('ورمزٌ فراغُه كلُّه يُردّ — ويُشذَّب ما حوله', async () => {
    await request(app)
      .post('/api/auth/fcm-token')
      .set('Authorization', `Bearer ${me.token}`)
      .send({ fcmToken: '   ' })
      .expect(400);

    await register('  tok-padded  ').expect(200);
    // ويُحفَظ مشذَّباً: وإلّا كان الرمزُ الواحدُ رمزين
    expect(await tokensOf()).toEqual(['tok-padded']);

    // وإعادتُه بلا فراغٍ لا تُنشئ ثانياً
    await register('tok-padded').expect(200);
    expect(await tokensOf()).toEqual(['tok-padded']);
  });

  it('ورمزٌ يجاوز الحدَّ طولاً يُردّ', async () => {
    await register('tok-a').expect(200);
    await request(app)
      .post('/api/auth/fcm-token')
      .set('Authorization', `Bearer ${me.token}`)
      .send({ fcmToken: 'x'.repeat(513) })
      .expect(400);

    // والحدُّ نفسُه يمرّ: الردُّ لِما جاوز لا لِما بلغ
    await register('y'.repeat(512)).expect(200);
    expect(await tokensOf()).toEqual(['tok-a', 'y'.repeat(512)]);
  });

  /**
   * **والخروجُ يرفع رمزَ جهازه — ويشذّبه كما شذّبه التسجيل.**
   *
   * فالمحفوظُ مشذَّب، فلو نُزع كما جاء لَما طابق شيئاً: يخرج صاحبُه من
   * التطبيق ويبقى رمزُه على الحساب، فتُلاحقه إشعاراتُ حسابٍ تركه — وقد
   * يكون الجهازُ لغيره. ولا يشتكي أحدٌ من هذا: الخروجُ يُجيب ٢٠٠ على
   * كلّ حال.
   */
  it('**والخروجُ ينزع رمزَه مشذَّباً كما حُفظ**', async () => {
    await register('  tok-out  ').expect(200);
    await register('tok-stay').expect(200);
    expect(await tokensOf()).toEqual(['tok-out', 'tok-stay']);

    await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${me.token}`)
      .send({ refreshToken: me.refreshToken, fcmToken: '  tok-out  ' })
      .expect(200);

    // ويبقى رمزُ الجهاز الآخر: الخروجُ من جهازٍ لا يُصمِت بقيّةَ أجهزته
    expect(await tokensOf()).toEqual(['tok-stay']);
  });
});
