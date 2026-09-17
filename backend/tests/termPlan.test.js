const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const Group = require('../src/models/Group');
const PlanProgress = require('../src/models/PlanProgress');

/**
 * الخطة الفصلية بطبقاتها الثلاث: الدار ← الحلقة ← الطالب.
 *
 * وما يُختبر هنا ليس وجودَ الحقول بل السلوك الذي وصفته الدار: أن تُستورَد
 * حدودُ الفصل ولا تُنسخ يدوياً، وأن يملك الشيخ خطةَ حلقته بعد إنشائها،
 * وأن تُقسَم الكميةُ على اللقاءات فإذا غاب في لقاءٍ قُسّمت بقيّتُه على ما
 * بقي — «لنحافظ على الخطة».
 */
describe('الخطة الفصلية', () => {
  let fx;
  let groupId;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const START = '2026-09-01';
  const END = '2026-12-22';

  /** خطة الدار الفصلية: تواريخ، وعددُ لقاءات، وأهدافٌ كليّة */
  const makeTermPlan = async (over = {}) => {
    const res = await auth(request(app).post('/api/study-plans'), fx.owner).send({
      title: 'الفصل الأول',
      period: 'term',
      scope: 'institute',
      startDate: START,
      endDate: END,
      term: {
        totalMeetings: 40,
        goalNote: 'تخريج دفعة جديدة من الحفظة',
        memorizeParts: 200,
        reviewParts: 350
      },
      ...over
    });
    expect(res.statusCode).toBe(201);
    return res.body.data;
  };

  /** خطة الحلقة المشتقّة منها: عشرون لقاءً، جزءٌ حفظاً وجزءٌ مراجعة */
  const makeCirclePlan = async (parentId, over = {}) => {
    const res = await auth(request(app).post('/api/study-plans'), fx.teacher).send({
      title: 'خطة حلقة الفرقان',
      period: 'term',
      scope: 'group',
      group: groupId,
      parent: parentId,
      term: { totalMeetings: 20 },
      tracks: {
        memorize: {
          enabled: true,
          mode: 'quantity',
          amount: 1,
          amountUnit: 'part',
          unit: 'page',
          from: 1,
          startFrom: 'plan'
        },
        review: {
          enabled: true,
          mode: 'quantity',
          amount: 1,
          amountUnit: 'part',
          unit: 'page',
          from: 1,
          startFrom: 'plan'
        }
      },
      ...over
    });
    return res;
  };

  beforeEach(async () => {
    fx = await createInstituteFixture();
    const group = await Group.create({
      name: 'حلقة الفرقان',
      institute: fx.institute._id || fx.institute.id,
      teacher: fx.teacher.id
    });
    groupId = group._id.toString();
    const join = await auth(
      request(app).post(`/api/groups/${groupId}/students`), fx.owner
    ).send({ studentIds: [fx.student.id] });
    expect(join.statusCode).toBe(200);
  });

  describe('خطة الدار', () => {
    it('تحفظ الإطار الزمني والأهداف الكليّة', async () => {
      const plan = await makeTermPlan();
      expect(plan.term.totalMeetings).toBe(40);
      expect(plan.term.memorizeParts).toBe(200);
      expect(plan.term.reviewParts).toBe(350);
      expect(plan.term.goalNote).toBe('تخريج دفعة جديدة من الحفظة');
    });

    it('تشتقّ نصيبَ الأسبوع من عدد اللقاءات ومدّة الفصل', async () => {
      const plan = await makeTermPlan();
      // ١١٣ يوماً ≈ ١٦٫١ أسبوعاً، وأربعون لقاءً ← ثلاثة في الأسبوع
      expect(plan.term.meetingsPerWeek).toBe(3);
    });

    it('لا تدهس نصيباً وضعه صاحبُ الخطة بيده', async () => {
      const plan = await makeTermPlan({
        term: { totalMeetings: 40, meetingsPerWeek: 5 }
      });
      expect(plan.term.meetingsPerWeek).toBe(5);
    });

    it('تعديلٌ لا يمسّ العدد ولا التواريخ لا يمحو نصيباً وُضع بيد', async () => {
      const plan = await makeTermPlan({
        term: { totalMeetings: 40, meetingsPerWeek: 5 }
      });

      const res = await auth(
        request(app).put(`/api/study-plans/${plan._id}`), fx.owner
      ).send({ title: 'الفصل الأول (معدّل)' });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.term.meetingsPerWeek).toBe(5);
    });

    it('وتغييرُ العدد يُعيد حسابه', async () => {
      const plan = await makeTermPlan({
        term: { totalMeetings: 40, meetingsPerWeek: 5 }
      });

      const res = await auth(
        request(app).put(`/api/study-plans/${plan._id}`), fx.owner
      ).send({ term: { totalMeetings: 16 } });

      expect(res.statusCode).toBe(200);
      // ستة عشر لقاءً في ست عشرة أسبوعاً ← لقاءٌ واحد أسبوعياً
      expect(res.body.data.term.meetingsPerWeek).toBe(1);
    });

    it('تعديلُ العدد وحده لا يمحو الأهداف الكليّة', async () => {
      const plan = await makeTermPlan();

      const res = await auth(
        request(app).put(`/api/study-plans/${plan._id}`), fx.owner
      ).send({ term: { totalMeetings: 45 } });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.term.totalMeetings).toBe(45);
      // «تخريج دفعة جديدة» و«٢٠٠ جزء» لم يُذكرا في الطلب فيبقيان
      expect(res.body.data.term.goalNote).toBe('تخريج دفعة جديدة من الحفظة');
      expect(res.body.data.term.memorizeParts).toBe(200);
      expect(res.body.data.term.reviewParts).toBe(350);
    });

    it('لا يضعها الشيخ — الخطط العامة للإدارة', async () => {
      const res = await auth(request(app).post('/api/study-plans'), fx.teacher)
        .send({ title: 'خطتي', period: 'term', scope: 'institute' });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('خطة الحلقة', () => {
    it('تستورد تاريخي الفصل وعددَ لقاءاته من خطة الدار', async () => {
      const term = await makeTermPlan();
      const res = await auth(request(app).post('/api/study-plans'), fx.teacher)
        .send({
          title: 'خطة حلقتي',
          period: 'term',
          scope: 'group',
          group: groupId,
          parent: term._id
        });

      expect(res.statusCode).toBe(201);
      expect(res.body.data.startDate.slice(0, 10)).toBe(START);
      expect(res.body.data.endDate.slice(0, 10)).toBe(END);
      // العدد الكلي يُستورَد ليكون نقطةَ بدءٍ يعدّلها الشيخ
      expect(res.body.data.term.totalMeetings).toBe(40);
      expect(res.body.data.parent).toBe(term._id);
    });

    it('العدد الذي يضعه الشيخ يتقدّم على المستورَد', async () => {
      const term = await makeTermPlan();
      const res = await makeCirclePlan(term._id);
      expect(res.statusCode).toBe(201);
      expect(res.body.data.term.totalMeetings).toBe(20);
    });

    it('يملكها شيخُها فيعدّلها بعد إنشائها', async () => {
      const term = await makeTermPlan();
      const plan = (await makeCirclePlan(term._id)).body.data;

      const res = await auth(
        request(app).put(`/api/study-plans/${plan._id}`), fx.teacher
      ).send({ term: { totalMeetings: 24 } });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.term.totalMeetings).toBe(24);
    });

    it('لا يرفعها الشيخ إلى خطة دارٍ عبر تعديل النطاق', async () => {
      const term = await makeTermPlan();
      const plan = (await makeCirclePlan(term._id)).body.data;

      // الحارس يفحص النطاق المحفوظ، فلو قُبل تبديلُه لاجتازه بوصفها
      // خطةَ حلقته ثم حُفظت عامّةً — وهو ما يمنعه الإنشاء صراحةً
      const res = await auth(
        request(app).put(`/api/study-plans/${plan._id}`), fx.teacher
      ).send({ scope: 'institute', title: 'خطة الدار' });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.scope).toBe('group');
      expect(res.body.data.title).toBe('خطة الدار');
    });

    it('ولا يعدّل خطة حلقةٍ ليست له', async () => {
      const term = await makeTermPlan();
      const other = await Group.create({
        name: 'حلقة أخرى',
        institute: fx.institute._id || fx.institute.id,
        teacher: fx.owner.id
      });
      const plan = await auth(
        request(app).post('/api/study-plans'), fx.owner
      ).send({
        title: 'خطة حلقة أخرى',
        period: 'term',
        scope: 'group',
        group: other._id.toString(),
        parent: term._id
      });

      const res = await auth(
        request(app).put(`/api/study-plans/${plan.body.data._id}`), fx.teacher
      ).send({ term: { totalMeetings: 5 } });
      expect(res.statusCode).toBe(403);
    });

    it('ومن ملك إنشاءها ملك حذفها', async () => {
      const term = await makeTermPlan();
      const plan = (await makeCirclePlan(term._id)).body.data;

      const res = await auth(
        request(app).delete(`/api/study-plans/${plan._id}`), fx.teacher
      );
      expect(res.statusCode).toBe(200);
    });

    it('ولا يحذف الشيخ خطة الدار', async () => {
      const term = await makeTermPlan();
      const res = await auth(
        request(app).delete(`/api/study-plans/${term._id}`), fx.teacher
      );
      expect(res.statusCode).toBe(403);
    });

    it('ولا خطة حلقةٍ ليست له', async () => {
      const term = await makeTermPlan();
      const other = await Group.create({
        name: 'حلقة ثالثة',
        institute: fx.institute._id || fx.institute.id,
        teacher: fx.owner.id
      });
      const plan = await auth(
        request(app).post('/api/study-plans'), fx.owner
      ).send({
        title: 'خطة حلقةٍ أخرى',
        period: 'term',
        scope: 'group',
        group: other._id.toString(),
        parent: term._id
      });

      const res = await auth(
        request(app).delete(`/api/study-plans/${plan.body.data._id}`),
        fx.teacher
      );
      expect(res.statusCode).toBe(403);
    });

    it('وحذفُها يُطفئ جداولَ طلابها ولا يمحو ما جرى فيها', async () => {
      const term = await makeTermPlan();
      const plan = (await makeCirclePlan(term._id)).body.data;
      await auth(request(app).post('/api/plan-progress/assign'), fx.teacher)
        .send({ planId: plan._id, groupId });
      expect(await PlanProgress.countDocuments({ isActive: true })).toBe(2);

      const res = await auth(
        request(app).delete(`/api/study-plans/${plan._id}`), fx.teacher
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data.schedulesStopped).toBe(2);
      // أُطفئت فلا تُعرَض، وبقيت فلا يضيع ما سُجّل فيها
      expect(await PlanProgress.countDocuments({ isActive: true })).toBe(0);
      expect(await PlanProgress.countDocuments()).toBe(2);
    });

    it('والشيخ يحذف الخطة الفردية لطالبه لا لغيره', async () => {
      const mine = await auth(
        request(app).post('/api/study-plans'), fx.teacher
      ).send({
        title: 'خطة محمد',
        period: 'term',
        scope: 'student',
        student: fx.student.id
      });
      expect(mine.statusCode).toBe(201);

      const ok = await auth(
        request(app).delete(`/api/study-plans/${mine.body.data._id}`),
        fx.teacher
      );
      expect(ok.statusCode).toBe(200);

      // طالبٌ خارج حلقاته: لا إنشاءً ولا حذفاً
      const outsider = await loginUser({
        phoneNumber: '+966500000009',
        name: 'سالم فؤاد ناصر الغريب'
      });
      await auth(request(app).post('/api/institutes/join'), outsider)
        .send({ inviteCode: fx.institute.inviteCode });
      const theirs = await auth(
        request(app).post('/api/study-plans'), fx.owner
      ).send({
        title: 'خطة سالم',
        period: 'term',
        scope: 'student',
        student: outsider.user.id
      });
      expect(theirs.statusCode).toBe(201);

      const denied = await auth(
        request(app).delete(`/api/study-plans/${theirs.body.data._id}`),
        fx.teacher
      );
      expect(denied.statusCode).toBe(403);
    });

    it('ترفض خطةً أمّاً من دارٍ أخرى', async () => {
      const res = await makeCirclePlan('64b7f1c2c2c2c2c2c2c2c2c2');
      expect(res.statusCode).toBe(404);
    });

    it('لا تُشتقّ خطةُ حلقةٍ من خطة حلقةٍ أخرى', async () => {
      const term = await makeTermPlan();
      const sister = (await makeCirclePlan(term._id)).body.data;

      // الأمّ أوسعُ نطاقاً من ابنتها، وإلا حُسب طلابُ حلقةٍ في مؤشرات
      // حلقةٍ ليست لهم
      const res = await makeCirclePlan(sister._id);
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('خطة الدار');
    });
  });

  describe('معاينة التوزيع', () => {
    it('تُري الشيخ ما يقع في كل لقاءٍ قبل أن يُلزم به', async () => {
      const res = await auth(
        request(app).post('/api/plan-progress/preview'), fx.teacher
      ).send({
        mode: 'quantity',
        firstPage: 1,
        amount: 1,
        amountUnit: 'part',
        meetings: 20
      });

      expect(res.statusCode).toBe(200);
      // الجزء الأول إحدى وعشرون صفحة على عشرين لقاءً
      expect(res.body.data.items).toHaveLength(20);
      expect(res.body.data.lastPage).toBe(21);
      expect(await PlanProgress.countDocuments()).toBe(0);
    });

    it('ترفض كميةً خالية', async () => {
      const res = await auth(
        request(app).post('/api/plan-progress/preview'), fx.teacher
      ).send({ mode: 'quantity', firstPage: 1, meetings: 20 });
      expect(res.statusCode).toBe(400);
    });

    it('«يبدأ بالجزء ٢» يُعاين من الصفحة ٢٢ لا من الثانية', async () => {
      // وإلا خالفت المعاينةُ ما تُعاين: الإسناد يحوّل الجزءَ صفحةً
      const res = await auth(
        request(app).post('/api/plan-progress/preview'), fx.teacher
      ).send({
        mode: 'quantity',
        unit: 'part',
        firstPage: 2,
        amount: 1,
        amountUnit: 'part',
        meetings: 10
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.firstPage).toBe(22);
      expect(res.body.data.lastPage).toBe(41);
    });

    /**
     * **ونصفُ الصفحة مكيالٌ ثالث** — بين الصفحة والآية.
     *
     * فمن له عشرُ صفحاتٍ على عشرين لقاءً كان أمامه طرفان لا ثالثَ لهما:
     * أن يترك نصفَ لقاءاته بلا مقرَّر، أو أن يُفتّت الصفحةَ آياتٍ —
     * وهو مكيالٌ لا يقوله الشيخُ في الدرس ولا يراه الطالبُ في مصحفه
     * بحدٍّ ظاهر. وأمّا النصفُ فيراه.
     */
    it('و«نصفُ صفحة» يملأ اللقاءات الفائضة بما يراه الطالب', async () => {
      const res = await auth(
        request(app).post('/api/plan-progress/preview'), fx.teacher
      ).send({
        mode: 'quantity',
        firstPage: 342,
        amount: 3,
        amountUnit: 'page',
        meetings: 6,
        splitBy: 'half'
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.unitKind).toBe('half');
      expect(res.body.data.items).toHaveLength(6);
      // ولا لقاءَ فارغاً: ثلاثُ صفحاتٍ ستّةُ أنصاف
      for (const item of res.body.data.items) expect(item.pages).toBe(0.5);
      expect(res.body.data.items[0]).toMatchObject({
        fromPage: 342, fromHalf: 0, toHalf: 0
      });
      expect(res.body.data.items[1]).toMatchObject({
        fromPage: 342, fromHalf: 1, toHalf: 1
      });
    });

    // ولا يُفتَّت حيث لا حاجة: القاعدةُ واحدةٌ للنصف وللآية
    it('ولا يُقسَم نصفاً ما كفته صفحاتُه', async () => {
      const res = await auth(
        request(app).post('/api/plan-progress/preview'), fx.teacher
      ).send({
        mode: 'quantity',
        firstPage: 342,
        amount: 6,
        amountUnit: 'page',
        meetings: 6,
        splitBy: 'half'
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.unitKind).toBe('page');
      for (const item of res.body.data.items) {
        expect(item.pages).toBe(1);
        expect(item.fromHalf == null).toBe(true);
      }
    });
  });

  describe('الخطة الفردية', () => {
    let planId;

    beforeEach(async () => {
      const term = await makeTermPlan();
      planId = (await makeCirclePlan(term._id)).body.data._id;
      const res = await auth(
        request(app).post('/api/plan-progress/assign'), fx.teacher
      ).send({ planId, groupId });
      expect(res.statusCode).toBe(201);
    });

    it('ترث عددَ اللقاءات والكمية من خطة الحلقة', async () => {
      const docs = await PlanProgress.find({ student: fx.student.id }).lean();
      expect(docs).toHaveLength(2); // حفظ ومراجعة

      for (const doc of docs) {
        expect(doc.items).toHaveLength(20);
        expect(doc.config.mode).toBe('quantity');
        expect(doc.config.firstPage).toBe(1);
        expect(doc.config.lastPage).toBe(21);
        // ٢١ صفحةً على عشرين لقاءً: صفحتان في الأول وصفحةٌ في البقية
        expect(doc.items[0].pages).toBe(2);
        expect(doc.items[19].toPage).toBe(21);
      }
    });

    it('مسارٌ مُفعَّلٌ بكميةٍ ناقصة يُخبَر به لا يُسقَط صامتاً', async () => {
      const term = await makeTermPlan();
      const broken = (await makeCirclePlan(term._id, {
        term: { totalMeetings: 10 },
        tracks: {
          // مُفعَّلٌ وبلا كمية — خطأٌ يُخبَر به صاحبُه، لا اختيارٌ يُحترم
          memorize: {
            enabled: true, mode: 'quantity', unit: 'page',
            from: 1, startFrom: 'plan'
          },
          review: { enabled: false }
        }
      })).body.data._id;

      const res = await auth(
        request(app).post('/api/plan-progress/assign'), fx.teacher
      ).send({ planId: broken, groupId });

      expect(res.statusCode).toBe(201);
      expect(res.body.data.created).toBe(0);
      expect(res.body.data.skipped).toHaveLength(1);
      expect(res.body.data.skipped[0].reason).toContain('كمية الفصل');
    });

    it('تُعرَض بطاقاتٍ يجمع كلٌّ منها حفظَ اللقاء ومراجعتَه', async () => {
      const res = await auth(
        request(app).get(`/api/plan-progress/meetings/${fx.student.id}`),
        fx.teacher
      );

      expect(res.statusCode).toBe(200);
      const { meetings, summary, nextIndex } = res.body.data;
      expect(meetings).toHaveLength(20);
      expect(meetings[0].memorize).toBeTruthy();
      expect(meetings[0].review).toBeTruthy();
      expect(summary.pending).toBe(20);
      expect(nextIndex).toBe(1);
      expect(meetings[0].isNext).toBe(true);
    });

    it('يراها الطالب في حسابه', async () => {
      const res = await auth(
        request(app).get(`/api/plan-progress/meetings/${fx.student.id}`),
        fx.student
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data.meetings).toHaveLength(20);
    });

    /**
     * **وموضعُ النصف يبلغ البطاقة.**
     *
     * وهذه البطاقةُ تُنتقى حقولُها بيد (`cardSide`)، فما لم يُكتب فيها
     * لا يصل وإن كان في الوثيقة. وهي أقربُ شاشةٍ إلى الشيخ في الدرس:
     * منها يقرأ المقرَّرَ وهو يُسجّل الحضور. فبلا الأنصاف يقرأ «الصفحة
     * ٣٤٢» لطالبٍ مقرَّرُه نصفُها، ويقرؤها مرّتين متطابقتين في لقاءين
     * — والهاتفُ يبني المدى من هذه الأرقام لا يقرؤه من الخادم.
     *
     * ويُشهَد على **صفرِ** الأعلى خاصّةً: `||` يُسقطه إلى `null` فيصير
     * النصفُ الأوّلُ بلا وسمٍ والثاني موسوماً، فيُقرأ المدى «الصفحات
     * ٣٤٢-٣٤٢ (الأسفل)» — وهو أسوأُ من إسقاطهما جميعاً.
     */
    it('وبطاقةُ اللقاء تحمل موضعَ النصف — والأعلى صفرٌ لا يسقط', async () => {
      const term = await makeTermPlan();
      // ثلاثُ صفحاتٍ على عشرين لقاءً: تفيض اللقاءاتُ فتُقسَم أنصافاً
      const halfPlan = (await makeCirclePlan(term._id, {
        tracks: {
          memorize: {
            enabled: true,
            mode: 'quantity',
            amount: 3,
            amountUnit: 'page',
            unit: 'page',
            from: 342,
            splitBy: 'half',
            startFrom: 'plan'
          },
          review: { enabled: false }
        }
      })).body.data._id;
      await auth(request(app).post('/api/plan-progress/assign'), fx.teacher)
        .send({ planId: halfPlan, studentIds: [fx.student.id] });

      const res = await auth(
        request(app).get(`/api/plan-progress/meetings/${fx.student.id}`),
        fx.teacher
      );
      expect(res.statusCode).toBe(200);

      const sides = res.body.data.meetings
        .map((m) => m.memorize)
        .filter((s) => s && Number(s.pages) > 0);
      expect(sides.length).toBeGreaterThan(0);

      // أعلى الصفحة صفرٌ صريح لا `null`
      expect(sides[0].fromHalf).toBe(0);
      expect(sides[0].toHalf).toBe(0);
      expect(sides[1].fromHalf).toBe(1);
      // ولا يُقرأ النصفان لقاءين متطابقين
      expect(sides[0].fromPage).toBe(sides[1].fromPage);
      expect(sides[0].toHalf).not.toBe(sides[1].toHalf);
    });
  });

  describe('إعادة التوزيع بمضيّ الجلسات', () => {
    let planId;

    const mark = (status, extra = {}) => auth(
      request(app).post('/api/attendance'), fx.teacher
    ).send({
      groupId,
      date: extra.date || '2026-09-01',
      records: [{
        studentId: fx.student.id,
        status,
        memorization: extra.memorization,
        review: extra.review
      }]
    });

    const items = async (track) => {
      const doc = await PlanProgress.findOne({
        student: fx.student.id, track
      }).lean();
      return doc.items;
    };

    beforeEach(async () => {
      const term = await makeTermPlan();
      planId = (await makeCirclePlan(term._id, {
        term: { totalMeetings: 5 },
        tracks: {
          memorize: {
            enabled: true, mode: 'quantity', amount: 20,
            amountUnit: 'page', unit: 'page', from: 1, startFrom: 'plan'
          },
          review: {
            enabled: true, mode: 'quantity', amount: 20,
            amountUnit: 'page', unit: 'page', from: 1, startFrom: 'plan'
          }
        }
      })).body.data._id;
      await auth(request(app).post('/api/plan-progress/assign'), fx.teacher)
        .send({ planId, groupId });
    });

    it('تبدأ بأربع صفحاتٍ في كل لقاءٍ من خمسة', async () => {
      expect((await items('memorize')).map((i) => i.pages))
        .toEqual([4, 4, 4, 4, 4]);
    });

    it('الغياب يرفع نصيبَ ما بقي ولا يمدّ الفصل', async () => {
      const res = await mark('absent');
      expect(res.statusCode).toBe(200);

      const after = await items('memorize');
      expect(after).toHaveLength(5);
      expect(after[0].status).toBe('absent');
      // عشرون صفحةً على أربعة لقاءات ← خمسٌ في كلٍّ
      expect(after.slice(1).map((i) => i.pages)).toEqual([5, 5, 5, 5]);
      expect(after[4].toPage).toBe(20);
    });

    it('من سمّع الحفظ ولم يسمّع المراجعة: مسارُه المتعثّر وحده يُعاد', async () => {
      await mark('present', {
        memorization: { amount: 'الصفحات ١-٤', grade: 95 }
      });

      const memorize = await items('memorize');
      const review = await items('review');

      expect(memorize[0].status).toBe('done');
      expect(memorize.slice(1).map((i) => i.pages)).toEqual([4, 4, 4, 4]);

      expect(review[0].status).toBe('absent');
      expect(review.slice(1).map((i) => i.pages)).toEqual([5, 5, 5, 5]);
    });

    it('تصحيحُ حضورِ يومٍ لا يدفع الجدولَ خطوةً ثانية', async () => {
      await mark('absent');
      await mark('present', {
        memorization: { amount: 'الصفحات ١-٤', grade: 90 },
        review: { amount: 'الصفحات ١-٤', grade: 90 }
      });

      const after = await items('memorize');
      // اللقاء الأول هو الذي صُحّح، والثاني ما زال معلَّقاً
      expect(after[0].status).toBe('done');
      expect(after[1].status).toBe('pending');
      expect(after.filter((i) => i.status !== 'pending')).toHaveLength(1);
    });

    it('يُعلَّم لقاءُ اليوم بيومه فيُقرأ في بطاقته', async () => {
      await mark('present', {
        memorization: { amount: 'الصفحات ١-٤', grade: 90 }
      });
      const after = await items('memorize');
      expect(after[0].sessionDate).toBeTruthy();
    });

    it('العلامةُ تصل بطاقةَ اللقاء لا سجلَّ الحضور وحده', async () => {
      await mark('present', {
        memorization: { amount: 'الصفحات ١-٤', grade: 92.5 }
      });

      const after = await items('memorize');
      expect(after[0].score).toBe(92.5);

      // ومن غاب لا علامة له
      const review = await items('review');
      expect(review[0].score).toBeNull();
    });

    it('وتصلها العلامةُ المحتسَبة من عدد الأخطاء', async () => {
      await mark('present', {
        memorization: { amount: 'الصفحات ١-٤', errors: { open: 1 } }
      });

      const after = await items('memorize');
      expect(after[0].status).toBe('done');
      expect(typeof after[0].score).toBe('number');
      expect(after[0].score).toBeLessThan(100);
    });
  });

  describe('كشف الحضور يُعبَّأ من الخطة', () => {
    beforeEach(async () => {
      const term = await makeTermPlan();
      const planId = (await makeCirclePlan(term._id)).body.data._id;
      await auth(request(app).post('/api/plan-progress/assign'), fx.teacher)
        .send({ planId, groupId });
    });

    it('يحمل مقرّرَ اليوم وواجبَ ما بعده لكل طالب', async () => {
      const res = await auth(
        request(app).get(`/api/attendance/sheet?groupId=${groupId}`),
        fx.teacher
      );

      expect(res.statusCode).toBe(200);
      const row = res.body.data.students
        .find((s) => s.student._id === fx.student.id);
      // **ومعه اسمُ السورة.** كان المقدارُ «الصفحات ١-٢» وحدها، فيفتح
      // الشيخُ الكشفَ ليُسجّل ولا يعرف ما يُسمَّع حتى يفتح المصحف —
      // وبطاقةُ اللقاء تقولها كاملةً منذ اليوم الأول، فاختلف الوصفان
      // على الشيء الواحد.
      expect(row.plan.memorize.due.label).toBe('الصفحات 1-2 — الفاتحة، البقرة');
      expect(row.plan.memorize.due.surahs).toBe('الفاتحة، البقرة');
      expect(row.plan.memorize.next.label).toBe('الصفحة 3 — البقرة');
      expect(row.plan.review.due).toBeTruthy();
    });
  });

  describe('مؤشرات الأداء', () => {
    let termId;
    let circleId;

    beforeEach(async () => {
      const term = await makeTermPlan();
      termId = term._id;
      circleId = (await makeCirclePlan(termId, {
        term: { totalMeetings: 5 },
        tracks: {
          memorize: {
            enabled: true, mode: 'quantity', amount: 20,
            amountUnit: 'page', unit: 'page', from: 1, startFrom: 'plan'
          },
          review: { enabled: false }
        }
      })).body.data._id;
      await auth(request(app).post('/api/plan-progress/assign'), fx.teacher)
        .send({ planId: circleId, groupId });
    });

    it('تقيس ما غُطّي من المقرّر وما عُقد من اللقاءات', async () => {
      await auth(request(app).post('/api/attendance'), fx.teacher).send({
        groupId,
        date: '2026-09-01',
        records: [{
          studentId: fx.student.id,
          status: 'present',
          memorization: { amount: 'الصفحات ١-٤', grade: 90 }
        }]
      });

      const res = await auth(
        request(app).get(`/api/study-plans/${circleId}/kpis`), fx.teacher
      );

      expect(res.statusCode).toBe(200);
      const { tracks, students } = res.body.data;
      expect(students).toBe(1);
      expect(tracks.memorize.targetPages).toBe(20);
      expect(tracks.memorize.coveredPages).toBe(4);
      expect(tracks.memorize.coveredPercent).toBe(20);
      expect(tracks.memorize.meetings.done).toBe(1);
      expect(tracks.memorize.meetings.total).toBe(5);
    });

    it('خطةُ الدار تُقاس بخطط حلقاتها المشتقّة منها', async () => {
      const res = await auth(
        request(app).get(`/api/study-plans/${termId}/kpis`), fx.owner
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data.derivedPlans).toBe(1);
      expect(res.body.data.students).toBe(1);
      expect(res.body.data.goals.memorizeParts).toBe(200);
      expect(res.body.data.goals.note).toBe('تخريج دفعة جديدة من الحفظة');
    });

    it('لا يقرؤها شيخٌ لغير حلقته', async () => {
      const res = await auth(
        request(app).get(`/api/study-plans/${termId}/kpis`), fx.teacher
      );
      expect(res.statusCode).toBe(403);
    });
  });

  describe('تعديل حدود الجدول الكمّي', () => {
    let progressId;

    beforeEach(async () => {
      const term = await makeTermPlan();
      const planId = (await makeCirclePlan(term._id, {
        term: { totalMeetings: 5 },
        tracks: {
          memorize: {
            enabled: true, mode: 'quantity', amount: 20,
            amountUnit: 'page', unit: 'page', from: 1, startFrom: 'plan'
          },
          review: { enabled: false }
        }
      })).body.data._id;
      await auth(request(app).post('/api/plan-progress/assign'), fx.teacher)
        .send({ planId, groupId });
      const doc = await PlanProgress.findOne({ student: fx.student.id });
      progressId = doc._id.toString();
    });

    it('رفعُ عدد اللقاءات يُنقص نصيبَ كلٍّ منها', async () => {
      const res = await auth(
        request(app).post(`/api/plan-progress/${progressId}/regenerate`),
        fx.teacher
      ).send({ meetings: 10 });

      expect(res.statusCode).toBe(200);
      const doc = await PlanProgress.findById(progressId).lean();
      expect(doc.items).toHaveLength(10);
      expect(doc.items.every((i) => i.pages === 2)).toBe(true);
    });

    it('لا يُنقَص العدد دون ما انعقد من لقاءات', async () => {
      for (const date of ['2026-09-01', '2026-09-03']) {
        await auth(request(app).post('/api/attendance'), fx.teacher).send({
          groupId,
          date,
          records: [{
            studentId: fx.student.id,
            status: 'present',
            memorization: { amount: 'صفحات', grade: 90 }
          }]
        });
      }

      const res = await auth(
        request(app).post(`/api/plan-progress/${progressId}/regenerate`),
        fx.teacher
      ).send({ meetings: 1 });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('انعقدت');
    });

    it('رفعُ الكمية يُوزَّع على ما بقي من لقاءات', async () => {
      const res = await auth(
        request(app).post(`/api/plan-progress/${progressId}/regenerate`),
        fx.teacher
      ).send({ amount: 40, amountUnit: 'page' });

      expect(res.statusCode).toBe(200);
      const doc = await PlanProgress.findById(progressId).lean();
      expect(doc.config.lastPage).toBe(40);
      expect(doc.items.map((i) => i.pages)).toEqual([8, 8, 8, 8, 8]);
    });
  });

  /**
   * الخطة الفردية — **وكانت تُكتب ولا تعمل.**
   *
   * `listPlans` لم تكن تُرجع نطاقَ الطالب البتّة، فلا سبيل إلى فتح خطته
   * في محرّر المسارات. وبلا مسارٍ مُفعَّل لا يُولَّد جدول، فيردّ الإسنادُ
   * «لا مسار مُفعَّل في هذه الخطة». أي أنّ الطبقة العليا في الأولوية
   * كانت أعجزَ الثلاث.
   */
  describe('الخطة الفردية', () => {
    const makeStudentPlan = (who = fx.teacher, over = {}) =>
      auth(request(app).post('/api/study-plans'), who).send({
        title: 'خطة أمجد',
        period: 'term',
        scope: 'student',
        student: fx.student.id,
        startDate: START,
        endDate: END,
        term: { totalMeetings: 5 },
        tracks: {
          memorize: {
            enabled: true,
            mode: 'quantity',
            amount: 10,
            amountUnit: 'page',
            unit: 'page',
            from: 100,
            startFrom: 'plan'
          },
          review: { enabled: false }
        },
        ...over
      });

    it('تُسرَد بنطاقها فتُفتح للتعديل', async () => {
      const created = await makeStudentPlan();
      expect(created.statusCode).toBe(201);

      const res = await auth(
        request(app).get(
          `/api/study-plans?scope=student&student=${fx.student.id}`
        ),
        fx.teacher
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
      // ومساراتُها معها: بها وحدها يُفتح المحرّر على ما كُتب
      expect(res.body.data[0].tracks.memorize.from).toBe(100);
      expect(res.body.data[0].tracks.memorize.enabled).toBe(true);
    });

    it('ولا تُسرَد بلا طالبٍ مُحدَّد', async () => {
      const res = await auth(
        request(app).get('/api/study-plans?scope=student'), fx.teacher
      );
      expect(res.statusCode).toBe(400);
    });

    /**
     * **وتُولَّد جدولاً ساعةَ تُحفَظ — ولا تنتظر إسناداً.**
     *
     * وكان هذا الشاهدُ يُسنِدها بيده ثمّ يفحص الجدول، فيمرّ وفي التطبيق
     * **لا بابَ إلى ذلك الإسناد أصلاً**: شاشةُ الخطط لا تعرض فرديّةَ
     * طالبٍ بعينه، وبطاقتُها في سجلّ الطالب فيها التعديلُ والحذف لا غير.
     * فكانت تُكتب بلا جدول، ويُملي كشفُ الحضور خطةَ الحلقة مكانَها.
     */
    it('وتُولَّد جدولاً ساعةَ تُحفَظ — وهو ما لم يكن يقع', async () => {
      const created = await makeStudentPlan();
      expect(created.statusCode).toBe(201);
      expect(created.body.scheduled).toBe(1);

      const doc = await PlanProgress.findOne({
        plan: created.body.data._id, student: fx.student.id
      }).lean();
      expect(doc.config.firstPage).toBe(100);
      expect(doc.items).toHaveLength(5);
    });

    /** وإسنادُها بعد ذلك لا يدهس جدولَها: فيه ما مضى من تسميعٍ وعلامات */
    it('وإسنادُها بعده لا يُعيد التوليد', async () => {
      const created = await makeStudentPlan();
      const res = await auth(
        request(app).post('/api/plan-progress/assign'), fx.teacher
      ).send({ planId: created.body.data._id, studentIds: [fx.student.id] });

      expect(res.statusCode).toBe(201);
      expect(res.body.data.created).toBe(0);
      expect(res.body.data.skipped.some(
        (x) => x.reason === 'له جدولٌ أصلاً'
      )).toBe(true);
    });
  });
});
