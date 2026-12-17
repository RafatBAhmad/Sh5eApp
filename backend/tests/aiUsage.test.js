const request = require('supertest');
const app = require('../src/server');
const { loginUser } = require('./helpers');
const AiUsage = require('../src/models/AiUsage');
const PlatformSettings = require('../src/models/PlatformSettings');
const { chargeSeconds } = require('../src/services/aiEntitlement');
const User = require('../src/models/User');

/**
 * سجلُّ ما استُهلك — **لصاحب الفاتورة لا للطالب.**
 *
 * والعدّادُ على `User` تراكميٌّ منذ أوّل يوم: يقول كم استعمل هذا العضو
 * في عمره، ولا يقول كم أنفق صاحبُ التطبيق هذا الشهر. وفاتورةُ جوجل
 * شهرية، فمن أراد أن يعرف ما عليه قبل أن يصله لزمته قسمةٌ بالشهور.
 */
describe('استهلاك شيخي AI', () => {
  let dev;
  let student;

  beforeEach(async () => {
    dev = await loginUser({
      phoneNumber: '+970590000001',
      name: 'مطور تطبيق شيخي الأول'
    });
    student = await loginUser({
      phoneNumber: '+970590000041',
      name: 'طالب بشير أحمد المستهلك'
    });
  });

  const usage = (who) => request(app)
    .get('/api/ai/usage')
    .set('Authorization', `Bearer ${who.token}`);

  const idOf = (who) => who.user._id || who.user.id;

  it('لا يراه إلا مطوّر المنصة — فيه ما أنفقه كلُّ عضوٍ باسمه', async () => {
    const res = await usage(student);
    expect(res.status).toBe(403);
  });

  it('بلا استهلاكٍ تُردّ قائمةٌ فارغةٌ لا خطأ', async () => {
    const res = await usage(dev);
    expect(res.status).toBe(200);
    expect(res.body.data.months).toEqual([]);
    expect(res.body.data.month).toMatch(/^\d{4}-\d{2}$/);
  });

  /**
   * **والأبوابُ تُفصَل لأنّ أسعارها تختلف.** نموذجُ المحادثة أغلى من
   * نموذج التسميع بالضعف تقريباً، فمن جمعهما في عددٍ واحدٍ لم يستطع
   * ترجمتَه إلى مال.
   */
  it('التسميعُ والمحادثةُ يُفصَلان، وكلٌّ يُسعَّر بسعره', async () => {
    await AiUsage.record(idOf(student), 'recite', { seconds: 600 });
    await AiUsage.record(idOf(student), 'talk', { seconds: 600 });

    const res = await usage(dev);
    const month = res.body.data.months[0];
    expect(month.minutes.recite).toBe(10);
    expect(month.minutes.talk).toBe(10);
    // ١٠ دقائقَ تسميعاً بـ٠٫٠٠٦٤ و١٠ محادثةً بـ٠٫٠١٢٢
    expect(month.cost.recite).toBeCloseTo(0.064, 4);
    expect(month.cost.talk).toBeCloseTo(0.122, 4);
    expect(month.cost.total).toBeCloseTo(0.186, 4);
    expect(month.current).toBe(true);
  });

  it('تكلفةُ الدقيقة تُضبَط من الإعدادات فيتغيّر الحساب معها', async () => {
    await AiUsage.record(idOf(student), 'recite', { seconds: 600 });
    const settings = await PlatformSettings.get();
    settings.aiCostPerMinute.recite = 0.02;
    await settings.save();

    const res = await usage(dev);
    expect(res.body.data.months[0].cost.recite).toBeCloseTo(0.2, 4);
    expect(res.body.data.costPerMinute.recite).toBe(0.02);
  });

  it('المرّاتُ تُعَدّ في التحليل — فهو يُنفَق بالضغطة', async () => {
    await AiUsage.record(idOf(student), 'tajweed', { seconds: 30 });
    await AiUsage.record(idOf(student), 'tajweed', { seconds: 30 });

    const res = await usage(dev);
    expect(res.body.data.months[0].tajweedCalls).toBe(2);
    expect(res.body.data.months[0].minutes.tajweed).toBe(1);
  });

  it('صفُّ الشهر واحدٌ لكل عضوٍ يُزاد عليه ولا يتكرّر', async () => {
    await AiUsage.record(idOf(student), 'recite', { seconds: 60 });
    await AiUsage.record(idOf(student), 'recite', { seconds: 60 });
    const rows = await AiUsage.find({ user: idOf(student) });
    expect(rows).toHaveLength(1);
    expect(rows[0].recite.seconds).toBe(120);
  });

  it('أكثرُ الأعضاء استهلاكاً يُعرَضون بأسمائهم', async () => {
    await AiUsage.record(idOf(student), 'recite', { seconds: 300 });
    const res = await usage(dev);
    expect(res.body.data.top).toHaveLength(1);
    expect(res.body.data.top[0].name).toContain('المستهلك');
    expect(res.body.data.top[0].minutes).toBe(5);
  });

  /**
   * **ولا يُحاسَب الخصمُ مرّتين ولا يُكتَب السجلُّ دونه.** الخصمُ
   * والسجلُّ يجريان في موضعٍ واحد، فلا يقع أن يُخصَم من رصيدِ طالبٍ
   * ولا يُسجَّل، ولا أن يُسجَّل ما لم يُخصَم.
   */
  it('الخصمُ يكتب السجلَّ معه', async () => {
    await chargeSeconds(idOf(student), 90, false, 'recite');
    // الكتابةُ لا تُنتظَر في الخصم، فتُمهَل لحظة
    await new Promise((done) => setTimeout(done, 60));
    const row = await AiUsage.findOne({ user: idOf(student) });
    expect(row.recite.seconds).toBe(90);
  });

  it('ولا يُقطَع الطالبُ إن تعذّر حفظُ السجلّ', async () => {
    const fail = jest.spyOn(AiUsage, 'record')
      .mockRejectedValue(new Error('القاعدة ساقطة'));
    const after = await chargeSeconds(idOf(student), 10, false, 'recite');
    expect(after.allowed === true || after.allowed === false).toBe(true);
    const fresh = await User.findById(idOf(student)).select('ai');
    expect(fresh.ai.usedSeconds).toBe(10);
    fail.mockRestore();
  });
});

