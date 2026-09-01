const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const Certificate = require('../src/models/Certificate');
const Group = require('../src/models/Group');
const Institute = require('../src/models/Institute');
const PrintOrder = require('../src/models/PrintOrder');
const Press = require('../src/models/Press');
const Recitation = require('../src/models/Recitation');
const User = require('../src/models/User');

const ADMIN_PHONE = '+970590000001';

/**
 * الحذف حين يلزم الآن: شهادةٌ صدرت خطأً، ودارٌ لا معنى لبقائها شهراً.
 */
describe('الحذف الفوريّ', () => {
  let fx;

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  describe('حذف شهادة أو درع', () => {
    const instituteId = () => fx.institute._id || fx.institute.id;

    /** درعٌ «بانتظار الطباعة» مع طلب طباعةٍ قائم لدى مطبعة */
    const shieldWithOrder = async () => {
      const recitation = await Recitation.create({
        student: fx.student.id,
        teacher: fx.teacher.id,
        supervisor: fx.teacher.id,
        institute: instituteId(),
        kind: 'block_review',
        reviewRange: { from: 6, to: 10 },
        scheduledDate: new Date(),
        scheduledTime: '10:00',
        status: 'completed',
        certificateStatus: 'requested',
        certificateRequested: true,
        result: { passed: true, grade: 'excellent', score: 95 }
      });
      const certificate = await Certificate.create({
        student: fx.student.id,
        institute: instituteId(),
        recitation: recitation._id,
        certificateNumber: `SHIELD-6-10-${Date.now()}`,
        kind: 'shield',
        awardParts: 5,
        awardRange: { from: 6, to: 10 },
        status: 'requested'
      });
      const press = await Press.create({
        name: 'مطبعة النور',
        owner: fx.owner.id,
        linkCode: `LINK${Date.now()}`
      });
      const order = await PrintOrder.create({
        press: press._id,
        institute: instituteId(),
        certificate: certificate._id,
        requestedBy: fx.owner.id,
        status: 'pending'
      });
      return { recitation, certificate, order };
    };

    const del = (id, who) =>
      request(app)
        .delete(`/api/certificates/${id}`)
        .set('Authorization', `Bearer ${who.token}`);

    // كانت لا تُحذف إلا بعد التسليم — والحاجة إليها قبله أشدّ
    it('تُحذف وهي «بانتظار الطباعة»', async () => {
      const { certificate } = await shieldWithOrder();
      const res = await del(certificate._id, fx.owner);

      expect(res.statusCode).toBe(200);
      expect(await Certificate.findById(certificate._id)).toBeNull();
    });

    it('ويُلغى طلب طباعتها في المطبعة', async () => {
      const { certificate, order } = await shieldWithOrder();
      const res = await del(certificate._id, fx.owner);

      expect(res.body.message).toContain('أُلغي طلب طباعتها');
      const after = await PrintOrder.findById(order._id).lean();
      // لا يُحذف الطلب: المطبعة ترى أنه أُلغي ولا يختفي من دفترها
      expect(after.status).toBe('cancelled');
      expect(after.notes).toContain('حُذفت');
    });

    it('وتعود جلستها «لم تُطلب» فتُطلب شهادتها من جديد', async () => {
      const { certificate, recitation } = await shieldWithOrder();
      await del(certificate._id, fx.owner);

      const after = await Recitation.findById(recitation._id).lean();
      expect(after.certificateStatus).toBe('not_requested');
      expect(after.certificateRequested).toBe(false);
    });

    it('والمسلَّمة تبقى مسلَّمةً في سجلّ جلستها', async () => {
      const { certificate, recitation } = await shieldWithOrder();
      await Certificate.updateOne({ _id: certificate._id }, { status: 'delivered' });
      await del(certificate._id, fx.owner);

      const after = await Recitation.findById(recitation._id).lean();
      expect(after.certificateStatus).toBe('delivered');
    });

    it('ولا يحذفها شيخٌ ولا طالب', async () => {
      const { certificate } = await shieldWithOrder();
      expect((await del(certificate._id, fx.teacher)).statusCode).toBe(403);
      expect((await del(certificate._id, fx.student)).statusCode).toBe(403);
      expect(await Certificate.findById(certificate._id)).not.toBeNull();
    });
  });

  describe('حذف دار نهائياً بلا مهلة', () => {
    let dev;
    let instituteId;

    const del = (body, who) =>
      request(app)
        .delete(`/api/admin/institutes/${instituteId}`)
        .set('Authorization', `Bearer ${who.token}`)
        .send(body);

    beforeEach(async () => {
      dev = await loginUser({ phoneNumber: ADMIN_PHONE, name: 'مطور تطبيق شيخي الأول' });
      instituteId = (fx.institute._id || fx.institute.id).toString();
      await request(app)
        .post('/api/groups')
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ name: 'حلقة تُحذف', teacherId: fx.teacher.id });
    });

    it('تُمحى الدار وبياناتها الآن', async () => {
      const res = await del({ confirmName: 'دار الاختبار' }, dev);

      expect(res.statusCode).toBe(200);
      expect(await Institute.findById(instituteId)).toBeNull();
      expect(await Group.countDocuments({ institute: instituteId })).toBe(0);
    });

    it('وحسابات أعضائها تبقى — تُنزع عضويتهم فيها فقط', async () => {
      await del({ confirmName: 'دار الاختبار' }, dev);

      const student = await User.findById(fx.student.id).lean();
      expect(student).not.toBeNull();
      expect((student.memberships || []).some(
        (m) => m.institute?.toString() === instituteId
      )).toBe(false);
    });

    it('لا تُحذف باسمٍ غير اسمها', async () => {
      expect((await del({ confirmName: 'دار أخرى' }, dev)).statusCode).toBe(400);
      expect((await del({}, dev)).statusCode).toBe(400);
      expect(await Institute.findById(instituteId)).not.toBeNull();
    });

    it('ولا يحذفها مالك الدار نفسه — هذا باب المطوّر', async () => {
      const res = await del({ confirmName: 'دار الاختبار' }, fx.owner);
      expect(res.statusCode).toBe(403);
      expect(await Institute.findById(instituteId)).not.toBeNull();
    });
  });
});

