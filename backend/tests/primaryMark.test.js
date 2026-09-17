/**
 * **علامةُ «بها يُقاس ترتيبُه» — وضعاً وإذناً.**
 *
 * فمن ضُمّ إلى حلقة مسابقةٍ في الأنعام وهو في الأحقاف، كانت خطةُ
 * المسابقة تحكم ترتيبَه لأنّها آخرُ ما كُتب. فصار الحكمُ لصاحب الدار.
 *
 * ولا يضعها الشيخ: هي حكمٌ على الترتيب كلِّه لا على حلقةٍ بعينها —
 * فشيخُ المسابقة يقيس سنةَ الطالب بسورةٍ عارضة، وشيخُ حلقته الأساسية
 * لا يرى ذلك ولا يملك ردَّه.
 */

const request = require('supertest');
const { createInstituteFixture, app } = require('./helpers');
const User = require('../src/models/User');
const Group = require('../src/models/Group');
const StudyPlan = require('../src/models/StudyPlan');

describe('علامةُ الخطة التي يُقاس بها الترتيب', () => {
  let fx;
  let group;

  const make = (token, body = {}) => request(app)
    .post('/api/study-plans')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: 'خطة',
      period: 'monthly',
      scope: 'student',
      student: fx.student.id,
      ...body
    });

  const markOf = async (id) =>
    (await StudyPlan.findById(id).select('isPrimary').lean()).isPrimary;

  beforeEach(async () => {
    fx = await createInstituteFixture();
    group = await Group.create({
      institute: fx.institute._id || fx.institute.id,
      name: 'حلقة الأحقاف',
      teacher: fx.teacher.id
    });
    await User.updateOne(
      {
        _id: fx.student.id,
        'memberships.institute': fx.institute._id || fx.institute.id
      },
      { $set: { 'memberships.$.group': null, 'memberships.$.groups': [group._id] } }
    );
  });

  it('**صاحبُ الدار يضعها**', async () => {
    const res = await make(fx.owner.token, {
      title: 'الأحقاف', isPrimary: true
    }).expect(201);
    expect(res.body.data.isPrimary).toBe(true);
  });

  it('**والشيخُ لا يضعها ولو ملك الخطة**', async () => {
    const res = await make(fx.teacher.token, {
      title: 'الأنعام', isPrimary: true
    }).expect(403);
    expect(res.body.message).toContain('المدير أو المشرف');
  });

  it('ويضع الشيخُ خطّتَه بلا علامةٍ كما كان', async () => {
    const res = await make(fx.teacher.token, { title: 'الأنعام' }).expect(201);
    expect(res.body.data.isPrimary).toBe(false);
  });

  /** **وواحدةٌ لا اثنتان**: من علّم الثانيةَ رُفعت عن الأولى */
  it('**ووضعُها على خطّةٍ يرفعها عمّا يزاحمها**', async () => {
    const first = await make(fx.owner.token, {
      title: 'الأحقاف', isPrimary: true
    }).expect(201);
    const second = await make(fx.owner.token, {
      title: 'الأنعام', isPrimary: true
    }).expect(201);

    expect(await markOf(first.body.data._id)).toBe(false);
    expect(await markOf(second.body.data._id)).toBe(true);
  });

  it('وتُوضَع بالتعديل كما تُوضَع بالإنشاء', async () => {
    const first = await make(fx.owner.token, {
      title: 'الأحقاف', isPrimary: true
    }).expect(201);
    const second = await make(fx.owner.token, { title: 'الأنعام' }).expect(201);

    await request(app)
      .put(`/api/study-plans/${second.body.data._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ isPrimary: true })
      .expect(200);

    expect(await markOf(first.body.data._id)).toBe(false);
    expect(await markOf(second.body.data._id)).toBe(true);
  });

  it('والشيخُ لا يضعها بالتعديل كذلك', async () => {
    const made = await make(fx.teacher.token, { title: 'الأنعام' }).expect(201);
    await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ isPrimary: true })
      .expect(403);
    expect(await markOf(made.body.data._id)).toBe(false);
  });

  /**
   * **ولا ترفع الشهريةُ علامةَ الفصلية**: لا تتزاحمان على موضعٍ واحدٍ
   * من فهرس الترتيب — فهو لا يقرأ إلّا الشهرية.
   */
  it('ولا تُرفَع علامةُ خطّةٍ مخالفةٍ في دوريّتها', async () => {
    const term = await make(fx.owner.token, {
      title: 'خطة الفصل', period: 'term', isPrimary: true
    }).expect(201);
    await make(fx.owner.token, {
      title: 'خطة الشهر', period: 'monthly', isPrimary: true
    }).expect(201);

    expect(await markOf(term.body.data._id)).toBe(true);
  });

  /** ولا ترفع علامةَ طالبٍ آخر */
  it('ولا تُرفَع علامةُ خطّةِ طالبٍ آخر', async () => {
    const mine = await make(fx.owner.token, {
      title: 'الأحقاف', isPrimary: true
    }).expect(201);

    const other = await StudyPlan.create({
      institute: fx.institute._id || fx.institute.id,
      title: 'خطة غيره',
      period: 'monthly',
      scope: 'student',
      student: fx.teacher.id,
      isPrimary: true,
      isActive: true,
      createdBy: fx.owner.id
    });

    await make(fx.owner.token, { title: 'الأنعام', isPrimary: true }).expect(201);

    expect(await markOf(mine.body.data._id)).toBe(false);
    expect(await markOf(other._id)).toBe(true);
  });
});
