const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const SessionExcuse = require('../src/models/SessionExcuse');
const SessionCancellation = require('../src/models/SessionCancellation');
const Notification = require('../src/models/Notification');
const Recitation = require('../src/models/Recitation');
const User = require('../src/models/User');
const {
  runReminderCycle,
  runDayBeforeCycle
} = require('../src/jobs/sessionReminderJob');
const { zonedNow, zonedDayStart } = require('../src/utils/zonedTime');
const Institute = require('../src/models/Institute');

/**
 * ردُّ الطرفين على تذكير اللقاء: الشيخ يؤجّل أو يُلغي، والطالب يعتذر.
 *
 * كان التذكير خبراً لا يُردّ عليه: من عَلِم أنه لن يحضر لم يجد في
 * التطبيق ما يُخبر به، ومن تأخّر من المشايخ لم يكن أمامه إلا إلغاء
 * اللقاء كلِّه.
 */
describe('الاعتذار عن اللقاء وتأجيله', () => {
  let fx;
  let groupId;
  let parent;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);
  const settle = () => new Promise((r) => setTimeout(r, 60));

  // غداً تقويمياً — الاعتذار عمّا مضى مردود
  const tomorrow = () => {
    const d = new Date();
    return new Date(Date.UTC(
      d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  };
  const tomorrowISO = () => tomorrow().toISOString().slice(0, 10);

  const excuse = (who, body) =>
    auth(request(app).post('/api/attendance/excuse'), who).send({
      groupId,
      date: tomorrowISO(),
      ...body
    });

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await auth(request(app).post('/api/groups'), fx.owner).send({
      name: 'حلقة الضحى',
      teacherId: fx.teacher.id
    });
    groupId = g.body.data._id;

    await auth(request(app).post(`/api/groups/${groupId}/students`), fx.owner)
      .send({ studentIds: [fx.student.id] });

    parent = await loginUser({
      phoneNumber: '+966500000066',
      name: 'والد محمد أديب عثمان'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${parent.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
    await User.findByIdAndUpdate(fx.student.id, { parentId: parent.user.id });
  });

  describe('اعتذار الطالب', () => {
    it('يُسجَّل ويصل الشيخَ إشعارُه', async () => {
      const res = await excuse(fx.student, { reason: 'sick' });
      expect(res.statusCode).toBe(200);

      const doc = await SessionExcuse.findOne({ student: fx.student.id });
      expect(doc.reason).toBe('sick');
      expect(doc.submittedBy.toString()).toBe(fx.student.id);

      await settle();
      const note = await Notification.findOne({
        recipient: fx.teacher.id,
        type: 'attendance_alert'
      }).lean();
      expect(note).toBeTruthy();
      expect(note.message).toContain('مرض');
    });

    it('لا يُغيّر حضوره — الدفتر بيد الشيخ', async () => {
      await excuse(fx.student, { reason: 'occasion' });
      const sheet = await auth(
        request(app).get(`/api/attendance/sheet?groupId=${groupId}&date=${tomorrowISO()}`),
        fx.teacher
      );
      const row = sheet.body.data.students
        .find((s) => s.student._id === fx.student.id);
      expect(row.status).toBeNull();
      // لكنه يراه في الكشف نفسه فيقرّر عليه
      expect(row.excuse.reason).toBe('occasion');
      expect(row.excuse.reasonLabel).toBe('مناسبة');
    });

    it('إعادة الإرسال تُحدِّث السبب ولا تُنشئ ثانياً', async () => {
      await excuse(fx.student, { reason: 'sick' });
      const again = await excuse(fx.student, { reason: 'travel' });
      expect(again.statusCode).toBe(200);

      const all = await SessionExcuse.find({ student: fx.student.id });
      expect(all).toHaveLength(1);
      expect(all[0].reason).toBe('travel');
    });

    it('«سبب آخر» بلا تفصيل مردود', async () => {
      const res = await excuse(fx.student, { reason: 'other' });
      expect(res.statusCode).toBe(400);
    });

    it('«سبب آخر» بتفصيله مقبول', async () => {
      const res = await excuse(fx.student, {
        reason: 'other',
        note: 'عندي امتحان في المدرسة'
      });
      expect(res.statusCode).toBe(200);
      expect((await SessionExcuse.findOne({})).note).toContain('امتحان');
    });

    it('لا يُعتذر عن لقاءٍ مضى', async () => {
      const res = await auth(request(app).post('/api/attendance/excuse'), fx.student)
        .send({ groupId, date: '2020-01-01', reason: 'sick' });
      expect(res.statusCode).toBe(400);
    });

    it('سببٌ ليس من الأسباب مردود', async () => {
      const res = await excuse(fx.student, { reason: 'كسل' });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('من يعتذر عمّن', () => {
    it('وليُّ الأمر يعتذر عن ابنه', async () => {
      const res = await excuse(parent, {
        reason: 'sick',
        studentId: fx.student.id
      });
      expect(res.statusCode).toBe(200);
      const doc = await SessionExcuse.findOne({ student: fx.student.id });
      expect(doc.submittedBy.toString()).toBe(parent.user.id);
    });

    it('لا يعتذر أحدٌ عن غير ابنه', async () => {
      const stranger = await loginUser({
        phoneNumber: '+966500000067',
        name: 'خالد سعد ناصر الغريب'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${stranger.token}`)
        .send({ inviteCode: fx.institute.inviteCode });

      const res = await excuse(stranger, {
        reason: 'sick',
        studentId: fx.student.id
      });
      expect(res.statusCode).toBe(403);
    });

    it('المدير يعتذر عن أيّ طالب', async () => {
      const res = await excuse(fx.owner, {
        reason: 'travel',
        studentId: fx.student.id
      });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('كشف الاعتذارات', () => {
    it('يقرؤه شيخ الحلقة', async () => {
      await excuse(fx.student, { reason: 'sick' });
      const res = await auth(
        request(app).get(`/api/attendance/excuses?groupId=${groupId}&date=${tomorrowISO()}`),
        fx.teacher
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].reasonLabel).toBe('مرض');
      expect(res.body.data[0].student.name).toContain('محمد');
    });

    it('لا يقرؤه شيخُ حلقةٍ أخرى', async () => {
      const other = await loginUser({
        phoneNumber: '+966500000068',
        name: 'سالم فهد راشد المقرئ'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ inviteCode: fx.institute.inviteCode });
      await auth(request(app).put(`/api/users/${other.user.id}/role`), fx.owner)
        .send({ role: 'teacher' });

      const res = await auth(
        request(app).get(`/api/attendance/excuses?groupId=${groupId}&date=${tomorrowISO()}`),
        other
      );
      expect(res.statusCode).toBe(403);
    });

    it('لا يقرؤه الطالب', async () => {
      const res = await auth(
        request(app).get(`/api/attendance/excuses?groupId=${groupId}&date=${tomorrowISO()}`),
        fx.student
      );
      expect(res.statusCode).toBe(403);
    });
  });

  describe('تأجيل الشيخ للقاء', () => {
    const postpone = (body) =>
      auth(request(app).post(`/api/groups/${groupId}/cancel`), fx.teacher)
        .send({ date: tomorrowISO(), ...body });

    it('يُسجَّل بوقتٍ جديد لا إلغاءً', async () => {
      const res = await postpone({ postponedTo: '18:30' });
      expect(res.statusCode).toBe(201);
      const doc = await SessionCancellation.findOne({ group: groupId });
      expect(doc.postponedTo).toBe('18:30');
      await settle();
      const note = await Notification.findOne({ recipient: fx.student.id }).lean();
      expect(note.title).toContain('تأجيل');
      expect(note.message).toContain('18:30');
    });

    it('وقتٌ غير صحيح مردود', async () => {
      expect((await postpone({ postponedTo: '99:99' })).statusCode).toBe(400);
      expect((await postpone({ postponedTo: 'بعد المغرب' })).statusCode).toBe(400);
    });

    it('التأجيل يصير إلغاءً بقرارٍ ثانٍ', async () => {
      await postpone({ postponedTo: '18:30' });
      const res = await postpone({});
      expect(res.statusCode).toBe(201);
      const doc = await SessionCancellation.findOne({ group: groupId });
      expect(doc.postponedTo).toBeNull();
      expect(await SessionCancellation.countDocuments({ group: groupId })).toBe(1);
    });

    it('إلغاءٌ بعد إلغاءٍ مردود', async () => {
      await postpone({});
      expect((await postpone({})).statusCode).toBe(409);
    });

    /**
     * **والنقلُ إلى يومٍ آخر — وهو ما كان ناقصاً.**
     *
     * كان التأجيل محبوساً في يومه: الشيخُ الذي يسافر يوماً لا يجد إلا
     * الإلغاء، فيضيع لقاءٌ كان يمكن أن يقع بعد يومين.
     */
    describe('النقل إلى يومٍ آخر', () => {
      const dayAfter = () => {
        const d = tomorrow();
        return new Date(d.getTime() + 2 * 86400000).toISOString().slice(0, 10);
      };

      it('يُسجَّل بيومه وساعته', async () => {
        const res = await postpone({
          postponedTo: '17:00',
          postponedDate: dayAfter()
        });
        expect(res.statusCode).toBe(201);
        const doc = await SessionCancellation.findOne({ group: groupId });
        expect(doc.postponedTo).toBe('17:00');
        expect(doc.postponedDate.toISOString().slice(0, 10)).toBe(dayAfter());

        await settle();
        const note = await Notification.findOne({
          recipient: fx.student.id
        }).lean();
        expect(note.title).toContain('نقل');
        expect(note.message).toContain(dayAfter());
      });

      it('والنقلُ إلى اليوم نفسِه تأجيلُ ساعةٍ لا نقل', async () => {
        await postpone({ postponedTo: '17:00', postponedDate: tomorrowISO() });
        const doc = await SessionCancellation.findOne({ group: groupId });
        expect(doc.postponedDate).toBeNull();
        expect(doc.postponedTo).toBe('17:00');
      });

      it('ولا يُنقَل إلى ما مضى', async () => {
        const res = await postpone({
          postponedTo: '17:00',
          postponedDate: '2020-01-01'
        });
        expect(res.statusCode).toBe(400);
      });

      it('ويومٌ بلا ساعةٍ يأخذ ساعةَ اللقاء الأصلي', async () => {
        // موعدُ الحلقة في يوم الغد — منه تُؤخَذ الساعة
        const z = zonedNow(tomorrow(), 'UTC');
        await auth(request(app).put(`/api/groups/${groupId}`), fx.owner).send({
          schedule: [
            { day: z.dayName, startTime: '16:15', endTime: '17:15' }
          ]
        });
        const res = await postpone({ postponedDate: dayAfter() });
        expect(res.statusCode).toBe(201);
        const doc = await SessionCancellation.findOne({ group: groupId });
        expect(doc.postponedTo).toBe('16:15');
      });
    });
  });

  describe('التذكير يتبع قرار اليوم', () => {
    // لحظةٌ مثبَّتة في وسط النهار — لا الساعةُ الحقيقية: الدورة تقرأ
    // اليومَ من `now`، فلو وقع التشغيل قرب منتصف الليل خرج الموعد إلى
    // الغد وسقط الاختبار لا لعطبٍ فيه
    const FIXED_NOW = () => new Date(2027, 2, 10, 10, 0, 0);

    /**
     * **ومواعيدُ الحلقة بساعة الدار لا بساعة الخادم.**
     *
     * وكان هذا الاختبار يكتبها بساعة الخادم فيوافق مصادفةً: الخادمُ
     * والدارُ على توقيتٍ واحد عنده. فلمّا صار الحسابُ بمنطقة الدار
     * (`settings.timezone`) لزم أن يُكتب بها.
     */
    const ZONE = 'Asia/Riyadh';
    const hhmm = (mins) =>
      `${String(Math.floor(mins / 60)).padStart(2, '0')}`
      + `:${String(mins % 60).padStart(2, '0')}`;
    const dayOf = (now) => zonedNow(now, ZONE).ymd;

    /**
     * **ومنطقةُ الدار تُثبَّت ههنا ولا تُترَك لافتراضها.**
     *
     * وكان هذا الاختبارُ يتّكئ على الافتراض: يكتب المواعيدَ بالرياض
     * لأنّها افتراضُ النموذج. فلمّا صار الافتراضُ `Asia/Hebron` —
     * وهو تبديلٌ لم يَمَسّ منطقَ التذكير بحرف — سقطت ثلاثةُ اختباراتٍ
     * بـ«أُرسل صفر»: الدارُ تحسب بالخليل والمواعيدُ مكتوبةٌ بالرياض،
     * وبينهما في آذار ساعة.
     *
     * **وهذا عينُ العطب الذي سقط فيه التطبيق**: قيمةٌ يُتَّكأ عليها
     * ولا تُكتَب، فإذا تبدّلت انزاح كلُّ ما بُني فوقها بلا سببٍ ظاهر.
     * فما يعتمد عليه الاختبارُ يُكتب فيه.
     */
    beforeEach(async () => {
      await Institute.updateOne(
        { _id: fx.institute._id },
        { $set: { 'settings.timezone': ZONE } }
      );
    });

    /** حلقةٌ موعدها بعد `minutes` من `now` في يوم `now` نفسه */
    const scheduleIn = async (now, minutes) => {
      const z = zonedNow(new Date(now.getTime() + minutes * 60000), ZONE);
      await auth(request(app).put(`/api/groups/${groupId}`), fx.owner).send({
        schedule: [
          { day: z.dayName, startTime: hhmm(z.minutes), endTime: '23:59' }
        ]
      });
    };

    it('يُرسَل قبل ساعةٍ من الموعد', async () => {
      const now = FIXED_NOW();
      await scheduleIn(now, 61);
      const sent = await runReminderCycle(now, [60], 5);
      expect(sent).toBeGreaterThan(0);

      const note = await Notification.findOne({
        recipient: fx.student.id,
        type: 'recitation_reminder'
      }).lean();
      expect(note.message).toContain('بعد ساعة');
    });

    it('لا يُرسَل للقاءٍ ملغى', async () => {
      const now = FIXED_NOW();
      await scheduleIn(now, 61);
      await auth(request(app).post(`/api/groups/${groupId}/cancel`), fx.teacher)
        .send({ date: dayOf(now) });
      await Notification.deleteMany({ type: 'recitation_reminder' });

      expect(await runReminderCycle(now, [60], 5)).toBe(0);
    });

    it('يتبع الوقت المؤجَّل لا الأصلي', async () => {
      const now = FIXED_NOW();
      // الموعد الأصلي بعد عشر دقائق، والمؤجَّل بعد إحدى وستين
      await scheduleIn(now, 10);
      const at = zonedNow(new Date(now.getTime() + 61 * 60000), ZONE);
      await auth(request(app).post(`/api/groups/${groupId}/cancel`), fx.teacher)
        .send({ date: dayOf(now), postponedTo: hhmm(at.minutes) });
      await Notification.deleteMany({ type: 'recitation_reminder' });

      // الموعد الأصلي لم يعد يُذكَّر به
      expect(await runReminderCycle(now, [10], 5)).toBe(0);
      // والجديد يُذكَّر به قبل ساعة
      expect(await runReminderCycle(now, [60], 5)).toBeGreaterThan(0);
      const note = await Notification.findOne({
        recipient: fx.student.id,
        type: 'recitation_reminder'
      }).lean();
      expect(note.message).toContain('مؤجَّل');
    });

    /**
     * ولقاءٌ نُقل إلى اليوم يُذكَّر به وإن لم يكن في جدول الحلقة.
     *
     * فالجدولُ الأسبوعيُّ لا يعرف عنه شيئاً: نُقل من الاثنين إلى
     * الأربعاء، ولا موعدَ للحلقة في الأربعاء. فلو لم يُسأل عن المنقول
     * صراحةً لم يُذكَّر به أحد — ولذهب اللقاءُ إلى لا أحد.
     */
    it('يُذكَّر بلقاءٍ نُقل إلى اليوم من يومٍ آخر', async () => {
      const now = FIXED_NOW();
      const z = zonedNow(new Date(now.getTime() + 61 * 60000), ZONE);

      // الحلقةُ لا موعدَ لها اليوم البتّة
      await auth(request(app).put(`/api/groups/${groupId}`), fx.owner).send({
        schedule: [{ day: 'friday', startTime: '09:00', endTime: '10:00' }]
      });
      expect(await runReminderCycle(now, [60], 5)).toBe(0);

      // فيُنقَل إليه لقاءٌ من يومٍ مضى
      await SessionCancellation.create({
        group: groupId,
        institute: fx.institute._id,
        date: new Date(zonedDayStart(now, ZONE).getTime() - 2 * 86400000),
        postponedTo: hhmm(z.minutes),
        postponedDate: zonedDayStart(now, ZONE),
        cancelledBy: fx.teacher.id
      });

      expect(await runReminderCycle(now, [60], 5)).toBeGreaterThan(0);
      const note = await Notification.findOne({
        recipient: fx.student.id,
        type: 'recitation_reminder'
      }).lean();
      expect(note.message).toContain('مُرحَّل');
    });

    /**
     * **وهذا موضعُ العطب الذي كان.**
     *
     * الدورةُ كانت تقرأ يومَ الخادم وساعتَه، ومواعيدُ الحلقة مكتوبةٌ
     * بساعة الدار. فتنزاح التذكيراتُ بمقدار فرق التوقيت: دارٌ على UTC+3
     * وخادمٌ على UTC يصل طلابَها «تبدأ حلقتك بعد ساعة (18:00)» في
     * الثامنة مساءً وقد انقضى اللقاء.
     *
     * ويُختبَر بمنطقتين متباعدتين للدار الواحدة والموعدُ واحد: يقع
     * التذكير في إحداهما ولا يقع في الأخرى.
     */
    it('يتبع منطقةَ الدار لا منطقةَ الخادم', async () => {
      const now = FIXED_NOW();

      // موعدٌ بعد إحدى وستين دقيقةً بحساب طوكيو
      const z = zonedNow(new Date(now.getTime() + 61 * 60000), 'Asia/Tokyo');
      await auth(request(app).put(`/api/groups/${groupId}`), fx.owner).send({
        schedule: [
          { day: z.dayName, startTime: hhmm(z.minutes), endTime: '23:59' }
        ]
      });

      // والدارُ على الرياض — فالموعدُ عندها ليس بعد ساعة
      await Institute.updateOne(
        { _id: fx.institute._id },
        { $set: { 'settings.timezone': 'Asia/Riyadh' } }
      );
      await Notification.deleteMany({ type: 'recitation_reminder' });
      expect(await runReminderCycle(now, [60], 5)).toBe(0);

      // فإذا صارت على طوكيو وقع التذكير — والموعدُ لم يتغيّر
      await Institute.updateOne(
        { _id: fx.institute._id },
        { $set: { 'settings.timezone': 'Asia/Tokyo' } }
      );
      await Notification.deleteMany({ type: 'recitation_reminder' });
      expect(await runReminderCycle(now, [60], 5)).toBeGreaterThan(0);

      await Institute.updateOne(
        { _id: fx.institute._id },
        { $set: { 'settings.timezone': 'Asia/Riyadh' } }
      );
    });
  });

  describe('تذكير التسميع قبل يوم', () => {
    let second;

    const book = async (extra = {}) => {
      const res = await auth(request(app).post('/api/recitations'), fx.owner).send({
        studentId: fx.student.id,
        teacherId: fx.teacher.id,
        parts: [{ partNumber: 30 }],
        scheduledDate: tomorrowISO(),
        scheduledTime: '10:00',
        ...extra
      });
      expect(res.statusCode).toBe(201);
      return res.body.data._id;
    };

    /** لحظةٌ من اليوم بعد ساعة الإرسال — الدورة لا ترسل قبلها */
    const atSendHour = () => {
      const d = new Date();
      d.setUTCHours(9, 0, 0, 0);
      return d;
    };

    beforeEach(async () => {
      const other = await loginUser({
        phoneNumber: '+966500000069',
        name: 'عمر ياسر حامد البديل'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ inviteCode: fx.institute.inviteCode });
      await auth(request(app).put(`/api/users/${other.user.id}/role`), fx.owner)
        .send({ role: 'teacher' });
      second = { ...other, id: other.user.id };
    });

    it('يصل الطالبَ ووليَّه والشيخَ والبديلَ والمدير', async () => {
      await book({ substituteId: second.id });
      await Notification.deleteMany({});

      const sent = await runDayBeforeCycle(atSendHour());
      expect(sent).toBeGreaterThan(0);

      const got = async (id) => Notification.exists({
        recipient: id,
        type: 'recitation_reminder'
      });
      expect(await got(fx.student.id)).toBeTruthy();
      expect(await got(parent.user.id)).toBeTruthy();
      expect(await got(fx.teacher.id)).toBeTruthy();
      expect(await got(second.id)).toBeTruthy();
      expect(await got(fx.owner.id)).toBeTruthy();
    });

    it('لا يتكرّر في دورةٍ ثانية', async () => {
      await book();
      await Notification.deleteMany({});
      const first = await runDayBeforeCycle(atSendHour());
      expect(first).toBeGreaterThan(0);
      expect(await runDayBeforeCycle(atSendHour())).toBe(0);
    });

    it('لا يُرسَل قبل ساعة الإرسال', async () => {
      await book();
      const early = new Date();
      early.setUTCHours(2, 0, 0, 0);
      expect(await runDayBeforeCycle(early)).toBe(0);
    });

    it('الملغى لا يُذكَّر به', async () => {
      const id = await book();
      await Recitation.findByIdAndUpdate(id, { status: 'cancelled' });
      await Notification.deleteMany({});
      expect(await runDayBeforeCycle(atSendHour())).toBe(0);
    });
  });
});