/**
 * ما تقرؤه المطبعة في الطلب.
 *
 * كانت تستقبل الدروع بتفاصيلها والشهادات بلا شيء: بطاقةٌ فيها «— شهادة»
 * لا اسم فيها ولا رقم. والسبب أن وصف الدرع يُكتب في طلبه عند إنشائه،
 * أمّا الشهادة فكان وصفها يُقرأ من المرتبط بها وحده — فإن حُذف لم يبقَ
 * في الطلب ما يدلّ على صاحبه.
 */
describe('وصف طلب الطباعة', () => {
  let fx;
  let instituteId;

  const Press = require('../src/models/Press');
  const PrintOrder = require('../src/models/PrintOrder');
  const Certificate = require('../src/models/Certificate');
  const Recitation = require('../src/models/Recitation');
  const Institute = require('../src/models/Institute');

  /** شهادة جزءٍ لطالب الدار */
  const certificateFor = async (partNumber) => {
    const recitation = await Recitation.create({
      student: fx.student.id,
      teacher: fx.teacher.id,
      supervisor: fx.teacher.id,
      institute: instituteId,
      parts: [{ partNumber, partName: `الجزء ${partNumber}` }],
      scheduledDate: new Date(),
      scheduledTime: '10:00',
      status: 'completed',
      result: { passed: true, grade: 'excellent', score: 95 }
    });
    return Certificate.create({
      student: fx.student.id,
      institute: instituteId,
      recitation: recitation._id,
      certificateNumber: `CERT-${partNumber}-${Date.now()}`,
      partsCompleted: [{ partNumber, partName: `الجزء ${partNumber}` }],
      status: 'requested'
    });
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    instituteId = fx.institute._id || fx.institute.id;

    // مطبعةٌ يملكها الشيخ، مرتبطة بالدار
    const press = await Press.create({
      name: 'مطبعة سراج',
      owner: fx.teacher.id,
      linkCode: `LINK${Date.now()}`
    });
    await Institute.updateOne({ _id: instituteId }, { press: press._id });
  });

  const send = (certificateId, notes) =>
    request(app)
      .post('/api/press/orders')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ certificateId, ...(notes ? { notes } : {}) });

  const orders = () =>
    request(app)
      .get('/api/press/me/orders')
      .set('Authorization', `Bearer ${fx.teacher.token}`);

  it('يحمل اسم صاحبه وما يُنقش له', async () => {
    const cert = await certificateFor(27);
    expect((await send(cert._id)).statusCode).toBe(201);

    const { body } = await orders();
    expect(body.data[0].label).toContain('محمد');
    expect(body.data[0].label).toContain('الجزء 27');
  });

  it('والوصف يُحفظ في الطلب نفسه لا في المرتبط به وحده', async () => {
    const cert = await certificateFor(27);
    await send(cert._id);

    const order = await PrintOrder.findOne({ certificate: cert._id }).lean();
    expect(order.notes).toContain('الجزء 27');
  });

  it('فإن حُذفت الشهادة بقي الطلب معروفاً ومُعلَّماً', async () => {
    const cert = await certificateFor(27);
    await send(cert._id);
    await Certificate.deleteOne({ _id: cert._id });

    const { body } = await orders();
    expect(body.data[0].certificateMissing).toBe(true);
    // لا «— شهادة» بلا اسمٍ ولا رقم
    expect(body.data[0].label).toContain('الجزء 27');
  });

  it('وما كتبته الدار بيدها مقدَّمٌ على الوصف التلقائي', async () => {
    const cert = await certificateFor(27);
    await send(cert._id, 'اطبعها على ورق مقوّى');

    const order = await PrintOrder.findOne({ certificate: cert._id }).lean();
    expect(order.notes).toBe('اطبعها على ورق مقوّى');
  });
});

