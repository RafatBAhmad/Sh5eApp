/**
 * **تنبيهُ «بدأ من الصفحة ١» — ويُعَدّ بالطالب لا بالمسار.**
 *
 * فمن لا موضعَ مسجَّلاً له لا موضعَ له في الحفظ والمراجعة جميعاً. وكان
 * يُدفَع له سطران، والتطبيقُ يعدّ الأسطرَ بنصّها — فيُقرأ «عشرون» لعشرة
 * طلاب: رقمٌ يُفزع ولا يصدق.
 *
 * ويُساق عبر مسار الإسناد كلِّه لا عبر نسخةٍ من منطقه: اختبارٌ يُعيد
 * كتابة ما يختبره يمرّ وإن انكسر الأصل.
 */

const request = require('supertest');
const { createInstituteFixture, app } = require('./helpers');
const User = require('../src/models/User');
const Group = require('../src/models/Group');
const StudyPlan = require('../src/models/StudyPlan');

describe('تنبيهاتُ الإسناد', () => {
  let fx;
  let group;
  let plan;

  /** مسارٌ كمّيٌّ يبدأ من موضع الطالب */
  const track = () => ({
    enabled: true,
    mode: 'quantity',
    amount: 1,
    amountUnit: 'part',
    startFrom: 'student'
  });

  beforeEach(async () => {
    fx = await createInstituteFixture();
    const institute = fx.institute._id || fx.institute.id;
    group = await Group.create({
      institute, name: 'حلقة الاختبار', teacher: fx.teacher.id
    });
    await User.updateOne(
      { _id: fx.student.id, 'memberships.institute': institute },
      { $set: { 'memberships.$.groups': [group._id] } }
    );
    plan = await StudyPlan.create({
      institute,
      title: 'خطة الحلقة',
      scope: 'group',
      group: group._id,
      period: 'term',
      isActive: true,
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-03-01'),
      term: { totalMeetings: 10 },
      // المساران معاً: وبهما كان التنبيهُ يُدفَع مرّتين للطالب الواحد
      tracks: { memorize: track(), review: { ...track(), cycle: true } },
      createdBy: fx.owner.id
    });
  });

  const assign = () => request(app)
    .post('/api/plan-progress/assign')
    .set('Authorization', `Bearer ${fx.owner.token}`)
    .send({ planId: String(plan._id), groupId: String(group._id) });

  it('**سطرٌ واحدٌ للطالب وإن مسّ التنبيهُ مساريه**', async () => {
    const res = await assign().expect(201);
    const notices = res.body.data.notices || [];

    // جدولان أُسندا — حفظاً ومراجعة
    expect(res.body.data.created).toBeGreaterThan(1);
    // وتنبيهٌ واحدٌ لا تنبيهان
    expect(notices).toHaveLength(1);
    expect(notices[0].reason).toContain('بدأ من الصفحة ١');
    expect(String(notices[0].studentId)).toBe(String(fx.student.id));
  });

  it('ومن له محفوظٌ مسجَّلٌ لا يُنبَّه عنه', async () => {
    const institute = fx.institute._id || fx.institute.id;
    await User.updateOne(
      { _id: fx.student.id, 'memberships.institute': institute },
      { $set: { 'memberships.$.priorMemorization': { parts: [30, 29] } } }
    );

    const res = await assign().expect(201);
    expect(res.body.data.notices || []).toEqual([]);
  });
});
