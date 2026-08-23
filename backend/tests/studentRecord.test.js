const request = require('supertest');
const app = require('../src/server');
const User = require('../src/models/User');
const Certificate = require('../src/models/Certificate');
const Recitation = require('../src/models/Recitation');
const { createInstituteFixture } = require('./helpers');

/** تصحيح ملف الطالب: التراجع عن نتيجة، وتسجيل المحفوظ السابق */
describe('Correcting a student record', () => {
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
        parts: [5],
        scheduledDate: tomorrow(),
        scheduledTime: '10:00'
      });
    recitationId = booked.body.data._id || booked.body.data.id;

    // سُجّلت نتيجة نجاح بالخطأ
    await request(app)
      .put(`/api/recitations/${recitationId}/result`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ passed: true, grade: 'excellent', score: 95 });
  });

  describe('التراجع عن النتيجة', () => {
    it('clears the result, deletes the certificate and reschedules', async () => {
      expect(await Certificate.countDocuments({ recitation: recitationId })).toBe(1);

      const res = await request(app)
        .delete(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.owner.token}`);

      expect(res.statusCode).toBe(200);
      const r = await Recitation.findById(recitationId);
      expect(r.status).toBe('scheduled');
      expect(r.result.passed).toBeNull();
      expect(r.certificateStatus).toBe('not_requested');
      expect(await Certificate.countDocuments({ recitation: recitationId })).toBe(0);
    });

    it('drops the part from the student progress after undoing', async () => {
      const before = await request(app)
        .get(`/api/reports/students/${fx.student.id}`)
        .set('Authorization', `Bearer ${fx.owner.token}`);
      expect(before.body.data.memorization.partsPassed).toContain(5);

      await request(app)
        .delete(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.owner.token}`);

      const after = await request(app)
        .get(`/api/reports/students/${fx.student.id}`)
        .set('Authorization', `Bearer ${fx.owner.token}`);
      expect(after.body.data.memorization.partsPassed).not.toContain(5);
    });

    it('lets the assigned teacher undo their own entry', async () => {
      const res = await request(app)
        .delete(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.teacher.token}`);

      expect(res.statusCode).toBe(200);
    });

    it('refuses when there is no recorded result', async () => {
      await request(app)
        .delete(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.owner.token}`);

      const again = await request(app)
        .delete(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.owner.token}`);

      expect(again.statusCode).toBe(400);
    });
  });

  describe('تعديل النتيجة', () => {
    it('flips pass to fail and removes the certificate', async () => {
      const res = await request(app)
        .patch(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ passed: false, grade: 'fail', score: 40 });

      expect(res.statusCode).toBe(200);
      const r = await Recitation.findById(recitationId);
      expect(r.status).toBe('failed');
      expect(r.result.passed).toBe(false);
      expect(await Certificate.countDocuments({ recitation: recitationId })).toBe(0);
    });

    it('keeps a single certificate when it stays a pass', async () => {
      await request(app)
        .patch(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ passed: true, grade: 'good', score: 75 });

      const r = await Recitation.findById(recitationId);
      expect(r.result.grade).toBe('good');
      expect(r.result.score).toBe(75);
      expect(await Certificate.countDocuments({ recitation: recitationId })).toBe(1);
    });

    it('blocks a student from amending their own result', async () => {
      const res = await request(app)
        .patch(`/api/recitations/${recitationId}/result`)
        .set('Authorization', `Bearer ${fx.student.token}`)
        .send({ passed: false });

      expect(res.statusCode).toBe(403);
    });
  });
});

/** المحفوظ قبل الانضمام للتطبيق */
describe('Prior memorization', () => {
  let fx;

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  it('counts toward the memorization percentage', async () => {
    const res = await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [30, 29, 28], note: 'حفظ في دار سابقة' });

    expect(res.statusCode).toBe(200);

    const report = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    const m = report.body.data.memorization;
    expect(m.priorParts).toEqual([28, 29, 30]);
    expect(m.priorPartsCount).toBe(3);
    expect(m.partsPassedCount).toBe(0); // لا تسميعات داخل التطبيق
    expect(m.totalMemorized).toBe(3);
    expect(m.progressPercent).toBe(10); // 3 من 30
    expect(m.priorNote).toBe('حفظ في دار سابقة');
  });

  it('never double counts a part memorized both before and in the app', async () => {
    await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [1, 2] });

    const d = new Date();
    d.setDate(d.getDate() + 1);
    const booked = await request(app)
      .post('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        studentId: fx.student.id,
        teacherId: fx.teacher.id,
        parts: [2, 3],
        scheduledDate: d.toISOString().slice(0, 10),
        scheduledTime: '11:00'
      });
    await request(app)
      .put(`/api/recitations/${booked.body.data._id}/result`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ passed: true, grade: 'excellent' });

    const report = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    // 1 سابق + 2 (مشترك) + 3 مسمَّع = ثلاثة أجزاء لا أربعة
    expect(report.body.data.memorization.totalMemorized).toBe(3);
    expect(report.body.data.memorization.partsAll).toEqual([1, 2, 3]);
  });

  it('rejects part numbers outside 1..30', async () => {
    const res = await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [0, 31] });

    expect(res.statusCode).toBe(400);
  });

  it('clears the record with an empty list', async () => {
    await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [5] });

    await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [] });

    const user = await User.findById(fx.student.id);
    const membership = user.membershipFor(fx.institute._id || fx.institute.id);
    expect(membership.priorMemorization.parts).toEqual([]);
  });

  it('accepts a teacher who also memorizes in a circle', async () => {
    // الشيخ عضوٌ في الدار وقد ينتسب لحلقة حافظاً — وكان يُردّ بـ«الطالب
    // غير موجود» لأن المسار كان مقصوراً على دور «طالب»
    const res = await request(app)
      .put(`/api/users/${fx.teacher.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [1, 2, 3] });

    expect(res.statusCode).toBe(200);

    const user = await User.findById(fx.teacher.id);
    const membership = user.membershipFor(fx.institute._id || fx.institute.id);
    expect(membership.priorMemorization.parts).toEqual([1, 2, 3]);
  });

  it('is closed to students', async () => {
    const res = await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({ parts: [1] });

    expect(res.statusCode).toBe(403);
  });

  // ===== السرد قبل الانضمام =====

  it('spares him a block he sarded before the app', async () => {
    const parts = [1, 2, 3, 4, 5];
    const res = await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts, sardParts: parts, sardNote: 'سرد أمام شيخه' });

    expect(res.statusCode).toBe(200);

    const report = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    const m = report.body.data.memorization;
    expect(m.priorSardParts).toEqual(parts);
    expect(m.priorSardCount).toBe(5);
    expect(m.priorSardNote).toBe('سرد أمام شيخه');

    // ولا يُحجب بكتلةٍ سردها من قبل
    const sard = report.body.data.sard;
    expect(sard.isBlocked).toBe(false);
    expect(sard.completedCount).toBe(1);
    expect(sard.nextJuz).toBe(6);
  });

  it('refuses a sard outside what he has memorized', async () => {
    const res = await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [1, 2], sardParts: [1, 2, 3] });

    expect(res.statusCode).toBe(400);
  });

  it('drops from the sard what is no longer memorized', async () => {
    const parts = [1, 2, 3, 4, 5];
    await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts, sardParts: parts });

    // تُرسَل قائمة الحفظ وحدها (بلا sardParts) فيُقلَّم السرد تبعاً لها
    await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [1, 2] });

    const user = await User.findById(fx.student.id);
    const membership = user.membershipFor(fx.institute._id || fx.institute.id);
    expect(membership.priorSard.parts).toEqual([1, 2]);
  });

  it('shows the next juz even while a sard is due', async () => {
    await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [1, 2, 3, 4, 5] });

    const report = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    // المساران مستقلّان: السرد مستحق والحفظ يمضي
    const sard = report.body.data.sard;
    expect(sard.isBlocked).toBe(true);
    expect(sard.nextJuz).toBe(6);
    expect(sard.nextMemorizationAction).toContain('الجزء 6');
    expect(sard.nextSardAction).toContain('1–5');
  });
});

