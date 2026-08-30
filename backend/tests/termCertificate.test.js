const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const User = require('../src/models/User');

/**
 * شهادة آخر الفصل — كشهادة المدرسة.
 *
 * الشهادات كانت على الإنجاز وحده: جزءٌ سُمِّع فشهادة، وخمسةٌ سُردت
 * فدرع. وليس فيها ما يُعطى **كلَّ** طالبٍ آخر الفصل يحمله إلى بيته.
 */
describe('شهادة آخر الفصل', () => {
  let fx;
  let groupId;
  let parent;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const get = (who, studentId, qs = '') =>
    auth(
      request(app).get(`/api/reports/students/${studentId}/term-certificate${qs}`),
      who
    );

  const mark = (date, record) =>
    auth(request(app).post('/api/attendance'), fx.owner).send({
      groupId,
      date,
      records: [{ studentId: fx.student.id, ...record }]
    });

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await auth(request(app).post('/api/groups'), fx.owner).send({
      name: 'حلقة النور',
      teacherId: fx.teacher.id
    });
    groupId = g.body.data._id;
    await auth(request(app).post(`/api/groups/${groupId}/students`), fx.owner)
      .send({ studentIds: [fx.student.id] });

    parent = await loginUser({
      phoneNumber: '+966500000044',
      name: 'والد محمد أديب عثمان'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${parent.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
    await User.findByIdAndUpdate(fx.student.id, { parentId: parent.user.id });

    // فصلٌ بثلاثة لقاءات: حضورٌ بعلامة، وغياب، واعتذار
    await mark('2026-01-05', {
      status: 'present',
      memorization: { amount: 'صفحة', grade: 90 },
      review: { amount: 'جزء', grade: 80 }
    });
    await mark('2026-01-12', { status: 'absent' });
    await mark('2026-01-19', { status: 'excused' });
  });

  it('تجمع اللقاءات والحضور والغياب والمعدّلات', async () => {
    const res = await get(fx.owner, fx.student.id,
      '?from=2026-01-01&to=2026-02-01');
    expect(res.statusCode).toBe(200);

    const d = res.body.data;
    expect(d.student.name).toContain('محمد');
    expect(d.institute.name).toBe('دار الاختبار');
    expect(d.group.name).toBe('حلقة النور');
    expect(d.group.teacherName).toContain('أحمد');

    expect(d.summary.meetings).toBe(3);
    expect(d.summary.attended).toBe(1);
    expect(d.summary.absences).toBe(1);
    expect(d.summary.excused).toBe(1);
    expect(d.summary.memorizationAverage).toBe(90);
    expect(d.summary.reviewAverage).toBe(80);
    expect(d.meetings).toHaveLength(3);
  });

  it('تُعلِم أن الفصل انقضى', async () => {
    const past = await get(fx.owner, fx.student.id,
      '?from=2026-01-01&to=2026-02-01');
    expect(past.body.data.term.ended).toBe(true);

    const open = await get(fx.owner, fx.student.id,
      '?from=2026-01-01&to=2099-01-01');
    expect(open.body.data.term.ended).toBe(false);
  });

  it('يقرؤها الطالب نفسه ووليُّ أمره', async () => {
    expect((await get(fx.student, fx.student.id)).statusCode).toBe(200);
    expect((await get(parent, fx.student.id)).statusCode).toBe(200);
  });

  it('يقرؤها شيخ حلقته', async () => {
    expect((await get(fx.teacher, fx.student.id)).statusCode).toBe(200);
  });

  it('لا يقرؤها زميلٌ في الدار', async () => {
    const mate = await loginUser({
      phoneNumber: '+966500000045',
      name: 'زيد عامر ثابت الطالب'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${mate.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    expect((await get(mate, fx.student.id)).statusCode).toBe(403);
  });

  it('من ليس في الدار لا شهادة له فيها', async () => {
    const outsider = await loginUser({
      phoneNumber: '+966500000046',
      name: 'غريب بعيد نائي الدار'
    });
    expect((await get(fx.owner, outsider.user.id)).statusCode).toBe(404);
  });

  it('مدىً مقلوب مردود', async () => {
    const res = await get(fx.owner, fx.student.id,
      '?from=2026-02-01&to=2026-01-01');
    expect(res.statusCode).toBe(400);
  });

  it('حلقةٌ ليس فيها الطالب مردودة', async () => {
    const other = await auth(request(app).post('/api/groups'), fx.owner).send({
      name: 'حلقة أخرى',
      teacherId: fx.teacher.id
    });
    const res = await get(fx.owner, fx.student.id,
      `?groupId=${other.body.data._id}`);
    expect(res.statusCode).toBe(404);
  });

  it('لقاءات خارج المدى لا تدخل الشهادة', async () => {
    await mark('2026-06-10', {
      status: 'present',
      memorization: { amount: 'صفحة', grade: 50 }
    });
    const res = await get(fx.owner, fx.student.id,
      '?from=2026-01-01&to=2026-02-01');
    expect(res.body.data.summary.meetings).toBe(3);
    expect(res.body.data.summary.memorizationAverage).toBe(90);
  });
});