/**
 * استدراك ما فات: الدرع له زرُّه، والشهادة مثله.
 *
 * جلسةٌ نجحت وتعثّر إنشاء شهادتها تبقى بلا شيء، ولا سبيل إلى إصدارها
 * إلا بتعديل النتيجة — أي بالعبث بالسجلّ لأجل ورقة. وما حُذف قصداً لا
 * يُبعث، وإلا عاد الخطأ مع كل كبسة.
 */
describe('استدراك الشهادات', () => {
  let fx;
  let instituteId;

  const Certificate = require('../src/models/Certificate');
  const Recitation = require('../src/models/Recitation');

  /** جلسة حفظٍ ناجحة — بشهادةٍ أو بلا شهادة */
  const passedSession = async ({ withCertificate = false } = {}) => {
    const recitation = await Recitation.create({
      student: fx.student.id,
      teacher: fx.teacher.id,
      supervisor: fx.teacher.id,
      institute: instituteId,
      kind: 'memorization',
      parts: [{ partNumber: 30, partName: 'الجزء 30' }],
      scheduledDate: new Date(),
      scheduledTime: '10:00',
      status: 'completed',
      result: { passed: true, grade: 'excellent', score: 95 },
      ...(withCertificate
        ? {
            certificateRequested: true,
            certificateRequestedAt: new Date(),
            certificateStatus: 'requested'
          }
        : {})
    });
    if (withCertificate) {
      await Certificate.create({
        student: fx.student.id,
        institute: instituteId,
        recitation: recitation._id,
        certificateNumber: `CERT-${Date.now()}`,
        partsCompleted: recitation.parts,
        status: 'requested'
      });
    }
    return recitation;
  };

  const backfill = () =>
    request(app)
      .post('/api/certificates/shields/backfill')
      .set('Authorization', `Bearer ${fx.owner.token}`);

  beforeEach(async () => {
    fx = await createInstituteFixture();
    instituteId = fx.institute._id || fx.institute.id;
  });

  it('يُصدر شهادة جلسةٍ نجحت ولم تُنشأ لها', async () => {
    const recitation = await passedSession();
    const res = await backfill();

    expect(res.statusCode).toBe(200);
    expect(res.body.data.certificates).toBe(1);
    expect(res.body.message).toContain('شهادة');

    const cert = await Certificate.findOne({ recitation: recitation._id }).lean();
    expect(cert).not.toBeNull();
    expect(cert.partsCompleted[0].partNumber).toBe(30);
  });

  it('ويُعلَّم سجلّ الجلسة فلا يُستدرك مرّتين', async () => {
    await passedSession();
    await backfill();
    const second = await backfill();

    expect(second.body.data.certificates).toBe(0);
    expect(await Certificate.countDocuments({ institute: instituteId })).toBe(1);
  });

  it('ولا يُكرّر شهادةً قائمة', async () => {
    await passedSession({ withCertificate: true });
    const res = await backfill();

    expect(res.body.data.certificates).toBe(0);
    expect(await Certificate.countDocuments({ institute: instituteId })).toBe(1);
  });

  // ما حُذف قصداً لا يُبعث — وإلا عاد الخطأ مع كل كبسة
  it('ولا يبعث شهادةً حُذفت قصداً', async () => {
    const recitation = await passedSession({ withCertificate: true });
    const cert = await Certificate.findOne({ recitation: recitation._id });
    await request(app)
      .delete(`/api/certificates/${cert._id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    const res = await backfill();
    expect(res.body.data.certificates).toBe(0);
    expect(await Certificate.countDocuments({ institute: instituteId })).toBe(0);
  });

  it('والسرد لا شهادة له — مراجعةٌ لمحفوظ سابق', async () => {
    await Recitation.create({
      student: fx.student.id,
      teacher: fx.teacher.id,
      supervisor: fx.teacher.id,
      institute: instituteId,
      kind: 'block_review',
      reviewRange: { from: 26, to: 30 },
      scheduledDate: new Date(),
      scheduledTime: '10:00',
      status: 'completed',
      result: { passed: true, grade: 'excellent', score: 95 }
    });

    const res = await backfill();
    expect(res.body.data.certificates).toBe(0);
  });

  it('والراسب لا شهادة له', async () => {
    await Recitation.create({
      student: fx.student.id,
      teacher: fx.teacher.id,
      supervisor: fx.teacher.id,
      institute: instituteId,
      kind: 'memorization',
      parts: [{ partNumber: 29, partName: 'الجزء 29' }],
      scheduledDate: new Date(),
      scheduledTime: '11:00',
      status: 'failed',
      result: { passed: false, grade: 'fail', score: 40 }
    });

    const res = await backfill();
    expect(res.body.data.certificates).toBe(0);
  });
});

/**
 * حالة الشهادة تتبع حالة طلبها في المطبعة.
 *
 * كانت المطبعة تكتب «اكتمل» فيتغيّر الطلب وحده: الدار تقرأ «بانتظار
 * الطباعة» أبداً، ويصل مديرَها إشعارُ الاكتمال ثم لا يجد في «مطبوعة»
 * شيئاً. دفتران لا يلتقيان، والذي يقرؤه الناس هو دفتر الدار.
 */
describe('مزامنة حالة الشهادة مع المطبعة', () => {
  let fx;
  let instituteId;
  let orderId;
  let certificateId;

  const Press = require('../src/models/Press');
  const Certificate = require('../src/models/Certificate');
  const Recitation = require('../src/models/Recitation');
  const Institute = require('../src/models/Institute');
  const Notification = require('../src/models/Notification');

  const settle = () => new Promise((r) => setTimeout(r, 60));

  const setStatus = (status) =>
    request(app)
      .put(`/api/press/me/orders/${orderId}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ status });

  beforeEach(async () => {
    fx = await createInstituteFixture();
    instituteId = fx.institute._id || fx.institute.id;

    const press = await Press.create({
      name: 'مطبعة سراج',
      owner: fx.teacher.id,
      linkCode: `LINK${Date.now()}`
    });
    await Institute.updateOne({ _id: instituteId }, { press: press._id });

    const recitation = await Recitation.create({
      student: fx.student.id,
      teacher: fx.teacher.id,
      supervisor: fx.teacher.id,
      institute: instituteId,
      parts: [{ partNumber: 27, partName: 'الجزء 27' }],
      scheduledDate: new Date(),
      scheduledTime: '10:00',
      status: 'completed',
      certificateStatus: 'requested',
      result: { passed: true, grade: 'excellent', score: 95 }
    });
    const certificate = await Certificate.create({
      student: fx.student.id,
      institute: instituteId,
      recitation: recitation._id,
      certificateNumber: `CERT-${Date.now()}`,
      partsCompleted: recitation.parts,
      status: 'requested'
    });
    certificateId = certificate._id;

    const sent = await request(app)
      .post('/api/press/orders')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ certificateId: certificate._id.toString() });
    orderId = sent.body.data.id;
  });

  it('«قيد الطباعة» في المطبعة = «قيد الطباعة» في الدار', async () => {
    expect((await setStatus('printing')).statusCode).toBe(200);
    expect((await Certificate.findById(certificateId)).status)
      .toBe('in_printing');
  });

  it('و«اكتمل» = «مطبوعة» — وهي التي لم تكن تظهر', async () => {
    await setStatus('completed');

    const cert = await Certificate.findById(certificateId);
    expect(cert.status).toBe('printed');
    expect(cert.printedAt).toBeTruthy();

    // وسجلّ الجلسة يتبعها
    const recitation = await Recitation.findById(cert.recitation).lean();
    expect(recitation.certificateStatus).toBe('printed');
  });

  // المطبعة اعتذرت عن الطلب، والشهادة ما زالت مستحقّة
  it('والإلغاء يُعيدها «بانتظار الطباعة» لا يُسقطها', async () => {
    await setStatus('completed');
    await setStatus('cancelled');
    expect((await Certificate.findById(certificateId)).status).toBe('requested');
  });

  it('ويُسمّى المطلوب في إشعار الدار', async () => {
    await setStatus('completed');
    await settle();

    const note = await Notification.findOne({
      recipient: fx.owner.id,
      title: 'تحديث طلب الطباعة'
    }).lean();
    expect(note.message).toContain('الجزء 27');
    expect(note.message).toContain('مكتمل');
  });

  it('وصاحبها يُبشَّر بها — لا يقف الخبر عند المدير', async () => {
    await setStatus('completed');
    await settle();

    const note = await Notification.findOne({
      recipient: fx.student.id,
      type: 'certificate_ready'
    }).lean();
    expect(note).toBeTruthy();
    expect(note.title).toContain('جاهزة');
  });
});
