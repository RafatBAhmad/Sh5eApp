const request = require('supertest');

// يُستبدَل المزوّد قبل تحميل الخادم: لا يُتّصل بأحدٍ في الاختبارات،
// ويُحصى ما كان سيُتّصل به
jest.mock('../src/services/voiceCall', () => {
  const actual = jest.requireActual('../src/services/voiceCall');
  return {
    ...actual,
    isConfigured: jest.fn(() => true),
    placeWakeCall: jest.fn(async () => ({ sid: 'CA-test' }))
  };
});

const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const WakeCall = require('../src/models/WakeCall');
const User = require('../src/models/User');
const voice = require('../src/services/voiceCall');
const {
  startDueAlarms,
  runPendingCalls,
  localNow
} = require('../src/jobs/wakeCallJob');

/**
 * منبّه الصلاة بالاتصال.
 *
 * وأخطرُ ما فيه شيئان: أن يرنّ في غير وقته (فارقُ التوقيت)، وأن يسكت
 * عمّن لم يستيقظ. وكلاهما لا يظهر في تجربةٍ واحدة — فيُختبَران هنا.
 */
describe('منبّه الصلاة بالاتصال', () => {
  let fx;
  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const giveAccess = (id) =>
    User.findByIdAndUpdate(id, { ai: { creditSeconds: 3600 } });

  const schedule = (who, over = {}) =>
    auth(request(app).post('/api/ai/wake-calls'), who).send({
      phoneNumber: '+970590000009',
      prayer: 'fajr',
      time: '04:30',
      utcOffsetMinutes: 180,
      retryMinutes: 10,
      retryEveryMinutes: 2,
      ...over
    });

  beforeEach(async () => {
    fx = await createInstituteFixture();
    voice.placeWakeCall.mockClear();
    voice.isConfigured.mockReturnValue(true);
  });

  describe('الجدولة', () => {
    it('لا تُقبل بلا اشتراكٍ ولا رصيد', async () => {
      const res = await schedule(fx.student);
      expect(res.statusCode).toBe(402);
    });

    it('وتُقبل من صاحب الرصيد', async () => {
      await giveAccess(fx.student.id);
      const res = await schedule(fx.student);

      expect(res.statusCode).toBe(201);
      expect(res.body.data.time).toBe('04:30');
      expect(res.body.data.retryMinutes).toBe(10);
    });

    it('والإلحاحُ لا ينزل عن عشر دقائق', async () => {
      await giveAccess(fx.student.id);
      const res = await schedule(fx.student, { retryMinutes: 3 });
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('١٠');
    });

    it('ورقمٌ بغير الصيغة الدولية يُردّ', async () => {
      await giveAccess(fx.student.id);
      const res = await schedule(fx.student, { phoneNumber: '0590000009' });
      expect(res.statusCode).toBe(400);
    });

    it('ووقتٌ غير صحيح يُردّ', async () => {
      await giveAccess(fx.student.id);
      const res = await schedule(fx.student, { time: '25:99' });
      expect(res.statusCode).toBe(400);
    });

    it('ولا يتجاوز الحدَّ ولو جُدولت المنبّهات معاً', async () => {
      await giveAccess(fx.student.id);
      // عشرةٌ حدُّه، فتُطلَق اثنتا عشرة دفعةً واحدة
      const results = await Promise.all(
        Array.from({ length: 12 }, (_, n) =>
          schedule(fx.student, { time: `0${n % 8}:15` }))
      );

      const created = results.filter((r) => r.statusCode === 201).length;
      expect(created).toBeLessThanOrEqual(10);
      expect(await WakeCall.countDocuments({ user: fx.student.id }))
        .toBeLessThanOrEqual(10);
    });
  });

  /**
   * **الحسابُ التلقائي** — وهو ما طُلب: «ينبّهني على العصر، هو يعرف متى
   * العصر، لا أنا أعطيه الوقت».
   */
  describe('حساب وقت الصلاة من الموقع', () => {
    // رام الله — والعصرُ فيها يوم ٢٤ كانون الأول ١٤:٢٣ بتوقيتها (+٢)
    const inRamallah = (over = {}) => ({
      mode: 'prayer',
      prayer: 'asr',
      latitude: 31.9038,
      longitude: 35.2034,
      cityLabel: 'رام الله، فلسطين',
      utcOffsetMinutes: 120,
      ...over
    });

    it('تُقبل الجدولةُ بلا ساعةٍ يكتبها بيده', async () => {
      await giveAccess(fx.student.id);
      const res = await auth(request(app).post('/api/ai/wake-calls'), fx.student)
        .send({ phoneNumber: '+970590000009', ...inRamallah() });

      expect(res.statusCode).toBe(201);
      expect(res.body.data.mode).toBe('prayer');
      // وتُرسَل ساعةُ اليوم محسوبةً — الحسابُ الذي يُطلِق هو الذي يُعرَض
      expect(res.body.data.todayTime).toMatch(/^\d{2}:\d{2}$/);
    });

    it('ويرنّ حين يحين العصرُ عنده لا حين تبلغ ساعةٌ مكتوبة', async () => {
      await giveAccess(fx.student.id);
      await schedule(fx.student, inRamallah());

      // ١٤:٢٣ عنده (+٢) = ١٢:٢٣ بتوقيت UTC، يوم ٢٤ كانون الأول ٢٠٢٦
      expect((await startDueAlarms(new Date('2026-12-24T11:00:00Z'))).started)
        .toBe(0);
      expect((await startDueAlarms(new Date('2026-12-24T12:23:00Z'))).started)
        .toBe(1);
    });

    /**
     * وهذا هو مقصودُ الميزة كلِّها: أن يختلف الوقتُ باختلاف اليوم من غير
     * أن يمسّ صاحبُه شيئاً.
     */
    it('ويتبدّل وقتُه بتبدّل اليوم بلا تعديلٍ منه', async () => {
      await giveAccess(fx.student.id);
      await schedule(fx.student, inRamallah());

      // عصرُ الحادي والعشرين من حزيران عنده (+٣) = ١٥:٤٥ تقريباً
      expect((await startDueAlarms(new Date('2026-12-24T12:23:00Z'))).started)
        .toBe(1);
      await WakeCall.updateOne(
        { user: fx.student.id },
        { $set: { 'current.day': null, utcOffsetMinutes: 180 } }
      );
      // ولا يرنّ في حزيران على وقت كانون الأول
      expect((await startDueAlarms(new Date('2026-06-21T12:23:00Z'))).started)
        .toBe(0);
    });

    it('والإزاحةُ تُقدّمه عن الأذان ليتوضّأ', async () => {
      await giveAccess(fx.student.id);
      await schedule(fx.student, inRamallah({ prayer: 'fajr', offsetMinutes: -15 }));

      // فجرُ رام الله ٠٥:٠٩ عنده، وقبله بربع ساعةٍ ٠٤:٥٤ = ٠٢:٥٤ UTC
      expect((await startDueAlarms(new Date('2026-12-24T03:09:00Z'))).started)
        .toBe(0);
      expect((await startDueAlarms(new Date('2026-12-24T02:54:00Z'))).started)
        .toBe(1);
    });

    it('ومنبّهٌ محسوبٌ بلا موقعٍ يُردّ عند الجدولة لا يوم الفجر', async () => {
      await giveAccess(fx.student.id);
      const res = await auth(request(app).post('/api/ai/wake-calls'), fx.student)
        .send({
          phoneNumber: '+970590000009',
          mode: 'prayer',
          prayer: 'asr',
          utcOffsetMinutes: 120
        });
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('مدينتك');
    });

    it('و«تذكير» لا وقتَ لها يُحسب فتُردّ', async () => {
      await giveAccess(fx.student.id);
      const res = await auth(request(app).post('/api/ai/wake-calls'), fx.student)
        .send({ phoneNumber: '+970590000009', ...inRamallah({ prayer: 'custom' }) });
      expect(res.statusCode).toBe(400);
    });

    it('ولا يُحسب وقتُ منبّهٍ بساعةٍ مكتوبة ولو كان له موقع', async () => {
      await giveAccess(fx.student.id);
      await schedule(fx.student, {
        prayer: 'asr',
        time: '04:30',
        utcOffsetMinutes: 180,
        latitude: 31.9038,
        longitude: 35.2034
      });
      // ٤:٣٠ عنده كما كُتبت، لا عصرُ رام الله
      const res = await startDueAlarms(new Date('2026-12-24T01:30:00Z'));
      expect(res.started).toBe(1);
    });

    it('والمدنُ والطرائقُ تُجلَب من الخادم لا من التطبيق', async () => {
      const res = await auth(
        request(app).get('/api/ai/wake-calls/options'), fx.student
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.data.locations.length).toBeGreaterThan(20);
      expect(res.body.data.methods.map((m) => m.key)).toContain('jordan');
      expect(res.body.data.madhabs.map((m) => m.key)).toContain('hanafi');
    });
  });

  /**
   * **منبّهٌ لغرضٍ آخر** — ساعةٌ بيده واسمٌ يُقال في المكالمة.
   */
  describe('منبّهٌ بساعةٍ محدّدة لغرضٍ آخر', () => {
    it('يُسمّى باسمه ويُقال اسمُه في المكالمة', async () => {
      await giveAccess(fx.student.id);
      const res = await schedule(fx.student, {
        prayer: 'custom',
        time: '03:10',
        label: 'السحور'
      });
      expect(res.statusCode).toBe(201);
      expect(res.body.data.label).toBe('السحور');

      const xml = require('../src/services/voiceCall')
        .wakeTwiml({ prayer: 'custom', name: 'رأفت', label: 'السحور' });
      expect(xml).toContain('السحور');
    });

    it('واسمٌ فيه محرفُ XML يُهرَّب ولا يكسر المستند', async () => {
      const xml = require('../src/services/voiceCall')
        .wakeTwiml({ prayer: 'custom', label: 'الوِرد & الدعاء' });
      expect(xml).toContain('&amp;');
      expect(xml).not.toContain('د & ا');
    });
  });

  describe('الملكية', () => {
    let alarmId;

    beforeEach(async () => {
      await giveAccess(fx.student.id);
      alarmId = (await schedule(fx.student)).body.data._id;
    });

    it('تُقرأ المنبّهاتُ بلا حارس الاشتراك — من انقضى اشتراكه يُطفئها', async () => {
      await User.findByIdAndUpdate(fx.student.id, { ai: { creditSeconds: 0 } });

      const list = await auth(
        request(app).get('/api/ai/wake-calls'), fx.student
      );
      expect(list.statusCode).toBe(200);
      expect(list.body.data.alarms).toHaveLength(1);

      const off = await auth(
        request(app).patch(`/api/ai/wake-calls/${alarmId}`), fx.student
      ).send({ isActive: false });
      expect(off.statusCode).toBe(200);
      expect(off.body.data.isActive).toBe(false);
    });

    it('ولا يمسّها غيرُ صاحبها', async () => {
      const other = await loginUser({
        phoneNumber: '+966500000031',
        name: 'ياسر منير كامل الغريب'
      });

      const patch = await auth(
        request(app).patch(`/api/ai/wake-calls/${alarmId}`), other
      ).send({ isActive: false });
      expect(patch.statusCode).toBe(404);

      const del = await auth(
        request(app).delete(`/api/ai/wake-calls/${alarmId}`), other
      );
      expect(del.statusCode).toBe(404);
    });
  });

  describe('الإطلاق في وقته هو لا وقت الخادم', () => {
    beforeEach(async () => {
      await giveAccess(fx.student.id);
      await schedule(fx.student);
    });

    it('يرنّ حين تبلغ ساعتُه هو', async () => {
      // ٤:٣٠ عنده = ١:٣٠ بتوقيت UTC حين يكون فارقُه +١٨٠
      const now = new Date('2026-09-06T01:30:00Z');
      expect(localNow(now, 180).minutes).toBe(4 * 60 + 30);

      const res = await startDueAlarms(now);
      expect(res.started).toBe(1);

      const alarm = await WakeCall.findOne({ user: fx.student.id }).lean();
      expect(alarm.current.day).toBe('2026-09-06');
      expect(alarm.current.calls).toBe(0);
    });

    it('ولا يرنّ حين تبلغ ساعةُ الخادم وحدها', async () => {
      // ٤:٣٠ بتوقيت UTC = ٧:٣٠ عنده — فات الوقت ولم يحن
      const res = await startDueAlarms(new Date('2026-09-06T04:30:00Z'));
      expect(res.started).toBe(0);
    });

    it('ولا يُطلَق مرّتين في يومٍ واحد', async () => {
      const now = new Date('2026-09-06T01:30:00Z');
      expect((await startDueAlarms(now)).started).toBe(1);
      expect((await startDueAlarms(now)).started).toBe(0);
    });

    it('ولا يرنّ في يومٍ ليس من أيامه', async () => {
      await WakeCall.updateOne(
        { user: fx.student.id },
        { $set: { days: ['monday'] } }
      );
      // ٦ أيلول ٢٠٢٦ أحد
      const res = await startDueAlarms(new Date('2026-09-06T01:30:00Z'));
      expect(res.started).toBe(0);
    });
  });

  describe('الإلحاح حتى يُجيب', () => {
    const fire = new Date('2026-09-06T01:30:00Z');

    beforeEach(async () => {
      await giveAccess(fx.student.id);
      await schedule(fx.student);
      await startDueAlarms(fire);
    });

    it('يتّصل أوّلَ مرّة ثم يؤجّل المحاولة التالية', async () => {
      const res = await runPendingCalls(fire);

      expect(res.called).toBe(1);
      expect(voice.placeWakeCall).toHaveBeenCalledTimes(1);

      const alarm = await WakeCall.findOne({ user: fx.student.id }).lean();
      expect(alarm.current.calls).toBe(1);
      // بعد دقيقتين لا الآن
      expect(new Date(alarm.current.nextAttemptAt).getTime())
        .toBe(fire.getTime() + 2 * 60000);
    });

    it('ولا يُعيد قبل حلول موعد المحاولة', async () => {
      await runPendingCalls(fire);
      voice.placeWakeCall.mockClear();

      const soon = new Date(fire.getTime() + 60000);
      expect((await runPendingCalls(soon)).called).toBe(0);
      expect(voice.placeWakeCall).not.toHaveBeenCalled();
    });

    it('ويُعيد بعد حلوله', async () => {
      await runPendingCalls(fire);
      const later = new Date(fire.getTime() + 2 * 60000);
      expect((await runPendingCalls(later)).called).toBe(1);
    });

    it('ويسكت حين يؤكّد استيقاظه', async () => {
      await runPendingCalls(fire);
      const alarm = await WakeCall.findOne({ user: fx.student.id });

      const res = await auth(
        request(app).post(`/api/ai/wake-calls/${alarm._id}/awake`), fx.student
      );
      expect(res.statusCode).toBe(200);

      voice.placeWakeCall.mockClear();
      const later = new Date(fire.getTime() + 4 * 60000);
      expect((await runPendingCalls(later)).called).toBe(0);
    });

    it('ويسكت بانقضاء المدّة ولو لم يُجب', async () => {
      const after = new Date(fire.getTime() + 11 * 60000);
      expect((await runPendingCalls(after)).called).toBe(0);
    });

    it('والردُّ وحده لا يُسكته — النائم يردّ ثم يعود', async () => {
      await runPendingCalls(fire);
      const alarm = await WakeCall.findOne({ user: fx.student.id });

      await request(app)
        .post(`/api/ai/wake-calls/${alarm._id}/status`)
        .send({ CallStatus: 'in-progress' });

      const after = await WakeCall.findById(alarm._id).lean();
      expect(after.current.answeredAt).toBeTruthy();
      expect(after.current.confirmedAt).toBeNull();

      // ولذلك يُعاد الاتصال
      const later = new Date(fire.getTime() + 2 * 60000);
      expect((await runPendingCalls(later)).called).toBe(1);
    });

    it('وضغطُ المفتاح يُسكته', async () => {
      await runPendingCalls(fire);
      const alarm = await WakeCall.findOne({ user: fx.student.id });

      const res = await request(app)
        .post(`/api/ai/wake-calls/${alarm._id}/confirm`)
        .send({ Digits: '1' });
      expect(res.statusCode).toBe(200);
      expect(res.text).toContain('تقبّل الله منك');

      const after = await WakeCall.findById(alarm._id).lean();
      expect(after.current.confirmedAt).toBeTruthy();

      const later = new Date(fire.getTime() + 2 * 60000);
      expect((await runPendingCalls(later)).called).toBe(0);
    });

    it('ومن سقط إذنُه في الأثناء لا يُتّصل به على حساب غيره', async () => {
      await User.findByIdAndUpdate(fx.student.id, { ai: { creditSeconds: 0 } });

      voice.placeWakeCall.mockClear();
      expect((await runPendingCalls(fire)).called).toBe(0);
      expect(voice.placeWakeCall).not.toHaveBeenCalled();

      const alarm = await WakeCall.findOne({ user: fx.student.id }).lean();
      expect(alarm.current.lastError).toBe('no_access');
      expect(alarm.current.nextAttemptAt).toBeNull();
    });

    it('ومكالمةٌ تعثّرت تُؤجَّل ولا تُنهي الإلحاح', async () => {
      voice.placeWakeCall.mockRejectedValueOnce(new Error('Twilio down'));

      await runPendingCalls(fire);
      const alarm = await WakeCall.findOne({ user: fx.student.id }).lean();
      expect(alarm.current.lastError).toContain('Twilio');
      expect(alarm.current.nextAttemptAt).toBeTruthy();

      // وتُعاد المحاولة في موعدها
      const later = new Date(fire.getTime() + 2 * 60000);
      expect((await runPendingCalls(later)).called).toBe(1);
    });
  });

  describe('التهيئة', () => {
    it('العنوانُ العامّ شرطٌ كالمفاتيح — بدونه لا تُعدّ الخدمةُ مهيّأة', () => {
      const actual = jest.requireActual('../src/services/voiceCall');
      const saved = { ...process.env };
      try {
        process.env.TWILIO_ACCOUNT_SID = 'AC-test';
        process.env.TWILIO_AUTH_TOKEN = 'token';
        process.env.TWILIO_VOICE_NUMBER = '+15550001111';
        delete process.env.API_PUBLIC_URL;
        delete process.env.PUBLIC_URL;
        // بلا عنوانٍ عامّ ترمي كلُّ مكالمة، فلو قيل «مهيّأ» لجدول
        // صاحبُه منبّهاً لا يرنّ أبداً ولا يدري لماذا
        expect(actual.isConfigured()).toBe(false);

        process.env.API_PUBLIC_URL = 'https://api.example.com';
        expect(actual.isConfigured()).toBe(true);
      } finally {
        process.env = saved;
      }
    });
  });

  describe('حين لا يتهيّأ الاتصال', () => {
    it('لا تُجرى مكالمات، وتُخبَر الشاشةُ لتُعطّل الميزة', async () => {
      voice.isConfigured.mockReturnValue(false);
      await giveAccess(fx.student.id);
      await schedule(fx.student);
      await startDueAlarms(new Date('2026-09-06T01:30:00Z'));

      const res = await runPendingCalls(new Date('2026-09-06T01:30:00Z'));
      expect(res.called).toBe(0);
      expect(voice.placeWakeCall).not.toHaveBeenCalled();

      const list = await auth(
        request(app).get('/api/ai/wake-calls'), fx.student
      );
      expect(list.body.data.voiceReady).toBe(false);
    });
  });
});
