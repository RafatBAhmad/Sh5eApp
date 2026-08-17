const request = require('supertest');
const app = require('../src/server');
const User = require('../src/models/User');
const Certificate = require('../src/models/Certificate');
const Recitation = require('../src/models/Recitation');
const { createInstituteFixture, loginUser } = require('./helpers');

/** الانتساب لأكثر من حلقة، وصلاحيات الشيخ داخل حلقته */
describe('Multi-circle membership', () => {
  let fx;
  let mine;   // حلقة الشيخ أحمد
  let other;  // حلقة يشرف عليها مدير الدار

  const addTo = (groupId, ids, token) =>
    request(app)
      .post(`/api/groups/${groupId}/students`)
      .set('Authorization', `Bearer ${token}`)
      .send({ studentIds: ids });

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const a = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الشيخ أحمد', teacherId: fx.teacher.id });
    mine = a.body.data._id || a.body.data.id;

    const b = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة أخرى', teacherId: fx.owner.id });
    other = b.body.data._id || b.body.data.id;
  });

  it('puts one student in two circles at once', async () => {
    expect((await addTo(mine, [fx.student.id], fx.owner.token)).statusCode).toBe(200);
    expect((await addTo(other, [fx.student.id], fx.owner.token)).statusCode).toBe(200);

    const student = await User.findById(fx.student.id);
    expect(student.groupIdsFor(fx.institute._id || fx.institute.id))
      .toEqual(expect.arrayContaining([mine.toString(), other.toString()]));

    // يظهر في قائمة الحلقتين معاً
    for (const g of [mine, other]) {
      const res = await request(app)
        .get(`/api/groups/${g}`)
        .set('Authorization', `Bearer ${fx.owner.token}`);
      expect(res.body.data.students.map((s) => s._id)).toContain(fx.student.id);
    }
  });

  it('enrolls a teacher as a learner in another circle', async () => {
    const res = await addTo(other, [fx.teacher.id], fx.owner.token);
    expect(res.statusCode).toBe(200);

    const view = await request(app)
      .get(`/api/groups/${other}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    const enrolled = view.body.data.students.find((s) => s._id === fx.teacher.id);
    expect(enrolled).toBeDefined();
    expect(enrolled.role).toBe('teacher');
  });

  it('refuses to enroll the circle teacher in their own circle', async () => {
    const res = await addTo(mine, [fx.teacher.id], fx.owner.token);
    expect(res.statusCode).toBe(400);
  });

  it('lets the teacher add and remove members of their own circle', async () => {
    expect((await addTo(mine, [fx.student.id], fx.teacher.token)).statusCode).toBe(200);

    const out = await request(app)
      .delete(`/api/groups/${mine}/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`);
    expect(out.statusCode).toBe(200);

    const student = await User.findById(fx.student.id);
    expect(student.groupIdsFor(fx.institute._id || fx.institute.id)).toEqual([]);
  });

  it('blocks the teacher from touching a circle they do not teach', async () => {
    expect((await addTo(other, [fx.student.id], fx.teacher.token)).statusCode).toBe(403);

    await addTo(other, [fx.student.id], fx.owner.token);
    const out = await request(app)
      .delete(`/api/groups/${other}/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`);
    expect(out.statusCode).toBe(403);
  });

  it('keeps the remaining circle as the primary one after removal', async () => {
    await addTo(mine, [fx.student.id], fx.owner.token);
    await addTo(other, [fx.student.id], fx.owner.token);

    await request(app)
      .delete(`/api/groups/${mine}/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    const student = await User.findById(fx.student.id);
    const instituteId = fx.institute._id || fx.institute.id;
    expect(student.membershipFor(instituteId).group.toString()).toBe(other.toString());
  });

  it('sets every circle at once through the member update endpoint', async () => {
    const res = await request(app)
      .put(`/api/users/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ groupIds: [mine, other] });
    expect(res.statusCode).toBe(200);

    const student = await User.findById(fx.student.id);
    expect(student.groupIdsFor(fx.institute._id || fx.institute.id)).toHaveLength(2);
  });

  it('renames a circle and stores its picture (teacher, own circle)', async () => {
    const res = await request(app)
      .put(`/api/groups/${mine}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ name: 'حلقة النور', image: 'data:image/png;base64,AAAA' });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.name).toBe('حلقة النور');
    expect(res.body.data.image).toBe('data:image/png;base64,AAAA');
  });
});

