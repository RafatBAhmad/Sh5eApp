/**
 * **خطةُ حلقة الطالب تُقرأ من حلقاته كلِّها — وكانت من واحدة.**
 *
 * `membership.group` هو الحقلُ القديم، يومَ كان العضو في حلقةٍ واحدة.
 * ثمّ صار `groups` — وبقيت قراءةُ «خطة حلقته» في سجلّ الطالب على
 * الأوّل وحده، بينما بقيّةُ المستودع تقرأ الاثنين (`groupIdsFor`).
 *
 * فمن انتُقل إلى حلقةٍ جديدة يُعرَض في سجلّه **خطةُ حلقةٍ ليست حلقتَه**:
 * يقرأ اسماً غيرَ الذي يراه في صفحة الحلقة، فيظنّ خطةً حذفها قد بقيت.
 * ومن هو في حلقتين لا يرى إلّا خطةَ واحدةٍ منهما.
 */

const request = require('supertest');
const { createInstituteFixture, loginUser, app } = require('./helpers');
const User = require('../src/models/User');
const Group = require('../src/models/Group');
const StudyPlan = require('../src/models/StudyPlan');

describe('خطةُ حلقة الطالب في سجلّه', () => {
  let fx;
  let older;
  let current;

  /** حلقةٌ باسمها ولها خطّةٌ فصليّة */
  const groupWithPlan = async (name, planTitle) => {
    const group = await Group.create({
      institute: fx.institute._id || fx.institute.id,
      name,
      teacher: fx.teacher.id
    });
    await StudyPlan.create({
      institute: fx.institute._id || fx.institute.id,
      title: planTitle,
      scope: 'group',
      group: group._id,
      period: 'term',
      isActive: true,
      createdBy: fx.owner.id
    });
    return group;
  };

  const plansOf = async () => {
    const res = await request(app)
      .get(`/api/study-plans/student/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(res.body.success).toBe(true);
    return (res.body.data.groupPlans || []).map((p) => p.title);
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    older = await groupWithPlan('الحلقة القديمة', 'خطة القديمة');
    current = await groupWithPlan('الحلقة الحالية', 'خطة الحلقة');
  });

  /** يُكتب انتسابُ الطالب في عضويّته مباشرةً — الحقلان معاً أو أحدُهما */
  const enroll = async ({ group = null, groups = [] }) => {
    await User.updateOne(
      { _id: fx.student.id, 'memberships.institute': fx.institute._id || fx.institute.id },
      { $set: { 'memberships.$.group': group, 'memberships.$.groups': groups } }
    );
  };

  it('**من انتسب بالحقل الجديد وحده تُقرأ خطتُه** — وكانت تُحجَب', async () => {
    await enroll({ group: null, groups: [current._id] });
    expect(await plansOf()).toEqual(['خطة الحلقة']);
  });

  it('ومن كان في حلقتين رأى خطّتيهما', async () => {
    await enroll({ group: older._id, groups: [current._id] });
    const titles = await plansOf();
    expect(titles).toHaveLength(2);
    expect(titles).toEqual(expect.arrayContaining(['خطة القديمة', 'خطة الحلقة']));
  });

  it('والسجلُّ القديم بالحقل القديم وحده لا يُكسَر', async () => {
    await enroll({ group: older._id, groups: [] });
    expect(await plansOf()).toEqual(['خطة القديمة']);
  });

  it('ومن لا حلقةَ له لا خطةَ حلقة', async () => {
    await enroll({ group: null, groups: [] });
    expect(await plansOf()).toEqual([]);
  });

  it('وتُردّ حلقاتُه بأسمائها — بها يُسأل عن حلقة الفردية', async () => {
    await enroll({ group: older._id, groups: [current._id] });
    const res = await request(app)
      .get(`/api/study-plans/student/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    const names = (res.body.data.groups || []).map((g) => g.name);
    expect(names).toEqual(
      expect.arrayContaining(['الحلقة القديمة', 'الحلقة الحالية'])
    );
  });
});

