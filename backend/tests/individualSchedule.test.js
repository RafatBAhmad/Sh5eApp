/**
 * **الفرديّةُ يُولَّد جدولُها ساعةَ تُحفَظ — وكانت تُكتب بلا جدول.**
 *
 * فالخطةُ ليست هي الجدول: الخطةُ تكتب الأهداف، **والإسنادُ** يُنشئ جدولَ
 * لقاءات الطالب (`PlanProgress`) — وكشفُ الحضور يقرأ الجداول لا الخطط.
 *
 * وزرُّ الإسناد قائمٌ في شاشة الخطط، وشاشةُ الخطط لا تعرض فرديّةَ طالبٍ
 * بعينه، وبطاقتُها في سجلّ الطالب ليس فيها إلّا التعديلُ والحذف. فكانت
 * الفرديّةُ تُكتب ولا سبيلَ في التطبيق كلِّه إلى إسنادها: تُعرَض في
 * السجلّ ويُقال «يتبع خطة فردية» — **ويُملي الكشفُ خطةَ الحلقة** لأنّها
 * وحدها ذاتُ جدول. وهذا ما وقع حرفاً في الدار.
 */

const request = require('supertest');
const { createInstituteFixture, app } = require('./helpers');
const User = require('../src/models/User');
const Group = require('../src/models/Group');
const PlanProgress = require('../src/models/PlanProgress');

describe('جدولُ الخطة الفردية', () => {
  let fx;
  let group;

  const institute = () => fx.institute._id || fx.institute.id;

  /** خطةٌ فرديةٌ بمسار حفظٍ مدَويّ — أبسطُ ما يُولَّد منه جدول */
  const create = (body = {}) => request(app)
    .post('/api/study-plans')
    .set('Authorization', `Bearer ${fx.owner.token}`)
    .send({
      title: 'فردية',
      period: 'term',
      scope: 'student',
      student: fx.student.id,
      tracks: {
        memorize: {
          enabled: true, unit: 'page', from: 1, to: 10, pagesPerMeeting: 1
        },
        review: { enabled: false }
      },
      ...body
    });

  const schedulesOf = () => PlanProgress.find({
    institute: institute(), student: fx.student.id, isActive: true
  }).lean();

  beforeEach(async () => {
    fx = await createInstituteFixture();
    group = await Group.create({
      institute: institute(), name: 'حلقة القرآن', teacher: fx.teacher.id
    });
    await User.updateOne(
      { _id: fx.student.id, 'memberships.institute': institute() },
      { $set: { 'memberships.$.group': null, 'memberships.$.groups': [group._id] } }
    );
  });

  it('**تُحفَظ فيُولَّد جدولُها — وكانت تبقى بلا واحد**', async () => {
    const res = await create().expect(201);

    const docs = await schedulesOf();
    expect(docs).toHaveLength(1);
    expect(String(docs[0].plan)).toBe(String(res.body.data._id));
    expect(docs[0].track).toBe('memorize');
    expect(docs[0].items.length).toBeGreaterThan(0);
    // ويُقال لصاحبها كم وُلِّد
    expect(res.body.scheduled).toBe(1);
  });

  /** وحلقتُها تُكتب في جدولها، فيعرف الكشفُ أين ينطبق */
  it('ويُنسَب الجدولُ إلى حلقتها', async () => {
    await create().expect(201);
    const [doc] = await schedulesOf();
    expect(String(doc.group)).toBe(String(group._id));
  });

  /**
   * **والحفظُ يستدرك خطّةً كُتبت قبل هذا** — فلا يُطلَب من الدار أن
   * تحذف خططها وتعيد كتابتها.
   */
  it('**وتعديلُ خطّةٍ بلا جدولٍ يُولّده**', async () => {
    const made = await create().expect(201);
    await PlanProgress.deleteMany({ student: fx.student.id });
    expect(await schedulesOf()).toHaveLength(0);

    const res = await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ title: 'فردية مُعدَّلة' })
      .expect(200);

    expect(await schedulesOf()).toHaveLength(1);
    expect(res.body.scheduled).toBe(1);
  });

  /** ولا يدهس جدولاً جارياً: فيه ما مضى من تسميعٍ وعلامات */
  it('ولا يُعاد التوليدُ على جدولٍ قائم', async () => {
    const made = await create().expect(201);
    const [before] = await schedulesOf();

    const res = await request(app)
      .put(`/api/study-plans/${made.body.data._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ title: 'عنوانٌ آخر' })
      .expect(200);

    const after = await schedulesOf();
    expect(after).toHaveLength(1);
    expect(String(after[0]._id)).toBe(String(before._id));
    expect(res.body.scheduled).toBe(0);
  });

  /** وخطةُ الحلقة تبقى على بابها: تُسنَد لمن يُختار من طلابها */
  it('وخطةُ الحلقة لا يُولَّد جدولُها بالحفظ', async () => {
    await request(app)
      .post('/api/study-plans')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        title: 'خطة الحلقة',
        period: 'term',
        scope: 'group',
        group: String(group._id),
        tracks: {
          memorize: {
            enabled: true, unit: 'page', from: 1, to: 10, pagesPerMeeting: 1
          },
          review: { enabled: false }
        }
      })
      .expect(201);

    expect(await schedulesOf()).toHaveLength(0);
  });

  /** وخطةٌ مُطفأةٌ لا جدولَ لها */
  it('والمُطفأةُ لا تُولّد جدولاً', async () => {
    await create({ isActive: false }).expect(201);
    expect(await schedulesOf()).toHaveLength(0);
  });
});