/** تحليل الوتيرة وفترات الفتور */
describe('Pace analysis', () => {
  it('reports pace fields on the student report', async () => {
    const fx = await createInstituteFixture();

    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    const pace = res.body.data.pace;
    expect(pace).toBeDefined();
    expect(pace.months).toHaveLength(12);
    expect(pace.slumpThresholdDays).toBe(30);
    expect(pace.gaps).toEqual([]);
    expect(pace.currentSlumpDays).toBe(0);
  });

  it('reports institute pace and stalled students', async () => {
    const fx = await createInstituteFixture();

    const res = await request(app)
      .get('/api/reports/overview')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.pace.months).toHaveLength(12);
    // الطالب بلا تسميع ناجح → متعثّر
    expect(res.body.data.slump.count).toBe(1);
    expect(res.body.data.slump.totalStudents).toBe(1);
  });
});

/** جلسات السرد: الحجز بالنوع والنطاق، ثم أثرها على مسار السرد */
describe('Sard sessions', () => {
  const tomorrow = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  };

  const book = (fx, body) =>
    request(app)
      .post('/api/recitations')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({
        studentId: fx.student.id,
        teacherId: fx.teacher.id,
        scheduledDate: tomorrow(),
        scheduledTime: '10:00',
        ...body
      });

  const sardOf = async (fx) => {
    const res = await request(app)
      .get(`/api/reports/students/${fx.student.id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    return res.body.data.sard;
  };

  it('books a review session with a range and no parts', async () => {
    const fx = await createInstituteFixture();

    const res = await book(fx, {
      kind: 'block_review',
      reviewRange: { from: 1, to: 5 }
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.data.kind).toBe('block_review');
    expect(res.body.data.reviewRange.from).toBe(1);
    expect(res.body.data.reviewRange.to).toBe(5);
    expect(res.body.data.parts).toHaveLength(0);
  });

  it('rejects a review session without a valid range', async () => {
    const fx = await createInstituteFixture();

    const res = await book(fx, {
      kind: 'block_review',
      reviewRange: { from: 5, to: 1 }
    });

    expect(res.statusCode).toBe(400);
  });

  it('blocks the student at five until the block review passes', async () => {
    const fx = await createInstituteFixture();

    // خمسة أجزاء محفوظة سابقاً → المحطة الأولى مستحقة
    await request(app)
      .put(`/api/users/${fx.student.id}/prior-memorization`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ parts: [1, 2, 3, 4, 5] });

    const blocked = await sardOf(fx);
    expect(blocked.memorizedUpTo).toBe(5);
    expect(blocked.isBlocked).toBe(true);
    expect(blocked.blockedBy.type).toBe('block_review');
    expect(blocked.blockedBy.from).toBe(1);
    expect(blocked.blockedBy.to).toBe(5);

    // سرد الأجزاء الخمسة في جلسة واحدة ونجاحه يفكّ الحجب
    const booked = await book(fx, {
      kind: 'block_review',
      reviewRange: { from: 1, to: 5 }
    });
    await request(app)
      .put(`/api/recitations/${booked.body.data._id}/result`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ passed: true, grade: 'excellent' });

    const after = await sardOf(fx);
    expect(after.isBlocked).toBe(false);
    expect(after.nextJuz).toBe(6);
    expect(after.completedCount).toBe(1);
  });

  it('does not issue a certificate for a review session', async () => {
    const fx = await createInstituteFixture();

    const booked = await book(fx, {
      kind: 'cumulative_review',
      reviewRange: { from: 1, to: 10 }
    });
    const id = booked.body.data._id;

    await request(app)
      .put(`/api/recitations/${id}/result`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ passed: true, grade: 'excellent' });

    expect(await Certificate.countDocuments({ recitation: id })).toBe(0);
    const r = await Recitation.findById(id);
    expect(r.status).toBe('completed');
    expect(r.certificateStatus).toBe('not_requested');
  });
});
