const request = require('supertest');
const {
  createInstituteFixture, approveInstitute, loginUser, app
} = require('./helpers');
const Group = require('../src/models/Group');

/**
 * كشف اللقاءات بين تاريخين: علامات كل يوم وما طُلب فيه للقاء التالي.
 */

let fx;
let groupId;

const markOn = (date, body) => request(app)
  .post('/api/attendance')
  .set('Authorization', `Bearer ${fx.owner.token}`)
  .send({
    groupId,
    date: date.toISOString(),
    records: [{ studentId: fx.student.id, status: 'present', ...body }]
  });

const iso = (d) => d.toISOString();

beforeEach(async () => {
  fx = await createInstituteFixture();
  const group = await Group.create({
    name: 'حلقة الكشف',
    institute: fx.institute._id || fx.institute.id,
    teacher: fx.teacher.id
  });
  groupId = group._id.toString();
  await request(app)
    .post(`/api/groups/${groupId}/students`)
    .set('Authorization', `Bearer ${fx.owner.token}`)
    .send({ studentIds: [fx.student.id] });
});

describe('كشف الطالب بين تاريخين', () => {
  it('lists each day with its grades and what was set for next time', async () => {
    const day = new Date();
    day.setDate(day.getDate() - 3);

    await markOn(day, {
      memorization: { amount: 'سورة الملك', grade: 90 },
      review: { amount: 'جزء عمّ', grade: 80 },
      nextMemorization: 'ق كاملة',
      nextReview: 'من النبأ إلى التكوير'
    });

    const from = new Date();
    from.setDate(from.getDate() - 10);
    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}/log`)
      .query({ from: iso(from), to: iso(new Date()) })
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
    const data = res.body.data;
    expect(data.days).toHaveLength(1);
    expect(data.days[0].memorization.grade).toBe(90);
    expect(data.days[0].memorization.amount).toBe('سورة الملك');
    expect(data.days[0].nextAssignment.memorization).toBe('ق كاملة');
    expect(data.days[0].nextAssignment.review).toBe('من النبأ إلى التكوير');
    expect(data.summary.sessions).toBe(1);
    expect(data.summary.memorizationAverage).toBe(90);
  });

  it('leaves out days outside the range', async () => {
    const old = new Date();
    old.setDate(old.getDate() - 60);
    await markOn(old, { memorization: { amount: 'قديم', grade: 50 } });

    const from = new Date();
    from.setDate(from.getDate() - 7);
    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}/log`)
      .query({ from: iso(from), to: iso(new Date()) })
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.body.data.days).toHaveLength(0);
    // ولا متوسط لما لا علامة فيه — لا صفراً كاذباً
    expect(res.body.data.summary.memorizationAverage).toBeNull();
  });

  it('is readable by the student himself', async () => {
    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}/log`)
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(200);
  });

  it('is closed to an admin of another institute', async () => {
    // المدير يرى «كل» طلاب داره — والفحص كان يقف عند الدور لا الدار،
    // فيقرأ مديرُ دارٍ كشفَ طالبٍ في دارٍ أخرى
    const stranger = await loginUser({
      phoneNumber: '+966500000099',
      // الاسم الرباعي شرطٌ في التسجيل
      name: 'سعيد خالد سعيد الغريب'
    });
    const created = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ name: 'دار الغرباء', description: 'دار أخرى' });
    await approveInstitute(created.body.data._id || created.body.data.id);
    const other = await loginUser({ phoneNumber: '+966500000099' });

    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}/log`)
      .set('Authorization', `Bearer ${other.token}`);

    expect([403, 404]).toContain(res.statusCode);
    expect(res.body.data).toBeUndefined();
  });

  it('refuses a range that ends before it starts', async () => {
    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}/log`)
      .query({ from: iso(new Date()), to: '2020-01-01' })
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(400);
  });

  it('accepts a grade out of a hundred', async () => {
    // الفحص كان يردّ العلامة فوق العشرة — والعلامة صارت من مئة
    const res = await markOn(new Date(), {
      memorization: { amount: 'ق', grade: 95 },
      review: { amount: 'جزء عمّ', grade: 100 }
    });

    expect(res.statusCode).toBe(200);

    const log = await request(app)
      .get(`/api/reports/students/${fx.student.id}/log`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(log.body.data.days[0].memorization.grade).toBe(95);
    expect(log.body.data.days[0].review.grade).toBe(100);
  });

  it('still refuses a grade above a hundred', async () => {
    const res = await markOn(new Date(), {
      memorization: { amount: 'ق', grade: 120 }
    });
    expect(res.statusCode).toBe(400);
  });

  it('records the counted errors with the grade', async () => {
    const day = new Date();
    day.setDate(day.getDate() - 1);
    await markOn(day, {
      memorization: { amount: 'ق', errors: { open: 2, hesitation: 1, prompt: 1 } }
    });

    const from = new Date();
    from.setDate(from.getDate() - 5);
    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}/log`)
      .query({ from: iso(from), to: iso(new Date()) })
      .set('Authorization', `Bearer ${fx.owner.token}`);

    const day0 = res.body.data.days[0];
    // ٢ فتح + تعتّة + تنبيه = ١٥ خصماً بالأوزان الافتراضية
    expect(day0.memorization.grade).toBe(85);
    expect(day0.memorization.errors.open).toBe(2);
  });
});
