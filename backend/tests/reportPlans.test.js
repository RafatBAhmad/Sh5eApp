/**
 * **قسمُ الخطط في التقرير الشهريّ — ولم يكن للتقرير بالخطط علم.**
 *
 * فهو مبنيٌّ كلُّه على التسميعات: أجزاءٌ محفوظة، ووتيرةٌ شهرية، ومسارُ
 * سرد، ونسبةُ حضور. وذاك يقيس **الطالب**، وهذا يقيس **الخطة** — ومن كان
 * في ثلاث حلقاتٍ لم يعرف من رقمٍ واحدٍ يجمع عملَه فيها جميعاً أيَّ
 * حلقةٍ يُقصّر فيها.
 */

const request = require('supertest');
const { createInstituteFixture, app } = require('./helpers');
const User = require('../src/models/User');
const Group = require('../src/models/Group');
const StudyPlan = require('../src/models/StudyPlan');
const PlanProgress = require('../src/models/PlanProgress');

describe('تقدّمُ الطالب في خططه', () => {
  let fx;
  let quran;
  let tajweed;

  const institute = () => fx.institute._id || fx.institute.id;

  /** حلقةٌ لها خطّةٌ وجدولُ حفظٍ للطالب */
  const circle = async (name, planTitle, { done, total, isPrimary = false }) => {
    const group = await Group.create({
      institute: institute(), name, teacher: fx.teacher.id
    });
    const plan = await StudyPlan.create({
      institute: institute(),
      title: planTitle,
      scope: 'group',
      group: group._id,
      period: 'term',
      isPrimary,
      isActive: true,
      createdBy: fx.owner.id
    });
    await PlanProgress.create({
      institute: institute(),
      plan: plan._id,
      student: fx.student.id,
      track: 'memorize',
      group: group._id,
      config: { pagesPerMeeting: 1 },
      items: Array.from({ length: total }, (_, i) => ({
        index: i + 1,
        type: 'new',
        status: i < done ? 'done' : 'pending',
        fromPage: i + 1,
        toPage: i + 1,
        pages: 1
      })),
      createdBy: fx.owner.id
    });
    return group;
  };

  const report = async (token) => {
    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(res.body.success).toBe(true);
    return res.body.data;
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    quran = await circle('حلقة القرآن', 'خطة القرآن', {
      done: 8, total: 10, isPrimary: true
    });
    tajweed = await circle('حلقة التجويد', 'خطة التجويد', {
      done: 2, total: 10
    });
    await User.updateOne(
      { _id: fx.student.id, 'memberships.institute': institute() },
      {
        $set: {
          'memberships.$.group': null,
          'memberships.$.groups': [quran._id, tajweed._id]
        }
      }
    );
  });

  it('**لكلّ خطّةٍ سطرُها ونسبتُها — وكان رقماً واحداً يجمعهما**', async () => {
    const { plans } = await report(fx.owner.token);
    expect(plans).toHaveLength(2);

    const byTitle = Object.fromEntries(plans.map((p) => [p.planTitle, p]));
    expect(byTitle['خطة القرآن'].percent).toBe(80);
    expect(byTitle['خطة التجويد'].percent).toBe(20);
  });

  it('ومعها اسمُ حلقتها — وبغيره لا يُميَّز عنوانان متشابهان', async () => {
    const { plans } = await report(fx.owner.token);
    const names = plans.map((p) => p.groupName).sort();
    expect(names).toEqual(['حلقة التجويد', 'حلقة القرآن']);
  });

  it('وتُعرَف المُعلَّمةُ التي يُقاس بها ترتيبُه', async () => {
    const { plans } = await report(fx.owner.token);
    const marked = plans.filter((p) => p.isPrimary);
    expect(marked).toHaveLength(1);
    expect(marked[0].planTitle).toBe('خطة القرآن');
  });

  it('واللقاءاتُ تُعَدّ: ما مضى وما بقي', async () => {
    const { plans } = await report(fx.owner.token);
    const q = plans.find((p) => p.planTitle === 'خطة القرآن');
    expect(q.done).toBe(8);
    expect(q.total).toBe(10);
    expect(q.remaining).toBe(2);
    expect(q.track).toBe('memorize');
  });

  /** والطالبُ يقرأ تقريرَ نفسِه، فهو صاحبُه */
  it('ويراها الطالبُ في تقرير نفسِه', async () => {
    const { plans } = await report(fx.student.token);
    expect(plans).toHaveLength(2);
  });

  it('ومن لا خطّةَ له يبقى قسمُه فارغاً لا مكسوراً', async () => {
    await PlanProgress.deleteMany({ student: fx.student.id });
    const { plans } = await report(fx.owner.token);
    expect(plans).toEqual([]);
  });
});
