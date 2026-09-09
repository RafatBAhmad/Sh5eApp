const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const PlanProgress = require('../src/models/PlanProgress');

/**
 * جدول الخطة: إسناده إلى الطالب، ثم تعديل الشيخ عليه.
 *
 * التعديل هو بيت القصيد — الدار اشترطته صراحةً: «أهمّ شيء يكون في مجال
 * للتعديل». فأكثر ما هنا يختبره: تغيير الكمية، وتسجيل الغياب، ووضع
 * العلامة، وإعادة توليد ما بقي بسرعةٍ جديدة دون أن يُدهس ما جرى.
 */
describe('جدول الخطة الدراسية', () => {
  let fx;
  let planId;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const makePlan = async (tracks) => {
    const res = await auth(request(app).post('/api/study-plans'), fx.owner).send({
      title: 'خطة الفصل الأول',
      period: 'term',
      scope: 'institute',
      tracks
    });
    expect(res.statusCode).toBe(201);
    return res.body.data._id;
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    planId = await makePlan({
      memorize: {
        enabled: true,
        unit: 'page',
        from: 1,
        to: 21,
        pagesPerMeeting: 1,
        testsPerPart: 4
      },
      review: { enabled: false }
    });
  });

  describe('المعاينة قبل الإسناد', () => {
    it('تردّ الجدول ولا تكتب شيئاً', async () => {
      const res = await auth(
        request(app).post('/api/plan-progress/preview'), fx.owner
      ).send({ from: 1, to: 21, pagesPerMeeting: 1 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.items).toHaveLength(25);
      expect(res.body.data.items[5]).toMatchObject({ type: 'test', pages: 5 });
      expect(await PlanProgress.countDocuments()).toBe(0);
    });

    /**
     * **ونصفُ الصفحة يُقبَل** — وكان يُردّ.
     *
     * حُجّةُ الردّ أنّ كتلة الاختبار تُقاس بالصفحات، فنصفُ صفحةٍ في
     * اللقاء يجعل الكتلة لقاءً واحداً فيقع اختبارٌ بعد كلّ لقاء. وهي
     * حجّةٌ لا تقع: الكتلةُ تُقسَم على **عدد اختبارات الجزء** لا على
     * الخطوة (`ceil(partPages/step)` مسقوفٌ بأربعة)، فالجزءُ الأوّلُ
     * إحدى وعشرون صفحةً تبقى أربعَ كتلٍ مهما صغرت الخطوة.
     *
     * فيُثبَت هنا ما كان يُنفى: أربعةُ اختباراتٍ للجزء بالنصف كما
     * بالصفحة، وآخرُها يبلغ آخرَ الجزء.
     */
    it('تقبل نصف الصفحة ولا تزيد اختبارات الجزء', async () => {
      const res = await auth(
        request(app).post('/api/plan-progress/preview'), fx.owner
      ).send({ from: 1, to: 21, pagesPerMeeting: 0.5 });

      expect(res.statusCode).toBe(200);
      // اثنان وأربعون نصفاً وأربعةُ اختبارات
      expect(res.body.data.items).toHaveLength(46);
      const tests = res.body.data.items.filter((i) => i.type === 'test');
      expect(tests).toHaveLength(4);
      expect(tests[3].toPage).toBe(21);

      // وأوّلُ لقاءٍ نصفُ الصفحة الأولى: أعلاها وحدَه
      expect(res.body.data.items[0]).toMatchObject({
        type: 'new', pages: 0.5, newFromPage: 1, newFromHalf: 0, newToHalf: 0
      });
    });

    // ودونَ النصف لا يُقبَل: ثلثُ صفحةٍ لا يراه الطالبُ في مصحفه
    it('وترفض ما دون النصف وما لا ينقسم عليه', async () => {
      for (const step of [0.3, 0.75, 0.25, 0]) {
        const res = await auth(
          request(app).post('/api/plan-progress/preview'), fx.owner
        ).send({ from: 1, to: 21, pagesPerMeeting: step });
        expect(res.statusCode).toBe(400);
      }
    });

    it('تقبل صفحتين وثلاثاً — الكمية بحسب حاجة الشيخ', async () => {
      for (const step of [2, 3]) {
        const res = await auth(
          request(app).post('/api/plan-progress/preview'), fx.owner
        ).send({ from: 1, to: 21, pagesPerMeeting: step });

        expect(res.statusCode).toBe(200);
        const tests = res.body.data.items.filter((i) => i.type === 'test');
        // الاختبارات أربعةٌ للجزء مهما تغيّرت السرعة
        expect(tests).toHaveLength(4);
        expect(tests[3].toPage).toBe(21);
      }
    });
  });

  describe('الإسناد', () => {
    it('يُنشئ جدولاً للمسار المُفعَّل وحده', async () => {
      const res = await auth(
        request(app).post('/api/plan-progress/assign'), fx.owner
      ).send({ planId, studentIds: [fx.student.id] });

      expect(res.statusCode).toBe(201);
      const docs = await PlanProgress.find({ student: fx.student.id });
      expect(docs).toHaveLength(1);
      expect(docs[0].track).toBe('memorize');
      expect(docs[0].items).toHaveLength(25);
    });

    it('لا يدهس جدولاً جارياً عند إعادة الإسناد', async () => {
      await auth(request(app).post('/api/plan-progress/assign'), fx.owner)
        .send({ planId, studentIds: [fx.student.id] });
      const res = await auth(
        request(app).post('/api/plan-progress/assign'), fx.owner
      ).send({ planId, studentIds: [fx.student.id] });

      expect(res.statusCode).toBe(201);
      expect(res.body.data.created).toBe(0);
      expect(await PlanProgress.countDocuments({ student: fx.student.id })).toBe(1);
    });
  });

  describe('تعديل الشيخ — وهو المشترَط', () => {
    let progressId;

    beforeEach(async () => {
      await auth(request(app).post('/api/plan-progress/assign'), fx.owner)
        .send({ planId, studentIds: [fx.student.id] });
      const doc = await PlanProgress.findOne({ student: fx.student.id });
      progressId = doc._id.toString();
    });

    it('يعدّل كمية لقاءٍ ويُعلَّم أنه عُدّل', async () => {
      const res = await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.owner
      ).send({ fromPage: 1, toPage: 3 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.item).toMatchObject({
        fromPage: 1, toPage: 3, pages: 3, edited: true
      });
    });

    it('العلامة وحدها تُتمّ اللقاء', async () => {
      const res = await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.owner
      ).send({ score: 99.25 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.item.status).toBe('done');
      expect(res.body.data.item.score).toBe(99.25);
    });

    it('الغياب لا علامة له، ولا يُنقص المادّة بل الوقت', async () => {
      await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.owner
      ).send({ score: 90 });
      const res = await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.owner
      ).send({ status: 'absent' });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.item.score).toBeNull();
      // اللقاء التالي يشمل ما فات: اللقاءات متراكمة داخل الكتلة
      const doc = await PlanProgress.findById(progressId);
      expect(doc.items[1].fromPage).toBe(1);
      expect(doc.items[1].toPage).toBe(2);
    });

    it('يردّ مدىً مقلوباً أو خارج المصحف', async () => {
      const bad = await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.owner
      ).send({ fromPage: 10, toPage: 5 });
      expect(bad.statusCode).toBe(400);

      const far = await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.owner
      ).send({ toPage: 700 });
      expect(far.statusCode).toBe(400);
    });

    it('شيخٌ من غير حلقته لا يقرأ جدوله ولا مادّة يومه', async () => {
      // فحصُ الدور وحده كان يجعل كل شيخٍ في الدار يقرأ جدول كل طالب
      // وعلاماته وملاحظاته — والنطاق هو الحارس لا الدور
      const other = await loginUser({
        phoneNumber: '+966500000044',
        name: 'خالد سليم ناصر الشيخ'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ inviteCode: fx.institute.inviteCode });
      await auth(
        request(app).put(`/api/users/${other.user.id}/role`), fx.owner
      ).send({ role: 'teacher' });
      const teacherToken = await loginUser({ phoneNumber: '+966500000044' });

      const one = await auth(
        request(app).get(`/api/plan-progress/student/${fx.student.id}`),
        teacherToken
      );
      expect(one.statusCode).toBe(403);

      const two = await auth(
        request(app).get(`/api/plan-progress/next/${fx.student.id}`),
        teacherToken
      );
      expect(two.statusCode).toBe(403);
    });

    it('الطالب لا يعدّل جدوله بنفسه', async () => {
      const res = await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.student
      ).send({ score: 100 });

      expect(res.statusCode).toBe(403);
    });
  });

  describe('إعادة التوليد', () => {
    let progressId;

    beforeEach(async () => {
      await auth(request(app).post('/api/plan-progress/assign'), fx.owner)
        .send({ planId, studentIds: [fx.student.id] });
      progressId = (await PlanProgress.findOne({ student: fx.student.id }))._id.toString();
    });

    it('يحفظ ما جرى ويبني ما بقي بالسرعة الجديدة', async () => {
      // نُتمّ اللقاءات الخمسة الأولى (حتى الصفحة الخامسة)
      for (let i = 1; i <= 5; i++) {
        await auth(
          request(app).patch(`/api/plan-progress/${progressId}/items/${i}`), fx.owner
        ).send({ score: 95 });
      }

      const res = await auth(
        request(app).post(`/api/plan-progress/${progressId}/regenerate`), fx.owner
      ).send({ pagesPerMeeting: 3 });

      expect(res.statusCode).toBe(200);
      const doc = await PlanProgress.findById(progressId);
      // الخمسة المنفَّذة باقية بعلاماتها
      expect(doc.items.slice(0, 5).every((i) => i.status === 'done')).toBe(true);
      expect(doc.items[0].score).toBe(95);
      // وما بقي يبدأ من الصفحة السادسة لا من الأولى
      const firstNew = doc.items.slice(5).find((i) => i.type === 'new');
      expect(firstNew.newFromPage).toBe(6);
      expect(doc.config.pagesPerMeeting).toBe(3);
      // **الأرقام لا تُعاد**: التسميع المحجوز يُشير إلى لقائه برقمه،
      // فرقمٌ يُعاد استعماله يختم علامة جلسةٍ في لقاءٍ غير لقائها
      const indices = doc.items.map((i) => i.index);
      expect(new Set(indices).size).toBe(indices.length);
      expect(indices).toEqual([...indices].sort((a, b) => a - b));
      // والمنفَّذ يحتفظ بأرقامه كما هي
      expect(doc.items.slice(0, 5).map((i) => i.index)).toEqual([1, 2, 3, 4, 5]);
      // والجديد يبدأ بعد أكبر رقمٍ استُعمل قط، لا بعد عدد المحفوظ
      expect(indices[5]).toBeGreaterThan(25);
    });

    it('يردّ إن لم يبقَ شيء', async () => {
      const doc = await PlanProgress.findById(progressId);
      doc.items.forEach((i) => { i.status = 'done'; });
      await doc.save();

      const res = await auth(
        request(app).post(`/api/plan-progress/${progressId}/regenerate`), fx.owner
      ).send({ pagesPerMeeting: 2 });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('لقاء اليوم والسرعة اللازمة', () => {
    it('يعرض أول لقاءٍ لم يُنفَّذ ومعه ما بقي', async () => {
      await auth(request(app).post('/api/plan-progress/assign'), fx.owner)
        .send({ planId, studentIds: [fx.student.id] });
      const progressId = (await PlanProgress.findOne({ student: fx.student.id }))._id.toString();
      await auth(
        request(app).patch(`/api/plan-progress/${progressId}/items/1`), fx.owner
      ).send({ score: 90 });

      const res = await auth(
        request(app).get(`/api/plan-progress/next/${fx.student.id}`), fx.owner
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].item.index).toBe(2);
      expect(res.body.data[0].pace.done).toBe(1);
      expect(res.body.data[0].pace.requiredPerMeeting).toBeGreaterThan(0);
    });

    it('الطالب يرى جدوله', async () => {
      await auth(request(app).post('/api/plan-progress/assign'), fx.owner)
        .send({ planId, studentIds: [fx.student.id] });

      const res = await auth(
        request(app).get(`/api/plan-progress/student/${fx.student.id}`), fx.student
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].pace).toBeTruthy();
    });
  });
});