/** ولاية الأمر ليست حكراً على دور «ولي أمر» */
describe('Guardianship for any role', () => {
  it('links a student to a teacher as their guardian', async () => {
    const fx = await createInstituteFixture();

    const res = await request(app)
      .put(`/api/users/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parentId: fx.teacher.id });
    expect(res.statusCode).toBe(200);

    // الشيخ يرى ابنه في قائمة أبنائه
    const children = await request(app)
      .get(`/api/reports/children/${fx.teacher.id}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`);
    expect(children.body.data.map((c) => c.id)).toContain(fx.student.id);
  });

  it('refuses to make a member their own guardian', async () => {
    const fx = await createInstituteFixture();
    const res = await request(app)
      .put(`/api/users/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parentId: fx.student.id });
    expect(res.statusCode).toBe(400);
  });
});

/** إخفاء المواعيد والشهادات من القوائم دون المساس بالإحصائيات */
describe('Archiving sessions and deleting delivered certificates', () => {
  let fx;
  let recitationId;

  const tomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    const booked = await request(app)
      .post('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        studentId: fx.student.id,
        teacherId: fx.teacher.id,
        parts: [1],
        scheduledDate: tomorrow(),
        scheduledTime: '10:00'
      });
    recitationId = booked.body.data._id;
    await request(app)
      .put(`/api/recitations/${recitationId}/result`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ passed: true, grade: 'excellent' });
  });

  it('hides an archived session from the list but keeps it in the report', async () => {
    const res = await request(app)
      .patch(`/api/recitations/${recitationId}/archive`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ archived: true });
    expect(res.statusCode).toBe(200);

    const list = await request(app)
      .get('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(list.body.data.map((r) => r._id)).not.toContain(recitationId);

    // الأثر باقٍ في الإحصائيات
    const report = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(report.body.data.memorization.partsPassed).toContain(1);
  });

  it('brings an archived session back', async () => {
    await request(app)
      .patch(`/api/recitations/${recitationId}/archive`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ archived: true });
    await request(app)
      .patch(`/api/recitations/${recitationId}/archive`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ archived: false });

    const list = await request(app)
      .get('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(list.body.data.map((r) => r._id)).toContain(recitationId);
  });

  it('archives every session of one status in bulk', async () => {
    const res = await request(app)
      .post('/api/recitations/archive')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ status: 'completed' });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.archived).toBe(1);
    expect(await Recitation.countDocuments({ archived: true })).toBe(1);
  });

  it('refuses bulk archiving of scheduled sessions', async () => {
    const res = await request(app)
      .post('/api/recitations/archive')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ status: 'scheduled' });
    expect(res.statusCode).toBe(400);
  });

  it('deletes a delivered certificate only', async () => {
    const cert = await Certificate.findOne({ recitation: recitationId });

    const early = await request(app)
      .delete(`/api/certificates/${cert._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(early.statusCode).toBe(400);

    await request(app)
      .put(`/api/certificates/${cert._id}/status`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ status: 'delivered' });

    const res = await request(app)
      .delete(`/api/certificates/${cert._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(res.statusCode).toBe(200);
    expect(await Certificate.countDocuments({ recitation: recitationId })).toBe(0);

    // التسميع نفسه باقٍ فالإحصائيات لا تتأثر
    expect(await Recitation.countDocuments({ _id: recitationId })).toBe(1);
  });
});