/**
 * **والفرديةُ خاصّةٌ بحلقةٍ بعينها** — قرارُ الدار.
 *
 * ولا يُسأل عنها إلّا من كان في أكثر من حلقة: صاحبُ الحلقة الواحدة
 * تُؤخَذ حلقتُه بلا سؤال، ومن لا حلقةَ له تبقى خطتُه بلا حلقةٍ فتعمّ —
 * وهما الأكثر، فلا يُثقَل عليهما بسؤالٍ جوابُه معروف.
 */
describe('حلقةُ الخطة الفردية', () => {
  let fx;
  let a;
  let b;

  const makeGroup = async (name) => Group.create({
    institute: fx.institute._id || fx.institute.id,
    name,
    teacher: fx.teacher.id
  });

  const enroll = async (groups) => {
    await User.updateOne(
      {
        _id: fx.student.id,
        'memberships.institute': fx.institute._id || fx.institute.id
      },
      { $set: { 'memberships.$.group': null, 'memberships.$.groups': groups } }
    );
  };

  const create = (body = {}) => request(app)
    .post('/api/study-plans')
    .set('Authorization', `Bearer ${fx.owner.token}`)
    .send({
      title: 'خطة فردية',
      period: 'term',
      scope: 'student',
      student: fx.student.id,
      ...body
    });

  beforeEach(async () => {
    fx = await createInstituteFixture();
    a = await makeGroup('حلقة أ');
    b = await makeGroup('حلقة ب');
  });

  it('**من كان في حلقةٍ واحدةٍ تُؤخَذ حلقتُه بلا سؤال**', async () => {
    await enroll([a._id]);
    const res = await create().expect(201);
    expect(String(res.body.data.group)).toBe(String(a._id));
  });

  it('**ومن كان في أكثر من حلقةٍ يُسأل ولا يُخمَّن له**', async () => {
    await enroll([a._id, b._id]);
    const res = await create().expect(400);
    expect(res.body.message).toContain('حدّد الحلقة');
  });

  it('وإذا حدّدها قُبلت', async () => {
    await enroll([a._id, b._id]);
    const res = await create({ group: String(b._id) }).expect(201);
    expect(String(res.body.data.group)).toBe(String(b._id));
  });

  it('**وحلقةٌ ليست من حلقاته تُردّ**', async () => {
    await enroll([a._id]);
    const res = await create({ group: String(b._id) }).expect(400);
    expect(res.body.message).toContain('ليست من حلقات الطالب');
  });

  it('ومن لا حلقةَ له تبقى خطتُه بلا حلقةٍ فتعمّ', async () => {
    await enroll([]);
    const res = await create().expect(201);
    expect(res.body.data.group).toBeNull();
  });

  /**
   * **وتُبدَّل بعد إنشائها**: خططٌ كُتبت قبل أن تُسأل عن حلقتها تبقى
   * بلا واحدة فتعمّ حلقات صاحبها. ولولا هذا الباب لَما استقامت إلّا
   * بحذفها — وفيها جداولُ طلابٍ تُطفَأ بحذفها.
   */
  it('**وحلقتُها تُبدَّل بعد إنشائها — ولا تُحذف الخطة لأجل ذلك**', async () => {
    await enroll([]);
    const made = await create().expect(201);
    expect(made.body.data.group).toBeNull();

    // ثمّ صار في حلقتين، فتُخصَّص خطتُه بإحداهما
    await enroll([a._id, b._id]);
    const res = await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ group: String(a._id) })
      .expect(200);
    expect(String(res.body.data.group)).toBe(String(a._id));
  });

  it('وحلقةٌ ليست من حلقاته تُردّ في التعديل كذلك', async () => {
    await enroll([a._id]);
    const made = await create().expect(201);
    await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ group: String(b._id) })
      .expect(400);
  });

  /**
   * **ورفعُها بابٌ للخادم لا للتطبيق.**
   *
   * فقرارُ الدار أنّ الفردية خاصّةٌ بحلقة، فلا تُعرَض في التطبيق خيارةُ
   * «تعمّ حلقاته» — وإنّما يحتاجها الخادمُ لمن لا حلقةَ له، ولتصحيحٍ
   * يُجرى من خارج التطبيق. فلا يُفهَم من هذا الاختبار وعدٌ بشاشة.
   */
  it('وتُرفَع من الخادم فتعمّ حلقاته — اختيارٌ صريحٌ لا سهو', async () => {
    await enroll([a._id, b._id]);
    const made = await create({ group: String(a._id) }).expect(201);
    const res = await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ group: null })
      .expect(200);
    expect(res.body.data.group).toBeNull();
  });
});

