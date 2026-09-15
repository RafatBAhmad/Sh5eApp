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
const { createInstituteFixture, app } = require('./helpers');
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
});
