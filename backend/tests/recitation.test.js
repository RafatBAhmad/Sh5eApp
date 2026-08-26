const request = require('supertest');
const app = require('../src/server');
const Certificate = require('../src/models/Certificate');
const { loginUser, createInstituteFixture, approveInstitute } = require('./helpers');

const bookRecitation = (fixture, overrides = {}) => {
  return request(app)
    .post('/api/recitations')
    .set('Authorization', `Bearer ${fixture.owner.token}`)
    .send({
      studentId: fixture.student.id,
      teacherId: fixture.teacher.id,
      parts: [{ partNumber: 30 }],
      scheduledDate: '2030-01-15',
      scheduledTime: '10:00',
      ...overrides
    });
};

describe('Recitation API', () => {
  let fixture;

  beforeEach(async () => {
    fixture = await createInstituteFixture();
  });

  // ===== الإشعار للطرفين، وحجز الشيخ بين طالبيه =====
  describe('إشعار الحجز ونطاق الشيخ', () => {
    const Notification = require('../src/models/Notification');
    let circle;   // حلقة الشيخ
    let second;   // طالبٌ ثانٍ فيها

    const notesFor = (userId) =>
      Notification.find({ recipient: userId, type: 'recitation_scheduled' })
        .lean();

    // حلقةٌ يُشرف عليها الشيخ وفيها طالبان — وهي حال الحلقة الحقيقية.
    // ولا تُنسب الحلقة إلى عضوية الشيخ عند إنشائها، فنطاقه يُقرأ من
    // الحلقات نفسها لا من عضويته.
    beforeEach(async () => {
      const g = await request(app)
        .post('/api/groups')
        .set('Authorization', `Bearer ${fixture.owner.token}`)
        .send({ name: 'حلقة سند', teacherId: fixture.teacher.id });
      circle = g.body.data._id || g.body.data.id;

      second = await loginUser({
        phoneNumber: '+966500000055',
        name: 'خالد سعيد خالد الثاني'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${second.token}`)
        .send({ inviteCode: fixture.institute.inviteCode });

      await request(app)
        .post(`/api/groups/${circle}/students`)
        .set('Authorization', `Bearer ${fixture.owner.token}`)
        .send({ studentIds: [fixture.student.id, second.user.id] });
    });

    // كان المستمع لا يُخبَر: يحجز المشرف فيعلم الطالب ولا يعلم الشيخ
    it('notifies both parties when a supervisor books', async () => {
      const res = await bookRecitation(fixture);
      expect(res.statusCode).toBe(201);

      expect(await notesFor(fixture.student.id)).toHaveLength(1);
      expect(await notesFor(fixture.teacher.id)).toHaveLength(1);
    });

    it('does not notify the one who booked it', async () => {
      // الشيخ يحجز لنفسه مع طالب حلقته — فلا يُشعَر هو
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({
          studentId: fixture.student.id,
          teacherId: fixture.teacher.id,
          parts: [{ partNumber: 29 }],
          scheduledDate: '2030-02-10',
          scheduledTime: '09:00'
        });

      expect(res.statusCode).toBe(201);
      expect(await notesFor(fixture.teacher.id)).toHaveLength(0);
      expect(await notesFor(fixture.student.id)).toHaveLength(1);
    });

    // نطاق الشيخ يشمل حلقاته التي يُشرف عليها، لا ما انتسب إليه طالباً
    it('shows a teacher their own circle students as partners', async () => {
      const res = await request(app)
        .get('/api/recitations/partners')
        .set('Authorization', `Bearer ${fixture.teacher.token}`);

      const ids = res.body.data.map((m) => m._id.toString());
      expect(ids).toContain(fixture.student.id.toString());
    });

    it('lets a teacher book one of their students to recite to another', async () => {
      // الشيخ ليس طرفاً — طالبٌ يُسمِّع لزميله، وهو ما تصنعه الحلقة
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({
          studentId: fixture.student.id,
          teacherId: second.user.id,
          parts: [{ partNumber: 28 }],
          scheduledDate: '2030-03-11',
          scheduledTime: '11:00'
        });

      expect(res.statusCode).toBe(201);
      // ويُخبَر الاثنان لأن الحاجز ليس واحداً منهما
      expect(await notesFor(fixture.student.id)).toHaveLength(1);
      expect(await notesFor(second.user.id)).toHaveLength(1);
    });

    it('refuses a teacher pairing two members outside their circles', async () => {
      const a = await loginUser({
        phoneNumber: '+966500000066', name: 'عمر غريب عمر الأول'
      });
      const b = await loginUser({
        phoneNumber: '+966500000077', name: 'زيد غريب زيد الثاني'
      });
      for (const u of [a, b]) {
        await request(app)
          .post('/api/institutes/join')
          .set('Authorization', `Bearer ${u.token}`)
          .send({ inviteCode: fixture.institute.inviteCode });
      }

      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({
          studentId: a.user.id,
          teacherId: b.user.id,
          parts: [{ partNumber: 27 }],
          scheduledDate: '2030-04-12',
          scheduledTime: '12:00'
        });

      expect(res.statusCode).toBe(403);
    });

    it('still refuses a student pairing two others', async () => {
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.student.token}`)
        .send({
          studentId: fixture.teacher.id,
          teacherId: fixture.owner.id,
          parts: [{ partNumber: 26 }],
          scheduledDate: '2030-05-13',
          scheduledTime: '13:00'
        });

      expect(res.statusCode).toBe(403);
    });
  });

  describe('POST /api/recitations', () => {
    it('creates a booking with parts as objects and auto-fills part names', async () => {
      const res = await bookRecitation(fixture);

      expect(res.statusCode).toBe(201);
      expect(res.body.data.parts[0].partNumber).toBe(30);
      expect(res.body.data.parts[0].partName).toBe('جزء عم');
      expect(res.body.data.status).toBe('scheduled');
    });

    it('super_admin is allowed to create bookings (B7 fix)', async () => {
      const res = await bookRecitation(fixture);
      expect(res.statusCode).toBe(201);
    });

    it('rejects invalid part numbers', async () => {
      const res = await bookRecitation(fixture, { parts: [{ partNumber: 31 }] });
      expect(res.statusCode).toBe(400);
    });

    it('rejects double-booking the same teacher slot (conflict)', async () => {
      await bookRecitation(fixture);

      // Another student, same teacher, same slot
      const student2 = await loginUser({ phoneNumber: '+966500000030', name: 'جمال عناد عبادي الثاني' });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${student2.token}`)
        .send({ inviteCode: fixture.institute.inviteCode });

      const res = await bookRecitation(fixture, { studentId: student2.user.id });
      expect(res.statusCode).toBe(409);
    });

    it('teacher can only book for himself', async () => {
      // Create a second teacher
      const teacher2 = await loginUser({ phoneNumber: '+966500000031', name: 'مهند محمد خليل الثاني' });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${teacher2.token}`)
        .send({ inviteCode: fixture.institute.inviteCode });
      await request(app)
        .put(`/api/users/${teacher2.user.id}/role`)
        .set('Authorization', `Bearer ${fixture.owner.token}`)
        .send({ role: 'teacher' });

      // teacher2 tries to book a session for teacher1
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${teacher2.token}`)
        .send({
          studentId: fixture.student.id,
          teacherId: fixture.teacher.id,
          parts: [{ partNumber: 1 }],
          scheduledDate: '2030-01-16',
          scheduledTime: '11:00'
        });

      expect(res.statusCode).toBe(403);
    });

    // التسميع صار بين أي عضوين: الطالب يسمّع لشيخه أو لزميله، والشيخ
    // يسمّع لشيخ. الشرط أن يكون الحاجز أحد الطرفين (أو من إدارة الدار).
    it('a student may book a session where they recite to a teacher', async () => {
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.student.token}`)
        .send({
          studentId: fixture.student.id,
          teacherId: fixture.teacher.id,
          parts: [{ partNumber: 1 }],
          scheduledDate: '2030-01-16',
          scheduledTime: '11:00'
        });

      expect(res.statusCode).toBe(201);
    });

    it('a teacher may recite to another teacher', async () => {
      const teacher2 = await loginUser({
        phoneNumber: '+966500000033',
        name: 'سليم فؤاد ناصر الثالث'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${teacher2.token}`)
        .send({ inviteCode: fixture.institute.inviteCode });
      await request(app)
        .put(`/api/users/${teacher2.user.id}/role`)
        .set('Authorization', `Bearer ${fixture.owner.token}`)
        .send({ role: 'teacher' });

      const refreshed = await loginUser({ phoneNumber: '+966500000033' });
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${refreshed.token}`)
        .send({
          studentId: refreshed.user.id, // الشيخ هنا هو من يُسمِّع
          teacherId: fixture.teacher.id,
          parts: [{ partNumber: 1 }],
          scheduledDate: '2030-01-17',
          scheduledTime: '11:00'
        });

      expect(res.statusCode).toBe(201);
    });

    it('the student-listener can open and grade the session', async () => {
      // الطالب مستمعاً لشيخه: يفتح الجلسة ويسجّل نتيجتها — كان الفتح
      // يُردّ بـ403 والتسجيل مقصوراً على دور «شيخ»
      const booked = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.student.token}`)
        .send({
          studentId: fixture.teacher.id, // الشيخ يُسمِّع
          teacherId: fixture.student.id, // والطالب يستمع
          parts: [{ partNumber: 2 }],
          scheduledDate: '2030-03-01',
          scheduledTime: '09:00'
        });
      expect(booked.statusCode).toBe(201);
      const id = booked.body.data._id || booked.body.data.id;

      const opened = await request(app)
        .get(`/api/recitations/${id}`)
        .set('Authorization', `Bearer ${fixture.student.token}`);
      expect(opened.statusCode).toBe(200);

      const graded = await request(app)
        .put(`/api/recitations/${id}/result`)
        .set('Authorization', `Bearer ${fixture.student.token}`)
        .send({ passed: true, grade: 'excellent', score: 95 });
      expect(graded.statusCode).toBe(200);
    });

    it('a member who is not a party may not open the session', async () => {
      const booked = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`)
        .send({
          studentId: fixture.student.id,
          teacherId: fixture.teacher.id,
          parts: [{ partNumber: 3 }],
          scheduledDate: '2030-03-02',
          scheduledTime: '09:00'
        });
      const id = booked.body.data._id || booked.body.data.id;

      const outsider = await loginUser({
        phoneNumber: '+966500000034',
        name: 'راشد عماد فوزي الرابع'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${outsider.token}`)
        .send({ inviteCode: fixture.institute.inviteCode });
      const refreshed = await loginUser({ phoneNumber: '+966500000034' });

      const res = await request(app)
        .get(`/api/recitations/${id}`)
        .set('Authorization', `Bearer ${refreshed.token}`);
      expect(res.statusCode).toBe(403);
    });

    it('a member may not book a session between two other members', async () => {
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.student.token}`)
        .send({
          studentId: fixture.teacher.id,
          teacherId: fixture.owner.id,
          parts: [{ partNumber: 1 }],
          scheduledDate: '2030-01-18',
          scheduledTime: '11:00'
        });

      expect(res.statusCode).toBe(403);
    });

    it('nobody recites to themselves', async () => {
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${fixture.student.token}`)
        .send({
          studentId: fixture.student.id,
          teacherId: fixture.student.id,
          parts: [{ partNumber: 1 }],
          scheduledDate: '2030-01-19',
          scheduledTime: '11:00'
        });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /api/recitations (role scoping)', () => {
    it('student sees only their own recitations', async () => {
      await bookRecitation(fixture);

      const res = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.student.token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.count).toBe(1);
      expect(res.body.data[0].student._id).toBe(fixture.student.id);
    });

    it('recitations are invisible across institutes (IDOR guard)', async () => {
      const booking = await bookRecitation(fixture);

      // Second institute owner
      const ownerB = await loginUser({ phoneNumber: '+966500000032', name: 'باسم ثاني مدير الدار' });
      const instBRes = await request(app)
        .post('/api/institutes')
        .set('Authorization', `Bearer ${ownerB.token}`)
        .send({ name: 'دار ب' });
      await approveInstitute(instBRes.body.data._id);
      const ownerBRefreshed = await loginUser({ phoneNumber: '+966500000032' });

      const res = await request(app)
        .get(`/api/recitations/${booking.body.data._id}`)
        .set('Authorization', `Bearer ${ownerBRefreshed.token}`);

      expect(res.statusCode).toBe(404);
    });
  });

  describe('PUT /api/recitations/:id/result', () => {
    it('assigned teacher records a passing result; certificate is created', async () => {
      const booking = await bookRecitation(fixture);
      const id = booking.body.data._id;

      const res = await request(app)
        .put(`/api/recitations/${id}/result`)
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({
          passed: true,
          grade: 'excellent',
          score: 95,
          notes: 'أداء ممتاز'
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.status).toBe('completed');
      expect(res.body.data.certificateStatus).toBe('requested');

      const certificate = await Certificate.findOne({ recitation: id });
      expect(certificate).toBeTruthy();
      expect(certificate.status).toBe('requested');
      expect(certificate.partsCompleted[0].partNumber).toBe(30);
    });

    it('accepts English grade enum (B4 fix)', async () => {
      const booking = await bookRecitation(fixture);

      const res = await request(app)
        .put(`/api/recitations/${booking.body.data._id}/result`)
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({ passed: false, grade: 'fail', score: 40 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.status).toBe('failed');
    });

    it('another teacher cannot record the result', async () => {
      const booking = await bookRecitation(fixture);

      const teacher2 = await loginUser({ phoneNumber: '+966500000033', name: 'يوسف كامل عمر بولاد' });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${teacher2.token}`)
        .send({ inviteCode: fixture.institute.inviteCode });
      await request(app)
        .put(`/api/users/${teacher2.user.id}/role`)
        .set('Authorization', `Bearer ${fixture.owner.token}`)
        .send({ role: 'teacher' });

      const res = await request(app)
        .put(`/api/recitations/${booking.body.data._id}/result`)
        .set('Authorization', `Bearer ${teacher2.token}`)
        .send({ passed: true, grade: 'good', score: 80 });

      expect(res.statusCode).toBe(403);
    });

    it('result cannot be recorded twice', async () => {
      const booking = await bookRecitation(fixture);
      const id = booking.body.data._id;

      await request(app)
        .put(`/api/recitations/${id}/result`)
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({ passed: true, grade: 'good', score: 85 });

      const res = await request(app)
        .put(`/api/recitations/${id}/result`)
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({ passed: false, grade: 'fail', score: 10 });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('Certificates workflow', () => {
    it('admin moves certificate through the print pipeline', async () => {
      const booking = await bookRecitation(fixture);
      await request(app)
        .put(`/api/recitations/${booking.body.data._id}/result`)
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({ passed: true, grade: 'excellent', score: 98 });

      const list = await request(app)
        .get('/api/certificates?status=requested')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(list.body.count).toBe(1);

      const certId = list.body.data[0]._id;

      const printed = await request(app)
        .put(`/api/certificates/${certId}/status`)
        .set('Authorization', `Bearer ${fixture.owner.token}`)
        .send({ status: 'printed' });

      expect(printed.statusCode).toBe(200);
      expect(printed.body.data.status).toBe('printed');
      expect(printed.body.data.printedBy).toBeTruthy();
    });

    it('student sees only own certificates and cannot update status', async () => {
      const booking = await bookRecitation(fixture);
      await request(app)
        .put(`/api/recitations/${booking.body.data._id}/result`)
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({ passed: true, grade: 'excellent', score: 98 });

      const list = await request(app)
        .get('/api/certificates')
        .set('Authorization', `Bearer ${fixture.student.token}`);
      expect(list.body.count).toBe(1);

      const denied = await request(app)
        .put(`/api/certificates/${list.body.data[0]._id}/status`)
        .set('Authorization', `Bearer ${fixture.student.token}`)
        .send({ status: 'printed' });
      expect(denied.statusCode).toBe(403);
    });
  });

  describe('Reports', () => {
    it('student progress report reflects passed parts', async () => {
      const booking = await bookRecitation(fixture, {
        parts: [{ partNumber: 29 }, { partNumber: 30 }]
      });
      await request(app)
        .put(`/api/recitations/${booking.body.data._id}/result`)
        .set('Authorization', `Bearer ${fixture.teacher.token}`)
        .send({ passed: true, grade: 'excellent', score: 95 });

      const res = await request(app)
        .get(`/api/reports/students/${fixture.student.id}`)
        .set('Authorization', `Bearer ${fixture.owner.token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.memorization.partsPassedCount).toBe(2);
      expect(res.body.data.memorization.partsPassed).toEqual([29, 30]);
      expect(res.body.data.recitations.passed).toBe(1);
    });
  });

  describe('Notifications', () => {
    it('student receives a notification when a recitation is booked', async () => {
      await bookRecitation(fixture);

      const res = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${fixture.student.token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.unreadCount).toBeGreaterThanOrEqual(1);
      expect(res.body.data[0].type).toBe('recitation_scheduled');
    });

    it('mark-all-read clears the unread count', async () => {
      await bookRecitation(fixture);

      await request(app)
        .put('/api/notifications/read-all')
        .set('Authorization', `Bearer ${fixture.student.token}`);

      const res = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${fixture.student.token}`);

      expect(res.body.data.unreadCount).toBe(0);
    });
  });
});

describe('Groups & Attendance API', () => {
  let fixture;

  beforeEach(async () => {
    fixture = await createInstituteFixture();
  });

  it('admin creates a group, assigns students, teacher marks attendance', async () => {
    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fixture.owner.token}`)
      .send({ name: 'حلقة الفجر', teacherId: fixture.teacher.id });

    expect(groupRes.statusCode).toBe(201);
    const groupId = groupRes.body.data._id;

    const assign = await request(app)
      .post(`/api/groups/${groupId}/students`)
      .set('Authorization', `Bearer ${fixture.owner.token}`)
      .send({ studentIds: [fixture.student.id] });
    expect(assign.body.data.assigned).toBe(1);

    const attendance = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${fixture.teacher.token}`)
      .send({
        groupId,
        date: '2030-01-15',
        records: [{ studentId: fixture.student.id, status: 'present' }]
      });
    expect(attendance.statusCode).toBe(200);

    const sheet = await request(app)
      .get(`/api/attendance/sheet?groupId=${groupId}&date=2030-01-15`)
      .set('Authorization', `Bearer ${fixture.teacher.token}`);
    expect(sheet.body.data.students[0].status).toBe('present');
  });

  it('teacher cannot mark attendance for another teacher\'s group', async () => {
    // Second teacher
    const teacher2 = await loginUser({ phoneNumber: '+966500000040', name: 'مهند محمد خليل الثاني' });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${teacher2.token}`)
      .send({ inviteCode: fixture.institute.inviteCode });
    await request(app)
      .put(`/api/users/${teacher2.user.id}/role`)
      .set('Authorization', `Bearer ${fixture.owner.token}`)
      .send({ role: 'teacher' });

    const groupRes = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fixture.owner.token}`)
      .send({ name: 'حلقة العصر', teacherId: fixture.teacher.id });

    const res = await request(app)
      .post('/api/attendance')
      .set('Authorization', `Bearer ${teacher2.token}`)
      .send({
        groupId: groupRes.body.data._id,
        date: '2030-01-15',
        records: [{ studentId: fixture.student.id, status: 'present' }]
      });

    expect(res.statusCode).toBe(403);
  });
});