/**
 * **وشارةُ السجلّ: «يتبع خطة فردية» — عن خطّةٍ لا تعمل في نصف حلقاته.**
 *
 * كانت تُحسَب بالعدّ: «له فرديةٌ فهو يتبعها». وكان صواباً يومَ كانت
 * الفرديةُ تعمّ حلقاته كلَّها — فلمّا صارت خاصّةً بواحدةٍ صار العدُّ
 * كذباً. وهو عينُ العطب الذي قام له هذا العمل، باقياً في شاشةٍ واحدة.
 */
describe('شارةُ «أيَّ خطّةٍ يتبع»', () => {
  let fx;
  let a;
  let b;

  const makeGroup = async (name) => Group.create({
    institute: fx.institute._id || fx.institute.id,
    name,
    teacher: fx.teacher.id
  });

  const makePlan = async (fields) => StudyPlan.create({
    institute: fx.institute._id || fx.institute.id,
    period: 'term',
    isActive: true,
    createdBy: fx.owner.id,
    ...fields
  });

  const enroll = async (groups) => {
    await User.updateOne(
      {
        _id: fx.student.id,
        'memberships.institute': fx.institute._id || fx.institute.id
      },
      { $set: { 'memberships.$.group': null, 'memberships.$.groups': groups } }
    );
  };

  const record = async () => {
    const res = await request(app)
      .get(`/api/study-plans/student/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(res.body.success).toBe(true);
    return res.body.data;
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    a = await makeGroup('حلقة أ');
    b = await makeGroup('حلقة ب');
  });

  it('**في حلقتين وفرديتُه في إحداهما ← يختلف، لا «فردية» قطعاً**', async () => {
    await enroll([a._id, b._id]);
    await makePlan({ title: 'خطة ب', scope: 'group', group: b._id });
    await makePlan({
      title: 'عمّ', scope: 'student', student: fx.student.id, group: a._id
    });
    expect((await record()).effective).toBe('mixed');
  });

  it('وفي حلقةٍ واحدةٍ وفرديتُه فيها ← فردية كما كان', async () => {
    await enroll([a._id]);
    await makePlan({ title: 'خطة أ', scope: 'group', group: a._id });
    await makePlan({
      title: 'عمّ', scope: 'student', student: fx.student.id, group: a._id
    });
    expect((await record()).effective).toBe('individual');
  });

  it('وفرديتُه في حلقةٍ فارقها ← خطةُ الدار هي العاملة', async () => {
    await enroll([a._id]);
    await makePlan({
      title: 'عمّ', scope: 'student', student: fx.student.id, group: b._id
    });
    await makePlan({ title: 'خطة الدار', scope: 'institute' });
    expect((await record()).effective).toBe('general');
  });

  /** واسمُ حلقة الفردية يُقرأ معها — بغيره لا يُعرَف **أين** تنطبق */
  it('وتُردّ الفرديةُ باسم حلقتها', async () => {
    await enroll([a._id, b._id]);
    await makePlan({
      title: 'عمّ', scope: 'student', student: fx.student.id, group: a._id
    });
    const [plan] = (await record()).individualPlans;
    expect(plan.group.name).toBe('حلقة أ');
  });
});

/**
 * **ولا يخصّ الشيخُ إلّا حلقةً يعلّمها.**
 *
 * `canViewStudent` يأذن للشيخ في الطالب إن جمعته به حلقةٌ واحدة، ثمّ لا
 * يُسأل بعدها عن الحلقة التي خصّها. فالطالبُ في حلقتَي شيخين، ويضع
 * أحدُهما فرديةً في حلقة الآخر — **والفرديةُ أَولى من خطة الحلقة**،
 * فتُبدَّل مقرَّراتُ جلسةٍ لا يحضرها واضعُها ولا يعلم بها صاحبُها.
 *
 * وهو حارسٌ قائمٌ في فرع «خطة الحلقة» (`group.teacher`)، سقط من فرع
 * الفردية.
 */
describe('حلقةُ الفردية: لا يخصّ الشيخُ إلّا حلقتَه', () => {
  let fx;
  let other;
  let mine;
  let his;

  beforeEach(async () => {
    fx = await createInstituteFixture();

    // شيخٌ ثانٍ في الدار نفسها، له حلقتُه
    other = await loginUser({
      phoneNumber: '+966500000009', name: 'سعيد بن عليّ الشيخ الثاني'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${other.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
    await request(app)
      .put(`/api/users/${other.user.id}/role`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ role: 'teacher' });

    const institute = fx.institute._id || fx.institute.id;
    mine = await Group.create({
      institute, name: 'حلقة الأوّل', teacher: fx.teacher.id
    });
    his = await Group.create({
      institute, name: 'حلقة الثاني', teacher: other.user.id
    });

    // والطالبُ في الحلقتين معاً — وهي حالُ الدار
    await User.updateOne(
      { _id: fx.student.id, 'memberships.institute': institute },
      { $set: { 'memberships.$.group': null, 'memberships.$.groups': [mine._id, his._id] } }
    );
  });

  const create = (token, body = {}) => request(app)
    .post('/api/study-plans')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: 'خطة فردية',
      period: 'term',
      scope: 'student',
      student: fx.student.id,
      ...body
    });

  it('**ولا يضع الشيخُ فرديةً في حلقة شيخٍ آخر**', async () => {
    const res = await create(fx.teacher.token, { group: String(his._id) })
      .expect(403);
    expect(res.body.message).toContain('تعلّمها أنت');
  });

  it('ويضعها في حلقته هو', async () => {
    const res = await create(fx.teacher.token, { group: String(mine._id) })
      .expect(201);
    expect(String(res.body.data.group)).toBe(String(mine._id));
  });

  /**
   * **ورفعُها أوسعُ من تخصيصها لا أضيق**: الفرديةُ بلا حلقةٍ تعمّ
   * حلقاته كلَّها — فلو مُنع من التخصيص وأُذن له في الرفع لكان المنعُ
   * إذناً بما هو أعظم منه.
   */
  it('**ولا يرفع حلقتَها فتعمّ حلقةَ غيره**', async () => {
    const made = await create(fx.teacher.token, { group: String(mine._id) })
      .expect(201);
    const res = await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ group: null })
      .expect(403);
    expect(res.body.message).toContain('لا تُعمَّم');
  });

  it('ولا يُخمَّن له حلقةُ غيره حين لا يُحدِّد', async () => {
    const res = await create(fx.teacher.token).expect(201);
    // حلقتُه هي الوحيدةُ التي يجوز له أن يخصّ بها، فتُؤخَذ بلا سؤال
    expect(String(res.body.data.group)).toBe(String(mine._id));
  });

  it('وصاحبُ الدار يخصّ بأيّ حلقةٍ للطالب', async () => {
    const res = await create(fx.owner.token, { group: String(his._id) })
      .expect(201);
    expect(String(res.body.data.group)).toBe(String(his._id));
  });

  it('ويرفعها فتعمّ', async () => {
    const made = await create(fx.owner.token, { group: String(his._id) })
      .expect(201);
    const res = await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ group: null })
      .expect(200);
    expect(res.body.data.group).toBeNull();
  });
});