/** حدود ما عالجه المراجع: نطاق الحذف، عزل الدور، والإخفاء الجماعي للشيخ */
describe('Scoping guards', () => {
  const tomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  };

  it('leaves other institutes untouched when a circle is deleted', async () => {
    const fx = await createInstituteFixture();
    const instituteId = (fx.institute._id || fx.institute.id).toString();

    const a = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة أولى', teacherId: fx.teacher.id });
    const first = a.body.data._id || a.body.data.id;
    const b = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة ثانية', teacherId: fx.teacher.id });
    const second = b.body.data._id || b.body.data.id;

    for (const g of [first, second]) {
      await request(app)
        .post(`/api/groups/${g}/students`)
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ studentIds: [fx.student.id] });
    }

    await request(app)
      .delete(`/api/groups/${first}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    const student = await User.findById(fx.student.id);
    expect(student.groupIdsFor(instituteId)).toEqual([second.toString()]);
    expect(student.membershipFor(instituteId).group.toString())
      .toBe(second.toString());
  });

  it('does not enroll an admin as a circle member', async () => {
    const fx = await createInstituteFixture();
    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة', teacherId: fx.teacher.id });
    const groupId = g.body.data._id || g.body.data.id;

    // مدير الدار ليس ممن ينتسب طالباً — لا يُضاف للحلقة
    const res = await request(app)
      .post(`/api/groups/${groupId}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.owner.id] });
    expect(res.statusCode).toBe(400);

    const view = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(view.body.data.students.map((s) => s._id)).not.toContain(fx.owner.id);
  });

  it('limits the teacher bulk archive to their own sessions', async () => {
    const fx = await createInstituteFixture();

    // موعد للشيخ وآخر لمدير الدار كمُسمِّع
    const forTeacher = await request(app)
      .post('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        studentId: fx.student.id,
        teacherId: fx.teacher.id,
        parts: [1],
        scheduledDate: tomorrow(),
        scheduledTime: '10:00'
      });
    const forOwner = await request(app)
      .post('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        studentId: fx.student.id,
        teacherId: fx.owner.id,
        parts: [2],
        scheduledDate: tomorrow(),
        scheduledTime: '12:00'
      });

    for (const r of [forTeacher, forOwner]) {
      await request(app)
        .put(`/api/recitations/${r.body.data._id}/result`)
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ passed: false, grade: 'fail' });
    }

    const res = await request(app)
      .post('/api/recitations/archive')
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ status: 'failed' });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.archived).toBe(1);
    const ownerSession = await Recitation.findById(forOwner.body.data._id);
    expect(ownerSession.archived).toBe(false);
  });
});

/** تعديل اسم عضو في الدار */
describe('Renaming a member', () => {
  it('lets the owner rename any member', async () => {
    const fx = await createInstituteFixture();

    const res = await request(app)
      .put(`/api/users/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'محمد أديب عثمان' });

    expect(res.statusCode).toBe(200);
    const student = await User.findById(fx.student.id);
    expect(student.name).toBe('محمد أديب عثمان');
  });

  it('rejects a name that is too short', async () => {
    const fx = await createInstituteFixture();

    const res = await request(app)
      .put(`/api/users/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'م' });

    expect(res.statusCode).toBe(400);
  });

  it('keeps the teacher and the student out of renaming', async () => {
    const fx = await createInstituteFixture();

    for (const token of [fx.teacher.token, fx.student.token]) {
      const res = await request(app)
        .put(`/api/users/${fx.student.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'اسم آخر' });
      expect(res.statusCode).toBe(403);
    }
  });

  it('blocks a supervisor from renaming the institute owner', async () => {
    const fx = await createInstituteFixture();

    // ترقية الشيخ إلى مشرف
    await request(app)
      .put(`/api/users/${fx.teacher.id}/role`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ role: 'admin' });
    const admin = await loginUser({ phoneNumber: '+966500000002' });

    const res = await request(app)
      .put(`/api/users/${fx.owner.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'اسم جديد للمدير' });

    expect(res.statusCode).toBe(403);
  });
});
