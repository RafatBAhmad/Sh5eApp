const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const User = require('../src/models/User');

/**
 * بوابةُ «شيخي AI».
 *
 * وما يُختبر هنا يمسّ المال: من يُؤذَن له، وكم يُخصَم منه، وهل يُخصَم
 * مرّتين. والخصمُ ذرّيٌّ عمداً — جلستان متزامنتان تقرآن الرصيد نفسه
 * فتخصم كلٌّ منهما منه، فيُنفَق ضعفُ ما عنده.
 */
describe('شيخي AI — الاشتراك والرصيد', () => {
  let fx;
  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const setAi = (id, ai) => User.findByIdAndUpdate(id, { ai });

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  describe('الحالة', () => {
    it('من لا اشتراك له ولا رصيد يُخبَر بذلك', async () => {
      const res = await auth(request(app).get('/api/ai/status'), fx.student);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.allowed).toBe(false);
      expect(res.body.data.reason).toBe('no_access');
      expect(res.body.data.creditSeconds).toBe(0);
    });

    it('وصاحبُ الرصيد يراه بالدقائق كما بالثواني', async () => {
      await setAi(fx.student.id, { creditSeconds: 605 });

      const res = await auth(request(app).get('/api/ai/status'), fx.student);
      expect(res.body.data.allowed).toBe(true);
      expect(res.body.data.creditSeconds).toBe(605);
      expect(res.body.data.creditMinutes).toBe(10);
    });

    it('واشتراكٌ انقضت مدّتُه ليس اشتراكاً وإن بقيت حالتُه فعّالة', async () => {
      await setAi(fx.student.id, {
        subscription: { status: 'active', expiresAt: new Date(Date.now() - 1000) }
      });

      const res = await auth(request(app).get('/api/ai/status'), fx.student);
      expect(res.body.data.allowed).toBe(false);
      expect(res.body.data.subscribed).toBe(false);
      expect(res.body.data.reason).toBe('expired');
    });

    it('وتُقرأ بلا دار — الذكاء يخصّ الشخص لا الدار', async () => {
      const loner = await loginUser({
        phoneNumber: '+966500000021',
        name: 'خالد سعيد راشد المنفرد'
      });

      const res = await auth(request(app).get('/api/ai/status'), loner);
      expect(res.statusCode).toBe(200);
      expect(res.body.data.allowed).toBe(false);
    });
  });

  describe('الحارس', () => {
    it('يردّ ٤٠٢ لا ٤٠٣ — الدفعُ مطلوب لا الإذنُ ممنوع', async () => {
      const res = await auth(request(app).post('/api/ai/consume'), fx.student)
        .send({ seconds: 30 });

      expect(res.statusCode).toBe(402);
      expect(res.body.code).toBe('no_access');
    });

    it('ولا يمرّ إلا برمز دخول', async () => {
      const res = await request(app).get('/api/ai/status');
      expect(res.statusCode).toBe(401);
    });
  });

  describe('الخصم', () => {
    it('يُنقِص الرصيد بما استُهلك', async () => {
      await setAi(fx.student.id, { creditSeconds: 600 });

      const res = await auth(request(app).post('/api/ai/consume'), fx.student)
        .send({ seconds: 90 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.creditSeconds).toBe(510);
      expect(res.body.data.usedSeconds).toBe(90);
    });

    it('ولا يُنقِص من المشترك — اشتراكُه مدّةٌ لا عدد', async () => {
      await setAi(fx.student.id, {
        creditSeconds: 100,
        subscription: {
          status: 'active',
          expiresAt: new Date(Date.now() + 86400000)
        }
      });

      const res = await auth(request(app).post('/api/ai/consume'), fx.student)
        .send({ seconds: 300 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.creditSeconds).toBe(100);
      expect(res.body.data.usedSeconds).toBe(300);
    });

    it('ولا يُنفَق ما ليس في الرصيد', async () => {
      await setAi(fx.student.id, { creditSeconds: 60 });

      const res = await auth(request(app).post('/api/ai/consume'), fx.student)
        .send({ seconds: 120 });

      expect(res.statusCode).toBe(402);
      expect(res.body.code).toBe('insufficient');

      const after = await User.findById(fx.student.id).select('ai');
      expect(after.ai.creditSeconds).toBe(60);
    });

    it('وجلستان متزامنتان لا تُنفقان ضعفَ ما عنده', async () => {
      await setAi(fx.student.id, { creditSeconds: 100 });

      // ستّون ثانيةً مرّتين على رصيدِ مئة: تنجح واحدةٌ وتُردّ الأخرى
      const [a, b] = await Promise.all([
        auth(request(app).post('/api/ai/consume'), fx.student)
          .send({ seconds: 60 }),
        auth(request(app).post('/api/ai/consume'), fx.student)
          .send({ seconds: 60 })
      ]);

      const codes = [a.statusCode, b.statusCode].sort();
      expect(codes).toEqual([200, 402]);

      const after = await User.findById(fx.student.id).select('ai');
      expect(after.ai.creditSeconds).toBe(40);
      expect(after.ai.usedSeconds).toBe(60);
    });

    it('ومدّةٌ غير معقولة تُردّ', async () => {
      await setAi(fx.student.id, { creditSeconds: 100000 });

      for (const seconds of [0, -5, 999999]) {
        const res = await auth(request(app).post('/api/ai/consume'), fx.student)
          .send({ seconds });
        expect(res.statusCode).toBe(400);
      }
    });
  });

  describe('مقابلة التلاوة', () => {
    it('لا تُفتح إلا لمن له إذن', async () => {
      const res = await auth(
        request(app).post('/api/ai/check-recitation'), fx.student
      ).send({ expected: 'الحمد لله', actual: 'الحمد لله' });
      expect(res.statusCode).toBe(402);
    });

    it('وتردّ مواضعَ الخطأ لا عددَه', async () => {
      await setAi(fx.student.id, { creditSeconds: 600 });

      const res = await auth(
        request(app).post('/api/ai/check-recitation'), fx.student
      ).send({
        expected: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ',
        actual: 'الحمد لله العالمين'
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.missed).toHaveLength(1);
      expect(res.body.data.missed[0].expected).toBe('رَبِّ');
      expect(res.body.data.score).toBe(75);
    });

    it('ونصٌّ مطلوبٌ فارغ يُردّ', async () => {
      await setAi(fx.student.id, { creditSeconds: 600 });
      const res = await auth(
        request(app).post('/api/ai/check-recitation'), fx.student
      ).send({ actual: 'شيء' });
      expect(res.statusCode).toBe(400);
    });

    it('ونصٌّ يتجاوز حدَّ الكلمات يُردّ ٤٠٠ لا ٥٠٠', async () => {
      await setAi(fx.student.id, { creditSeconds: 600 });
      const res = await auth(
        request(app).post('/api/ai/check-recitation'), fx.student
      ).send({ expected: 'قل '.repeat(2600), actual: 'قل' });

      // ٤٠٠ لا ٥٠٠: هذا حدٌّ معلوم لا عطبٌ في الخادم، والفرقُ يُقرأ في
      // الشاشة — «سمّعْ مقطعاً أقصر» لا «حدث خطأ»
      expect(res.statusCode).toBe(400);
      expect(res.body.code).toBe('too_long');
    });
  });

  /**
   * الإذنُ والخصم في موضعهما الواحد.
   *
   * وهذه هي القطعةُ التي يستعملها البابان: HTTP والقناةُ الحيّة. فما
   * يُختبَر هنا يحرسهما معاً — وذاك سببُ جمعهما في ملفٍّ واحد.
   */
  describe('الإذن والخصم — `aiEntitlement`', () => {
    const { checkEntitlement, chargeSeconds, resolveActiveProfile } =
      require('../src/services/aiEntitlement');

    it('يأذن لصاحب الرصيد ويردّ من لا رصيدَ له بسببه', async () => {
      const empty = await checkEntitlement(fx.student.id);
      expect(empty.ok).toBe(false);
      expect(empty.code).toBe('no_access');

      await setAi(fx.student.id, { creditSeconds: 120 });
      const rich = await checkEntitlement(fx.student.id);
      expect(rich.ok).toBe(true);
      expect(rich.access.creditSeconds).toBe(120);
    });

    it('ويردّ الموقوفَ بـ`inactive` لا بـ`no_access`', async () => {
      await setAi(fx.student.id, { creditSeconds: 600 });
      await User.findByIdAndUpdate(fx.student.id, { isActive: false });

      const res = await checkEntitlement(fx.student.id);
      expect(res.ok).toBe(false);
      expect(res.code).toBe('inactive');
    });

    it('ومن انقضى اشتراكه يُعرَف انقضاؤه', async () => {
      await setAi(fx.student.id, {
        subscription: { status: 'active', expiresAt: new Date(Date.now() - 1000) }
      });
      const res = await checkEntitlement(fx.student.id);
      expect(res.code).toBe('expired');
    });

    it('والخصمُ يُنقص الرصيد ولا يُنزله تحت الصفر', async () => {
      await setAi(fx.student.id, { creditSeconds: 100 });

      const after = await chargeSeconds(fx.student.id, 30, false);
      expect(after.creditSeconds).toBe(70);

      // ما جاوز الرصيد يُفرّغه ولا يجعله ديناً بالسالب
      const drained = await chargeSeconds(fx.student.id, 500, false);
      expect(drained.creditSeconds).toBe(0);
      expect(drained.allowed).toBe(false);
      expect(drained.usedSeconds).toBe(530);
    });

    /**
     * الملفُّ النشط يُحاسَب لا مالكُ الحساب.
     *
     * ورصيدُ الذكاء يخصّ الوثيقة: لكلّ ملفٍّ فرعيٍّ رصيدُه. وكان الصوتُ
     * يأخذ المالكَ دائماً بينما يأخذ النصُّ الملفَّ النشط — فيُمنَع ابنٌ
     * له رصيد، ويَنقُص رصيدُ أبيه في جلسةٍ ليست له.
     */
    it('ويُحاسَب الملفُّ النشط لا مالكُ الحساب', async () => {
      const child = await User.create({
        name: 'ابن صاحب الحساب للتجربة',
        phoneNumber: '+966500000077',
        accountOwner: fx.owner.id,
        isActive: true
      });

      const resolved = await resolveActiveProfile(fx.owner.id, child._id);
      expect(String(resolved)).toBe(String(child._id));

      // ومن ادّعى ملفّاً ليس له عاد إلى نفسه — لا يُردّ ولا يُعطى
      const stranger = await resolveActiveProfile(fx.student.id, child._id);
      expect(String(stranger)).toBe(String(fx.student.id));

      // ومعرّفٌ فاسدٌ لا يرمي `CastError` بل يعود إلى صاحبه
      const broken = await resolveActiveProfile(fx.owner.id, 'ليس-معرّفاً');
      expect(String(broken)).toBe(String(fx.owner.id));
    });

    /**
     * ومن جُمّد حسابُه لا يدخل بملفٍّ فرعيٍّ بقي نشطاً.
     *
     * و`protect` تفحص حالَ المالك قبل أن تنظر في الملفّ أصلاً، وهذا
     * يوافقها. واليوم يُجمَّد الأبناءُ مع الأب في لوحة المطوّر فلا تقع
     * هذه الحال — ولكنّ الاتّكال على ذلك اتّكالٌ على أن كلّ طريقٍ
     * يُكتب غداً لتجميد حسابٍ سيتذكّر الأبناء.
     */
    /**
     * من أنفق آخرَ رصيده في تسميعٍ يرى نتيجته.
     *
     * والتسميعُ جلسةٌ صوتية مدفوعة تُحوّل التلاوةَ نصّاً، ثم مقابلةٌ
     * محلّية لا تُنفق على أحد. فمن نزل رصيدُه إلى الصفر بالتسوية
     * الأخيرة — وهو الاستعمالُ الطبيعيّ للرصيد لا الشاذّ — كان يُردّ
     * عن نتيجته بعد لحظةٍ من دفعه ثمنَها.
     */
    it('ومن نفد رصيدُه للتوّ يرى ثمرةَ ما دفع', async () => {
      await setAi(fx.student.id, {
        creditSeconds: 0,
        usedSeconds: 600,
        lastUsedAt: new Date()
      });

      // بلا مهلة: يُردّ — وهو الصواب لكلّ ما يُنفق من جديد
      const strict = await checkEntitlement(fx.student.id);
      expect(strict.ok).toBe(false);
      expect(strict.code).toBe('no_access');

      // وبمهلةٍ: يمرّ، ويُعلَّم أنه مرّ بها
      const lenient = await checkEntitlement(fx.student.id,
        { graceMs: 5 * 60 * 1000 });
      expect(lenient.ok).toBe(true);
      expect(lenient.grace).toBe(true);
    });

    it('ولا تُفتَح المهلةُ لمن انقطع عن الجلسة زماناً', async () => {
      await setAi(fx.student.id, {
        creditSeconds: 0,
        lastUsedAt: new Date(Date.now() - 60 * 60 * 1000)
      });

      const res = await checkEntitlement(fx.student.id,
        { graceMs: 5 * 60 * 1000 });
      expect(res.ok).toBe(false);
    });

    it('ولا لمن لم يستعملها قطّ', async () => {
      const res = await checkEntitlement(fx.student.id,
        { graceMs: 5 * 60 * 1000 });
      expect(res.ok).toBe(false);
      expect(res.code).toBe('no_access');
    });

    it('ومن جُمّد حسابُه لا يدخل بملفٍّ فرعيٍّ نشط', async () => {
      const child = await User.create({
        name: 'ابن صاحب الحساب المجمَّد',
        phoneNumber: '+966500000078',
        accountOwner: fx.owner.id,
        isActive: true,
        ai: { creditSeconds: 600 }
      });

      // الابنُ نشطٌ وله رصيد، والأبُ مجمَّد
      await User.findByIdAndUpdate(fx.owner.id, { isActive: false });

      const resolved = await resolveActiveProfile(fx.owner.id, child._id);
      expect(String(resolved)).toBe(String(fx.owner.id));

      // فيُردّ بحال الأب لا بحال الابن
      const access = await checkEntitlement(fx.owner.id);
      expect(access.ok).toBe(false);
      expect(access.code).toBe('inactive');
    });

    it('ولا يُخصَم من المشترك — اشتراكُه مدّةٌ لا عدد', async () => {
      await setAi(fx.student.id, {
        creditSeconds: 50,
        subscription: {
          status: 'active',
          expiresAt: new Date(Date.now() + 86400000)
        }
      });

      const after = await chargeSeconds(fx.student.id, 300, true);
      expect(after.creditSeconds).toBe(50);
      expect(after.usedSeconds).toBe(300);
      expect(after.allowed).toBe(true);
    });

    it('وجلستان متزامنتان لا تُنفقان ضعفَ ما عنده', async () => {
      await setAi(fx.student.id, { creditSeconds: 100 });

      // الكتابةُ خطُّ تجميعٍ واحد، فالخصمان يتتابعان في القاعدة ولا
      // يقرأ أحدُهما رصيداً أنقصه الآخرُ بعدُ
      await Promise.all([
        chargeSeconds(fx.student.id, 60, false),
        chargeSeconds(fx.student.id, 60, false)
      ]);

      const after = await User.findById(fx.student.id).select('ai');
      expect(after.ai.creditSeconds).toBe(0);
      expect(after.ai.usedSeconds).toBe(120);
    });
  });

  describe('المنح', () => {
    let dev;

    beforeEach(async () => {
      // مطوّر المنصة يُعرَف برقمه في PLATFORM_ADMIN_PHONES (انظر setup)
      dev = await loginUser({
        phoneNumber: '+970590000001',
        name: 'مطور تطبيق شيخي الأول'
      });
    });

    it('يمنح دقائق فتصير رصيداً', async () => {
      const res = await auth(request(app).post('/api/ai/grant'), dev)
        .send({ userId: fx.student.id, minutes: 30 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.creditSeconds).toBe(1800);
      expect(res.body.data.allowed).toBe(true);
    });

    it('ويمنح أشهراً فيصير مشتركاً', async () => {
      const res = await auth(request(app).post('/api/ai/grant'), dev)
        .send({ userId: fx.student.id, months: 1 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.subscribed).toBe(true);
      expect(new Date(res.body.data.expiresAt).getTime())
        .toBeGreaterThan(Date.now());
    });

    it('والتجديدُ قبل الانقضاء يبني على ما بقي لا يهدمه', async () => {
      const future = new Date(Date.now() + 30 * 86400000);
      await setAi(fx.student.id, {
        subscription: { status: 'active', expiresAt: future }
      });

      const res = await auth(request(app).post('/api/ai/grant'), dev)
        .send({ userId: fx.student.id, months: 1 });

      // شهرٌ فوق الثلاثين يوماً الباقية لا بدلاً منها
      expect(new Date(res.body.data.expiresAt).getTime())
        .toBeGreaterThan(future.getTime());
    });

    it('ومنحُ أشهرٍ لمن لا اشتراك له يُفعّله فعلاً', async () => {
      // حارسٌ على فخّ المرجع: `setMonth` تُعدّل الكائن في مكانه، فلو
      // أُسنِد `now` نفسُه للأساس لتقدّما معاً وبقيا متساويين — فيصير
      // «غير مشترك» من مُنح شهراً للتوّ، وهو أوّلُ من يُمنَح
      const res = await auth(request(app).post('/api/ai/grant'), dev)
        .send({ userId: fx.student.id, months: 3 });

      expect(res.body.data.subscribed).toBe(true);
      const after = await User.findById(fx.student.id).select('ai');
      expect(after.ai.subscription.status).toBe('active');
      expect(after.ai.subscription.expiresAt).toBeTruthy();
      expect(after.aiAccess().allowed).toBe(true);
    });

    it('والسحبُ لا ينزل بالرصيد تحت الصفر', async () => {
      await setAi(fx.student.id, { creditSeconds: 120 });

      const res = await auth(request(app).post('/api/ai/grant'), dev)
        .send({ userId: fx.student.id, minutes: -50 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.creditSeconds).toBe(0);
    });

    it('ولا يمنح إلا مطوّر المنصة', async () => {
      const res = await auth(request(app).post('/api/ai/grant'), fx.owner)
        .send({ userId: fx.student.id, minutes: 30 });
      expect(res.statusCode).toBe(403);
    });

    it('ومنحٌ بلا دقائق ولا أشهر يُردّ', async () => {
      const res = await auth(request(app).post('/api/ai/grant'), dev)
        .send({ userId: fx.student.id });
      expect(res.statusCode).toBe(400);
    });
  });
});
