const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const Press = require('../src/models/Press');
const PrintOrder = require('../src/models/PrintOrder');
const Certificate = require('../src/models/Certificate');
const Institute = require('../src/models/Institute');

/**
 * **المطبعة وتكاملُها مع الدار — من أوّله إلى آخره.**
 *
 * نظامٌ كامل بلا اختبارٍ واحد: تُنشأ المطبعة، وتُربَط بها الدار برمز،
 * وتُرسل الشهادات، وتتابع المطبعةُ حالَها فتتبعها حالُ الشهادة في
 * الدار. وكلُّ حلقةٍ منها كانت بلا حارس.
 *
 * وأصلُ هذه الحُزمة شكوى مطبعةٍ: «لا تظهر لنا كلُّ الشهادات».
 */
describe('المطبعة', () => {
  let fx;          // دارٌ ومديرها
  let printer;     // صاحبُ المطبعة — لا دارَ له
  let press;       // المطبعة كما أنشأها

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  // الدارُ تعود من الخادم وثيقةً مُسلسَلة: `_id` لا `id`
  const iid = () => String(fx.institute._id || fx.institute.id);

  const createCert = async (n = 1, over = {}) => Certificate.create({
    student: fx.student.id,
    institute: iid(),
    recitation: new mongoose.Types.ObjectId(),
    certificateNumber: `CERT-${Date.now()}-${n}-${Math.random()}`,
    kind: 'recitation',
    partsCompleted: [{ partNumber: 30, partName: 'عمّ' }],
    ...over
  });

  const send = (certificateId, notes) =>
    auth(request(app).post('/api/press/orders'), fx.owner)
      .send({ certificateId: String(certificateId), ...(notes ? { notes } : {}) });

  const myOrders = (query = '') =>
    auth(request(app).get(`/api/press/me/orders${query}`), printer);

  beforeEach(async () => {
    fx = await createInstituteFixture();
    printer = await loginUser({
      phoneNumber: '+966500000070',
      name: 'سليم راشد ناصر الطبّاع'
    });
    const res = await auth(request(app).post('/api/press'), printer)
      .send({ name: 'مطبعة النور', description: 'شهادات ودروع' });
    press = res.body.data;
  });

  // ================= إنشاء المطبعة =================
  describe('إنشاؤها', () => {
    it('تُنشأ برمز ربطٍ صالح', () => {
      expect(press.name).toBe('مطبعة النور');
      expect(press.linkCode).toMatch(/^[0-9A-F]{8}$/);
      expect(press.linkCodeValid).toBe(true);
    });

    it('ولا يملك الحسابُ الواحد مطبعتين', async () => {
      const res = await auth(request(app).post('/api/press'), printer)
        .send({ name: 'مطبعة أخرى' });
      expect(res.statusCode).toBe(400);
      expect(await Press.countDocuments({ owner: printer.user.id })).toBe(1);
    });

    it('ولا مطبعةَ بلا اسم', async () => {
      const other = await loginUser({
        phoneNumber: '+966500000071', name: 'فهد سالم عامر الطابع'
      });
      const res = await auth(request(app).post('/api/press'), other)
        .send({ name: '   ' });
      expect(res.statusCode).toBe(400);
    });

    // ولا تشترط المطبعةُ داراً: صاحبُها ليس عضواً في دارٍ بالضرورة
    it('ويملكها من لا دارَ له', async () => {
      const res = await auth(request(app).get('/api/press/me'), printer);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.id).toBe(press.id);
    });

    it('ومن لا مطبعةَ له يُقال له ذلك لا يُخطَّأ', async () => {
      const res = await auth(request(app).get('/api/press/me'), fx.owner);
      expect(res.statusCode).toBe(200);
      expect(res.body.data).toBeNull();
    });
  });

  // ================= الربط =================
  describe('ربطُ الدار بها', () => {
    const link = (code, who = fx.owner) =>
      auth(request(app).post('/api/press/link'), who).send({ linkCode: code });

    it('يربطها الرمزُ الصحيح', async () => {
      const res = await link(press.linkCode);
      expect(res.statusCode).toBe(200);
      const inst = await Institute.findById(iid()).lean();
      expect(String(inst.press)).toBe(String(press.id));
      expect(inst.pressLinkedAt).toBeTruthy();
    });

    it('والرمزُ لا يُبالي بحالة الأحرف', async () => {
      expect((await link(press.linkCode.toLowerCase())).statusCode).toBe(200);
    });

    it('ورمزٌ غيرُ صحيح يُردّ', async () => {
      expect((await link('DEADBEEF')).statusCode).toBe(404);
      expect((await link('   ')).statusCode).toBe(400);
    });

    // الرمزُ يعيش أربعاً وعشرين ساعة — ثمّ يُطلَب غيرُه
    it('ورمزٌ انتهت صلاحيتُه يُردّ ويُدَلّ على البديل', async () => {
      await Press.findByIdAndUpdate(press.id, {
        linkCodeExpiresAt: new Date(Date.now() - 1000)
      });
      const res = await link(press.linkCode);
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('صلاحية');
    });

    it('والتجديدُ يُعطي رمزاً جديداً صالحاً', async () => {
      const res = await auth(
        request(app).post('/api/press/me/regenerate-link'), printer
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data.linkCode).not.toBe(press.linkCode);
      expect((await link(res.body.data.linkCode)).statusCode).toBe(200);
      // والقديمُ يموت بمولد الجديد
      expect((await link(press.linkCode)).statusCode).toBe(404);
    });

    it('ولا تُربَط الدارُ بمطبعتها مرّتين', async () => {
      await link(press.linkCode);
      const again = await link(press.linkCode);
      expect(again.statusCode).toBe(400);
    });

    // الربطُ قرارُ إدارةٍ لا قرارُ شيخ
    it('ولا يربطها إلا مديرُها أو مشرفُها', async () => {
      expect((await link(press.linkCode, fx.teacher)).statusCode).toBe(403);
      expect((await link(press.linkCode, fx.student)).statusCode).toBe(403);
    });

    it('وتُقرأ مطبعةُ الدار بعد الربط', async () => {
      await link(press.linkCode);
      const res = await auth(request(app).get('/api/press/my-dar'), fx.owner);
      expect(res.body.data.name).toBe('مطبعة النور');
    });

    it('وقبله لا مطبعةَ لا خطأ', async () => {
      const res = await auth(request(app).get('/api/press/my-dar'), fx.owner);
      expect(res.statusCode).toBe(200);
      expect(res.body.data).toBeNull();
    });

    it('وتُرى الدارُ في كشف المطبعة', async () => {
      await link(press.linkCode);
      const res = await auth(request(app).get('/api/press/me/dars'), printer);
      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
    });
  });

  // ================= إرسال الشهادات =================
  describe('إرسالُ الشهادة', () => {
    beforeEach(async () => {
      await auth(request(app).post('/api/press/link'), fx.owner)
        .send({ linkCode: press.linkCode });
    });

    it('يصل الطلبُ المطبعةَ بوصفه', async () => {
      const cert = await createCert();
      const res = await send(cert._id);
      expect(res.statusCode).toBe(201);

      const list = await myOrders();
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].label).toContain('محمد');
      expect(list.body.data[0].certificateMissing).toBe(false);
      expect(list.body.data[0].institute.name).toBeTruthy();
    });

    it('ولا يُرسَل من دارٍ بلا مطبعة', async () => {
      await auth(request(app).delete('/api/press/link'), fx.owner);
      const cert = await createCert();
      expect((await send(cert._id)).statusCode).toBe(400);
    });

    // ولا يُرسِل الشيخُ ولا الطالب: الطباعةُ قرارُ إدارة
    it('ولا يُرسله إلا مديرُ الدار أو مشرفُها', async () => {
      const cert = await createCert();
      const res = await auth(request(app).post('/api/press/orders'), fx.teacher)
        .send({ certificateId: String(cert._id) });
      expect(res.statusCode).toBe(403);
    });

    /**
     * **ولا تُرسَل شهادةُ دارٍ أخرى.**
     *
     * الحارسُ في الاستعلام نفسِه (`institute`)، فلو سقط لَأمكن مديرَ
     * دارٍ أن يُرسل شهادةَ دارٍ لا يعرفها إلى مطبعته فيقرأ اسمَ صاحبها.
     */
    it('ولا تُرسَل شهادةُ دارٍ أخرى', async () => {
      const stranger = await Certificate.create({
        student: fx.student.id,
        institute: new mongoose.Types.ObjectId(),
        recitation: new mongoose.Types.ObjectId(),
        certificateNumber: `CERT-STRANGER-${Date.now()}`,
        kind: 'recitation'
      });
      expect((await send(stranger._id)).statusCode).toBe(404);
      expect(await PrintOrder.countDocuments({})).toBe(0);
    });

    it('وشهادةٌ لا وجودَ لها تُردّ', async () => {
      const res = await send(new mongoose.Types.ObjectId());
      expect(res.statusCode).toBe(404);
    });

    // طلبٌ قائمٌ لا يُكرَّر: المطبعةُ لا تطبع الشهادةَ مرّتين
    it('ولا يتكرّر طلبٌ قائمٌ لشهادةٍ واحدة', async () => {
      const cert = await createCert();
      expect((await send(cert._id)).statusCode).toBe(201);
      expect((await send(cert._id)).statusCode).toBe(400);
      expect(await PrintOrder.countDocuments({})).toBe(1);
    });

    // فإذا فرغت منها المطبعةُ جاز أن تُطلَب ثانيةً — نسخةٌ أخرى تُطبَع
    it('ويجوز بعد اكتماله', async () => {
      const cert = await createCert();
      await send(cert._id);
      const order = await PrintOrder.findOne({ certificate: cert._id });
      await auth(request(app).put(`/api/press/me/orders/${order._id}`), printer)
        .send({ status: 'completed' });
      expect((await send(cert._id)).statusCode).toBe(201);
    });

    it('والنصُّ المكتوبُ يُقدَّم على الوصف التلقائي', async () => {
      const cert = await createCert();
      await send(cert._id, 'بخطّ الثلث على ورقٍ مقوّى');
      const list = await myOrders();
      expect(list.body.data[0].label).toBe('بخطّ الثلث على ورقٍ مقوّى');
    });
  });

  // ================= ما شكت منه المطبعة =================
  describe('كشفُ الطلبات', () => {
    beforeEach(async () => {
      await auth(request(app).post('/api/press/link'), fx.owner)
        .send({ linkCode: press.linkCode });
    });

    const seed = async (count) => {
      const certs = [];
      for (let i = 0; i < count; i += 1) certs.push(await createCert(i));
      await PrintOrder.insertMany(certs.map((c) => ({
        press: press.id,
        institute: iid(),
        certificate: c._id,
        requestedBy: fx.owner.user.id,
        notes: `طلب ${c.certificateNumber}`
      })));
      return certs;
    };

    /**
     * **وهذه شكواهم بعينها.**
     *
     * كان الكشفُ يُقَصّ عند مئتين بلا عددٍ ولا صفحة: فمطبعةٌ خدمت دوراً
     * حولاً كاملاً تغيب عنها أقدمُ طلباتها بلا خبر — لا رسالةَ ولا زرَّ
     * «المزيد»، إنّما تنقص الشهاداتُ وكأنّها لم تُرسَل.
     */
    it('يُصفَّح ولا يُقَصّ: ما فوق المئتين لا يضيع', async () => {
      await seed(205);

      const first = await myOrders('?limit=200&page=1');
      expect(first.body.total).toBe(205);
      expect(first.body.data).toHaveLength(200);
      expect(first.body.hasMore).toBe(true);

      const second = await myOrders('?limit=200&page=2');
      expect(second.body.data).toHaveLength(5);
      expect(second.body.hasMore).toBe(false);

      // ولا يتكرّر طلبٌ بين الصفحتين ولا يسقط
      const ids = new Set([
        ...first.body.data.map((o) => o.id),
        ...second.body.data.map((o) => o.id)
      ]);
      expect(ids.size).toBe(205);
    });

    it('ويُقال العددُ كلُّه ولو طُلبت صفحةٌ صغيرة', async () => {
      await seed(7);
      const res = await myOrders('?limit=3');
      expect(res.body.total).toBe(7);
      expect(res.body.pages).toBe(3);
      expect(res.body.data).toHaveLength(3);
    });

    it('وصفحةٌ بعد آخرها تعود فارغةً لا معطوبة', async () => {
      await seed(3);
      const res = await myOrders('?limit=10&page=5');
      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(0);
      expect(res.body.total).toBe(3);
    });

    it('وتُصفّى بالحالة', async () => {
      const certs = await seed(3);
      const order = await PrintOrder.findOne({ certificate: certs[0]._id });
      await auth(request(app).put(`/api/press/me/orders/${order._id}`), printer)
        .send({ status: 'printing' });

      const printing = await myOrders('?status=printing');
      expect(printing.body.total).toBe(1);
      const pending = await myOrders('?status=pending');
      expect(pending.body.total).toBe(2);
    });

    // شهادةٌ حُذفت من الدار بعد إرسال طلبها: يبقى الطلبُ بوصفه المحفوظ
    it('وشهادةٌ حُذفت يبقى طلبُها معرَّفاً لا مجهولاً', async () => {
      const cert = await createCert();
      await send(cert._id, 'درعُ إتقانٍ لأنس');
      await Certificate.findByIdAndDelete(cert._id);

      const list = await myOrders();
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0].certificateMissing).toBe(true);
      expect(list.body.data[0].label).toBe('درعُ إتقانٍ لأنس');
    });

    /** ولا ترى مطبعةٌ طلباتِ مطبعةٍ أخرى */
    it('ولا تتداخل مطبعتان', async () => {
      await seed(2);
      const rival = await loginUser({
        phoneNumber: '+966500000072', name: 'ماجد حسن كامل المنافس'
      });
      await auth(request(app).post('/api/press'), rival)
        .send({ name: 'مطبعة الرياض' });

      const res = await auth(request(app).get('/api/press/me/orders'), rival);
      expect(res.body.total).toBe(0);
      expect(res.body.data).toHaveLength(0);
    });

    it('ومن لا مطبعةَ له لا كشفَ له', async () => {
      const res = await auth(request(app).get('/api/press/me/orders'), fx.owner);
      expect(res.statusCode).toBe(404);
    });
  });

  // ================= حالُ الطلب وحالُ الشهادة =================
  describe('متابعةُ الحال', () => {
    let cert;
    let orderId;

    beforeEach(async () => {
      await auth(request(app).post('/api/press/link'), fx.owner)
        .send({ linkCode: press.linkCode });
      cert = await createCert();
      await send(cert._id);
      orderId = String((await PrintOrder.findOne({ certificate: cert._id }))._id);
    });

    const setStatus = (status, who = printer) =>
      auth(request(app).put(`/api/press/me/orders/${orderId}`), who)
        .send({ status });

    const certStatus = async () =>
      (await Certificate.findById(cert._id).lean()).status;

    /**
     * **ولا يفترق الدفتران.**
     *
     * المطبعةُ تكتب «اكتمل» والدارُ تقرأ «بانتظار الطباعة» أبداً، فيصل
     * مديرَها إشعارُ الاكتمال ثمّ لا يجد في «مطبوعة» شيئاً.
     */
    it('حالُ الشهادة تتبع حالَ طلبها', async () => {
      expect(await certStatus()).toBe('requested');

      expect((await setStatus('printing')).statusCode).toBe(200);
      expect(await certStatus()).toBe('in_printing');

      expect((await setStatus('completed')).statusCode).toBe(200);
      expect(await certStatus()).toBe('printed');
    });

    // الإلغاءُ اعتذارٌ لا إسقاط: الشهادةُ ما زالت مستحقّةً تُرسَل ثانيةً
    it('والإلغاءُ يُعيدها مستحقّةً لا يُسقطها', async () => {
      await setStatus('printing');
      await setStatus('cancelled');
      expect(await certStatus()).toBe('requested');
      // فتُرسَل من جديد
      expect((await send(cert._id)).statusCode).toBe(201);
    });

    it('وحالٌ ليست من الحالات مردودة', async () => {
      expect((await setStatus('مطبوعة')).statusCode).toBe(400);
      expect((await setStatus('pending')).statusCode).toBe(400);
      expect(await certStatus()).toBe('requested');
    });

    /** ولا تُحرّك مطبعةٌ طلبَ غيرِها */
    it('ولا يُحرّكه إلا صاحبُ مطبعته', async () => {
      const rival = await loginUser({
        phoneNumber: '+966500000073', name: 'بدر ناصر سعود الغريب'
      });
      await auth(request(app).post('/api/press'), rival)
        .send({ name: 'مطبعة الغريب' });

      expect((await setStatus('completed', rival)).statusCode).toBe(404);
      expect(await certStatus()).toBe('requested');
    });

    it('وطلبٌ لا وجودَ له يُردّ', async () => {
      const res = await auth(
        request(app).put(`/api/press/me/orders/${new mongoose.Types.ObjectId()}`),
        printer
      ).send({ status: 'completed' });
      expect(res.statusCode).toBe(404);
    });
  });

  // ================= فكُّ الارتباط =================
  describe('فكُّ الارتباط', () => {
    beforeEach(async () => {
      await auth(request(app).post('/api/press/link'), fx.owner)
        .send({ linkCode: press.linkCode });
    });

    it('تفكّه الدارُ من جانبها', async () => {
      const res = await auth(request(app).delete('/api/press/link'), fx.owner);
      expect(res.statusCode).toBe(200);
      const inst = await Institute.findById(iid()).lean();
      expect(inst.press).toBeNull();
    });

    it('وتفكّه المطبعةُ من جانبها', async () => {
      const res = await auth(
        request(app).delete(`/api/press/me/dars/${iid()}`), printer
      );
      expect(res.statusCode).toBe(200);
      const inst = await Institute.findById(iid()).lean();
      expect(inst.press).toBeNull();
    });

    it('ولا تفكّ المطبعةُ داراً ليست لها', async () => {
      const res = await auth(
        request(app).delete(`/api/press/me/dars/${new mongoose.Types.ObjectId()}`),
        printer
      );
      expect(res.statusCode).toBe(404);
    });

    /**
     * **وطلباتُ ما مضى تبقى.**
     *
     * فكُّ الارتباط قطعُ ما يأتي لا محوُ ما كان: المطبعةُ طبعت شهاداتٍ
     * ولها عليها سجلّ، ولو محاها الفكُّ لَضاع دفترُها.
     */
    it('وطلباتُ ما مضى تبقى في كشف المطبعة', async () => {
      const cert = await createCert();
      await send(cert._id);
      await auth(request(app).delete('/api/press/link'), fx.owner);

      const list = await myOrders();
      expect(list.body.total).toBe(1);
      expect(list.body.data[0].label).toContain('محمد');
    });

    it('وفكٌّ بلا ارتباطٍ مردود', async () => {
      await auth(request(app).delete('/api/press/link'), fx.owner);
      const again = await auth(request(app).delete('/api/press/link'), fx.owner);
      expect(again.statusCode).toBe(400);
    });
  });
});