describe('باقات الدقائق', () => {
  let dev;
  let student;

  beforeEach(async () => {
    dev = await loginUser({
      phoneNumber: '+970590000001',
      name: 'مطور تطبيق شيخي الأول'
    });
    student = await loginUser({
      phoneNumber: '+970590000042',
      name: 'طالب بشير أحمد المشتري'
    });
  });

  const setSettings = (body) => request(app)
    .put('/api/admin/settings')
    .set('Authorization', `Bearer ${dev.token}`)
    .send(body);

  const status = () => request(app)
    .get('/api/ai/status')
    .set('Authorization', `Bearer ${student.token}`);

  it('أربعُ باقاتٍ افتراضيةً، وتصل الطالبَ في حالِ اشتراكه', async () => {
    const res = await status();
    expect(res.status).toBe(200);
    expect(res.body.data.packs).toHaveLength(4);
    expect(res.body.data.packs[0].minutes).toBe(100);
    expect(res.body.data.packs[0].price).toBe(3);
    expect(res.body.data.packs[3].minutes).toBe(1000);
    expect(res.body.data.packs[3].price).toBe(18);
  });

  it('تُعدَّل من اللوحة فيتغيّر ما يراه الطالب', async () => {
    const saved = await setSettings({
      aiPacks: [
        { minutes: 50, price: 2, currency: 'USD', label: 'تجربة' }
      ]
    });
    expect(saved.status).toBe(200);

    const res = await status();
    expect(res.body.data.packs).toHaveLength(1);
    expect(res.body.data.packs[0].label).toBe('تجربة');
  });

  /**
   * **وتُستبدَل كاملةً ولا تُدمَج**: من حذف باقةً من اللوحة أراد حذفها،
   * ولو دُمجت القائمتان لَبقيت تُعرَض أبداً ولا سبيلَ إلى إزالتها.
   */
  it('المحذوفةُ تُحذَف', async () => {
    await setSettings({ aiPacks: [{ minutes: 50, price: 2 }] });
    await setSettings({ aiPacks: [] });
    const res = await status();
    expect(res.body.data.packs).toEqual([]);
  });

  it('المُطفأةُ لا تصل التطبيقَ أصلاً', async () => {
    await setSettings({
      aiPacks: [
        { minutes: 100, price: 3, enabled: true },
        { minutes: 300, price: 7, enabled: false }
      ]
    });
    const res = await status();
    expect(res.body.data.packs).toHaveLength(1);
    expect(res.body.data.packs[0].minutes).toBe(100);
  });

  it('باقةٌ بلا دقائقَ تُردّ ولا تُحفَظ', async () => {
    const res = await setSettings({ aiPacks: [{ minutes: 0, price: 3 }] });
    expect(res.status).toBe(400);
    const after = await status();
    expect(after.body.data.packs).toHaveLength(4);
  });

  it('لا يُعدّلها إلا مطوّر المنصة', async () => {
    const res = await request(app)
      .put('/api/admin/settings')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ aiPacks: [] });
    expect(res.status).toBe(403);
  });
});
