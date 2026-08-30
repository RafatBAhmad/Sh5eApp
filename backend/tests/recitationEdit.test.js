const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const Recitation = require('../src/models/Recitation');

/**
 * تعديل التسميع بدل إلغائه، والشيخ البديل.
 *
 * كان التعديل لا يقبل إلا الموعد والملاحظات، فمن أخطأ في المادّة أو في
 * الشيخ لزمه أن يُلغي الجلسة ويحجز غيرها — يضيع سجلُّها ويصل الطرفين
 * إشعارُ إلغاءٍ ثم إشعارُ حجزٍ عن الجلسة الواحدة.
 */
describe('تعديل التسميع والشيخ البديل', () => {
  let fx;
  let second;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const book = async (extra = {}) => {
    const res = await auth(request(app).post('/api/recitations'), fx.owner).send({
      studentId: fx.student.id,
      teacherId: fx.teacher.id,
      parts: [{ partNumber: 30 }],
      scheduledDate: '2027-01-15',
      scheduledTime: '10:00',
      ...extra
    });
    expect(res.statusCode).toBe(201);
    return res.body.data._id;
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    // شيخٌ ثانٍ ليُنقل إليه التسميع ويكون بديلاً
    const other = await loginUser({
      phoneNumber: '+966500000077',
      name: 'سالم فهد راشد المقرئ'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${other.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
    await auth(request(app).put(`/api/users/${other.user.id}/role`), fx.owner)
      .send({ role: 'teacher' });
    second = { ...other, id: other.user.id };
  });

  describe('تعديل المادّة', () => {
    it('يبدّل الأجزاء بلا إلغاءٍ وإعادة حجز', async () => {
      const id = await book();
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ parts: [{ partNumber: 29 }] });

      expect(res.statusCode).toBe(200);
      const doc = await Recitation.findById(id);
      expect(doc.parts).toHaveLength(1);
      expect(doc.parts[0].partNumber).toBe(29);
      // والجلسة نفسها باقية لا جلسةٌ جديدة
      expect(await Recitation.countDocuments({ student: fx.student.id })).toBe(1);
    });

    it('يبدّل الأجزاء بمقاطع فيُفرغ الأجزاء', async () => {
      const id = await book();
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ passages: [{ surah: 'البقرة', fromAyah: 1, toAyah: 5 }] });

      expect(res.statusCode).toBe(200);
      const doc = await Recitation.findById(id);
      expect(doc.passages).toHaveLength(1);
      expect(doc.parts).toHaveLength(0);
    });

    it('يمنع تفريغ جلسة الحفظ من مادّتها', async () => {
      const id = await book();
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ parts: [] , passages: [] });

      expect(res.statusCode).toBe(400);
      // والمادّة القديمة باقية لم تُمحَ
      const doc = await Recitation.findById(id);
      expect(doc.parts).toHaveLength(1);
    });

    it('يحوّلها إلى سرد بنطاقه، فتُفرَّغ الأجزاء', async () => {
      const id = await book();
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ kind: 'block_review', reviewRange: { from: 1, to: 5 } });

      expect(res.statusCode).toBe(200);
      const doc = await Recitation.findById(id);
      expect(doc.kind).toBe('block_review');
      expect(doc.reviewRange.from).toBe(1);
      expect(doc.reviewRange.to).toBe(5);
      expect(doc.parts).toHaveLength(0);
    });

    it('يردّ نطاق سردٍ مقلوباً', async () => {
      const id = await book();
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ kind: 'block_review', reviewRange: { from: 9, to: 3 } });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('تبديل الشيخ', () => {
    it('ينقل الجلسة إلى شيخٍ آخر', async () => {
      const id = await book();
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ teacherId: second.id });

      expect(res.statusCode).toBe(200);
      const doc = await Recitation.findById(id);
      expect(doc.teacher.toString()).toBe(second.id);
    });

    it('لا يجعل الطالب يُسمّع لنفسه', async () => {
      const id = await book();
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ teacherId: fx.student.id });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('الشيخ البديل', () => {
    it('يُحفظ عند الحجز', async () => {
      const id = await book({ substituteId: second.id });
      const doc = await Recitation.findById(id);
      expect(doc.substitute.toString()).toBe(second.id);
    });

    it('لا يكون البديل هو الأصيل', async () => {
      const res = await auth(request(app).post('/api/recitations'), fx.owner).send({
        studentId: fx.student.id,
        teacherId: fx.teacher.id,
        substituteId: fx.teacher.id,
        parts: [{ partNumber: 30 }],
        scheduledDate: '2027-02-20',
        scheduledTime: '11:00'
      });
      expect(res.statusCode).toBe(400);
    });

    it('يُضاف بالتعديل ويُمحى بقيمةٍ فارغة', async () => {
      const id = await book();
      const add = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ substituteId: second.id });
      expect(add.statusCode).toBe(200);
      expect((await Recitation.findById(id)).substitute.toString()).toBe(second.id);

      const clear = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ substituteId: '' });
      expect(clear.statusCode).toBe(200);
      expect((await Recitation.findById(id)).substitute).toBeNull();
    });

    it('من ليس في الدار لا يكون بديلاً', async () => {
      const id = await book();
      const outsider = await loginUser({
        phoneNumber: '+966500000088',
        name: 'غريب بعيد نائي الدار'
      });
      const res = await auth(request(app).put(`/api/recitations/${id}`), fx.owner)
        .send({ substituteId: outsider.user.id });

      expect(res.statusCode).toBe(404);
    });
  });
});
