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

  it('awards the month inside the circle only, past the session floor', async () => {
    // حضور كامل للاثنين: ثلاث جلسات لكلٍّ كي يتجاوزا الحدّ الأدنى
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

    const forStudent = await request(app)
      .get('/api/reports/awards')
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(forStudent.statusCode).toBe(200);
    const seen = forStudent.body.data.attendance.map((e) => e.name);
    expect(seen).toContain('محمد أديب عثمان الأحمد');
    expect(seen).not.toContain('سالم طالب حلقة أخرى');
    expect(forStudent.body.data.attendance[0].value).toBe(100);

    // المدير يرى الدار كلها فيظهر الاثنان
    const forOwner = await request(app)
      .get('/api/reports/awards')
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(forOwner.body.data.attendance.map((e) => e.name))
      .toContain('سالم طالب حلقة أخرى');
  });

  it('keeps a student with too few sessions off the attendance award', async () => {
    // جلستان فقط — دون الحدّ الأدنى (ثلاث) كي لا تفوز جلسة عابرة
    for (let i = 0; i < 2; i += 1) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      await request(app)
        .post('/api/attendance')
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({
          groupId: mine,
          date: d.toISOString().slice(0, 10),
          records: [{ studentId: fx.student.id, status: 'present' }]
        });
    }

    const res = await request(app)
      .get('/api/reports/awards')
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.body.data.attendance).toHaveLength(0);
  });

  it('lets a teacher enrolled in another circle be marked and rated there', async () => {
    // الشيخ طالب في حلقة غيره — سلوك مقصود، فالفحص بالعضوية لا بالدور
    await request(app)
      .post(`/api/groups/${other}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.teacher.id] });

    const marked = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        groupId: other,
        date: today(),
        records: [{ studentId: fx.teacher.id, status: 'present', rating: 5 }]
      });

    expect(marked.statusCode).toBe(200);

    const res = await request(app)
      .get(`/api/groups/${other}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    const asStudent = res.body.data.students.find((s) => s._id === fx.teacher.id);
    expect(asStudent.rating).toBe(5);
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

/** كشف الحضور الموسَّع: مقدار الحفظ والمراجعة وعلامتاهما وواجب الحلقة القادمة */
describe('Session work and next assignment', () => {
  let fx;
  let group;

  const dayAgo = (n) => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الفجر', teacherId: fx.teacher.id });
    group = g.body.data._id || g.body.data.id;
    await request(app)
      .post(`/api/groups/${group}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });
  });

  const record = (extra) =>
    request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({
        groupId: group,
        date: extra.date || dayAgo(0),
        records: [
          {
            studentId: fx.student.id,
            status: 'present',
            ...extra.record
          }
        ]
      });

  it('stores what the student memorized and revised with their grades', async () => {
    const res = await record({
      record: {
        rating: 5,
        memorization: { amount: 'صفحة 12', grade: 9.5 },
        review: { amount: 'جزء عمّ', grade: 8 },
        nextMemorization: 'صفحة 13',
        nextReview: 'سورة الملك'
      }
    });
    expect(res.statusCode).toBe(200);

    const sheet = await request(app)
      .get('/api/attendance/sheet')
      .query({ groupId: group, date: dayAgo(0) })
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    const row = sheet.body.data.students[0];
    expect(row.memorization).toEqual({ amount: 'صفحة 12', grade: 9.5 });
    expect(row.review).toEqual({ amount: 'جزء عمّ', grade: 8 });
    expect(row.nextMemorization).toBe('صفحة 13');
    expect(row.nextReview).toBe('سورة الملك');
  });

  it('refuses a grade above ten', async () => {
    const res = await record({
      record: { memorization: { amount: 'صفحة', grade: 12 } }
    });
    expect(res.statusCode).toBe(400);
  });

  it('gives the student their next assignment', async () => {
    await record({
      record: {
        memorization: { amount: 'صفحة 12', grade: 9 },
        nextMemorization: 'صفحة 13 إلى 15',
        nextReview: 'سورة الملك'
      }
    });

    const res = await request(app)
      .get('/api/attendance/my-assignment')
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.memorization).toBe('صفحة 13 إلى 15');
    expect(res.body.data.review).toBe('سورة الملك');
    expect(res.body.data.groupName).toBe('حلقة الفجر');
    expect(res.body.data.lastSession.memorization.grade).toBe(9);
  });

  it('shows the teacher the assignment set in the previous session', async () => {
    await record({
      date: dayAgo(2),
      record: { nextMemorization: 'صفحة 12', nextReview: 'جزء عمّ' }
    });

    const sheet = await request(app)
      .get('/api/attendance/sheet')
      .query({ groupId: group, date: dayAgo(0) })
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    const row = sheet.body.data.students[0];
    expect(row.dueFromLastSession.memorization).toBe('صفحة 12');
    expect(row.dueFromLastSession.review).toBe('جزء عمّ');
  });

  it('shows a review-only assignment from the previous session', async () => {
    // جلسة مراجعة خالصة: الشيخ حدّد المراجعة فقط وترك الحفظ فارغاً
    await record({
      date: dayAgo(2),
      record: { nextReview: 'من البقرة إلى النساء' }
    });

    const sheet = await request(app)
      .get('/api/attendance/sheet')
      .query({ groupId: group, date: dayAgo(0) })
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    const row = sheet.body.data.students[0];
    expect(row.dueFromLastSession).not.toBeNull();
    expect(row.dueFromLastSession.memorization).toBe('');
    expect(row.dueFromLastSession.review).toBe('من البقرة إلى النساء');
  });

  it('drops the assignment once the student leaves the circle', async () => {
    await record({
      record: { nextMemorization: 'صفحة 13', nextReview: 'سورة الملك' }
    });

    const before = await request(app)
      .get('/api/attendance/my-assignment')
      .set('Authorization', `Bearer ${fx.student.token}`);
    expect(before.body.data.memorization).toBe('صفحة 13');

    await request(app)
      .delete(`/api/groups/${group}/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    // واجب شيخ سابق لا يبقى معلّقاً في صفحة الطالب الرئيسية
    const after = await request(app)
      .get('/api/attendance/my-assignment')
      .set('Authorization', `Bearer ${fx.student.token}`);
    expect(after.body.data).toBeNull();
  });

  it('returns nothing when no assignment was set', async () => {
    const res = await request(app)
      .get('/api/attendance/my-assignment')
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data).toBeNull();
  });
});
