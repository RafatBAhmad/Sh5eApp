const request = require('supertest');
const app = require('../src/server');
const Attendance = require('../src/models/Attendance');
const { createInstituteFixture, loginUser } = require('./helpers');

/** لوحات الترتيب: الطالب يرى حلقته لا كل الدار، وتقييم النجوم */
describe('Circle-scoped statistics and star ratings', () => {
  let fx;
  let mine;    // حلقة الشيخ أحمد (فيها الطالب)
  let other;   // حلقة أخرى فيها طالب غريب
  let outsider;

  const today = () => new Date().toISOString().slice(0, 10);

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const a = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الفجر', teacherId: fx.teacher.id });
    mine = a.body.data._id || a.body.data.id;

    const b = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة العصر', teacherId: fx.owner.id });
    other = b.body.data._id || b.body.data.id;

    // طالب في حلقة أخرى لا يراه طالبنا
    outsider = await loginUser({
      phoneNumber: '+966500000044',
      name: 'سالم طالب حلقة أخرى'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    await request(app)
      .post(`/api/groups/${mine}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });
    await request(app)
      .post(`/api/groups/${other}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [outsider.user.id] });
  });

  it('keeps the student leaderboard inside their own circle', async () => {
    // حضور للاثنين كي يظهرا في لوحة الحضور
    for (const [group, token, studentId] of [
      [mine, fx.teacher.token, fx.student.id],
      [other, fx.owner.token, outsider.user.id]
    ]) {
      for (let i = 0; i < 3; i += 1) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        await request(app)
          .post('/api/attendance')
          .set('Authorization', `Bearer ${token}`)
          .send({
            groupId: group,
            date: d.toISOString().slice(0, 10),
            records: [{ studentId, status: 'present' }]
          });
      }
    }

    const res = await request(app)
      .get('/api/reports/stats')
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(200);
    const names = res.body.data.topAttendance.map((e) => e.name);
    expect(names).toContain('محمد أديب عثمان الأحمد');       // هو نفسه
    expect(names).not.toContain('سالم طالب حلقة أخرى');      // طالب حلقة أخرى
  });

  it('shows the whole institute to the owner', async () => {
    const res = await request(app)
      .get('/api/reports/stats')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.scope).toBe('all');
  });

  it('blocks the student from the institute overview', async () => {
    const res = await request(app)
      .get('/api/reports/overview')
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(403);
  });

  it('stores the session rating and averages it for the circle', async () => {
    const stars = [5, 4, 3];
    for (let i = 0; i < stars.length; i += 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      await request(app)
        .post('/api/attendance')
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({
          groupId: mine,
          date: d.toISOString().slice(0, 10),
          records: [
            { studentId: fx.student.id, status: 'present', rating: stars[i] }
          ]
        });
    }

    expect(await Attendance.countDocuments({ rating: { $ne: null } })).toBe(3);

    // كل أعضاء الحلقة يرون التقييم — والطالب نفسه منهم
    const res = await request(app)
      .get(`/api/groups/${mine}`)
      .set('Authorization', `Bearer ${fx.student.token}`);

    const me = res.body.data.students.find((s) => s._id === fx.student.id);
    expect(me.rating).toBe(4);          // متوسط 5 و4 و3
    expect(me.ratedSessions).toBe(3);
  });

  it('refuses a rating outside one to five', async () => {
    const res = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({
        groupId: mine,
        date: today(),
        records: [{ studentId: fx.student.id, status: 'present', rating: 9 }]
      });

    expect(res.statusCode).toBe(400);
  });
});
