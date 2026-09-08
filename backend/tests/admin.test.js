const request = require('supertest');
const app = require('../src/server');
const Notification = require('../src/models/Notification');
const Institute = require('../src/models/Institute');
const User = require('../src/models/User');
const { loginUser, createInstituteFixture } = require('./helpers');

// رقم مطوّر المنصة معرّف في tests/setup.js عبر PLATFORM_ADMIN_PHONES
const ADMIN_PHONE = '+970590000001';

describe('Platform Admin API (لوحة المطوّر)', () => {
  let admin;

  beforeEach(async () => {
    admin = await loginUser({ phoneNumber: ADMIN_PHONE, name: 'مطور تطبيق شيخي الأول' });
  });

  it('login payload flags platform admin', () => {
    expect(admin.user.isPlatformAdmin).toBe(true);
  });

  it('serves the web admin panel at /admin', async () => {
    const res = await request(app).get('/admin/');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('لوحة تحكم المطوّر');
  });

  it('non-admin users are rejected from admin routes', async () => {
    const regular = await loginUser({ phoneNumber: '+970590000099', name: 'مستخدم عادي بلا صلاحية' });

    const res = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${regular.token}`);

    expect(res.statusCode).toBe(403);
  });

  it('overview returns platform-wide stats', async () => {
    await createInstituteFixture();

    const res = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.institutes).toBe(1);
    expect(res.body.data.students).toBeGreaterThanOrEqual(1);
    expect(res.body.data.teachers).toBeGreaterThanOrEqual(1);
  });

  it('lists institutes with member counts and subscription', async () => {
    await createInstituteFixture();

    const res = await request(app)
      .get('/api/admin/institutes')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.data[0].membersCount).toBe(3); // مدير + شيخ + طالب
    expect(res.body.data[0].subscription.plan).toBe('trial');
    expect(res.body.data[0].subscription.status).toBe('active');
  });

  it('creates a user directly without OTP; user can then login normally', async () => {
    const res = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'حساب مباشر', phoneNumber: '+970590000050' });

    expect(res.statusCode).toBe(201);

    // يستطيع الدخول عبر OTP العادي دون الحاجة لإدخال اسم (الحساب موجود)
    const login = await loginUser({ phoneNumber: '+970590000050' });
    expect(login.user.name).toBe('حساب مباشر');
  });

  it('rejects duplicate phone on direct account creation', async () => {
    await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'أحمد سالم أول العابد', phoneNumber: '+970590000051' });

    const res = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'خالد سالم ثاني العابد', phoneNumber: '+970590000051' });

    expect(res.statusCode).toBe(400);
  });

  it('broadcasts a notification to all users', async () => {
    const fixture = await createInstituteFixture();

    const res = await request(app)
      .post('/api/admin/broadcast')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'تحديث جديد',
        message: 'أهلاً بكم في تطبيق شيخي!',
        target: 'all'
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.recipients).toBeGreaterThanOrEqual(4);

    const studentNotifications = await Notification.find({
      recipient: fixture.student.id,
      type: 'general'
    });
    expect(studentNotifications).toHaveLength(1);
    expect(studentNotifications[0].title).toBe('تحديث جديد');
  });

  it('broadcasts to a specific institute only', async () => {
    const fixture = await createInstituteFixture();
    // مستخدم خارج الدار — يجب ألا يصله شيء
    const outsider = await loginUser({ phoneNumber: '+970590000060', name: 'سامي خارج الدار الغريب' });

    const res = await request(app)
      .post('/api/admin/broadcast')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'لدار محددة',
        message: 'رسالة لأعضاء الدار فقط',
        target: 'institute',
        instituteId: fixture.institute._id
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.recipients).toBe(3); // مدير + شيخ + طالب

    const outsiderNotifs = await Notification.countDocuments({
      recipient: outsider.user.id, type: 'general'
    });
    expect(outsiderNotifs).toBe(0);
  });

  it('validation rejects bad phone format and invalid broadcast target', async () => {
    const badPhone = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'اسم', phoneNumber: '0599123456' }); // بلا رمز دولة
    expect(badPhone.statusCode).toBe(400);

    const badTarget = await request(app)
      .post('/api/admin/broadcast')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'ع', message: 'ن', target: 'everyone' });
    expect(badTarget.statusCode).toBe(400);
  });

  it('broadcasts to a specific role only', async () => {
    const fixture = await createInstituteFixture();

    const res = await request(app)
      .post('/api/admin/broadcast')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'للمشايخ فقط',
        message: 'رسالة خاصة بالمشايخ',
        target: 'role',
        role: 'teacher'
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.recipients).toBe(1);

    const teacherNotifs = await Notification.countDocuments({
      recipient: fixture.teacher.id, type: 'general'
    });
    const studentNotifs = await Notification.countDocuments({
      recipient: fixture.student.id, type: 'general'
    });
    expect(teacherNotifs).toBe(1);
    expect(studentNotifs).toBe(0);
  });

  describe('Subscription management (فرض الرسوم / المنح المجاني)', () => {
    it('grants a free subscription', async () => {
      const fixture = await createInstituteFixture();

      const res = await request(app)
        .put(`/api/admin/institutes/${fixture.institute._id}/subscription`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ plan: 'free', notes: 'منحة مجانية لدار متميزة' });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.subscription.plan).toBe('free');
    });

    it('suspending a subscription blocks institute activity', async () => {
      const fixture = await createInstituteFixture();

      await request(app)
        .put(`/api/admin/institutes/${fixture.institute._id}/subscription`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'suspended' });

      // أي عملية داخل الدار تُرفض الآن
      const res = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);

      expect(res.statusCode).toBe(403);
      expect(res.body.code).toBe('SUBSCRIPTION_EXPIRED');
    });

    it('platform admin is exempt from the suspension block', async () => {
      const fixture = await createInstituteFixture();

      // المطوّر ينضم للدار ثم تُوقف الدار
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ inviteCode: fixture.institute.inviteCode });

      await request(app)
        .put(`/api/admin/institutes/${fixture.institute._id}/subscription`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ status: 'suspended' });

      // العضو العادي محظور، والمطوّر مستثنى
      const memberBlocked = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.student.token}`);
      expect(memberBlocked.statusCode).toBe(403);

      const adminAllowed = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminAllowed.statusCode).toBe(200);
    });

    it('an expired paid subscription blocks activity; reactivation restores it', async () => {
      const fixture = await createInstituteFixture();
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

      await request(app)
        .put(`/api/admin/institutes/${fixture.institute._id}/subscription`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ plan: 'paid', expiresAt: yesterday });

      const blocked = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(blocked.statusCode).toBe(403);

      // التجديد: تمديد التاريخ يعيد الخدمة
      const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      await request(app)
        .put(`/api/admin/institutes/${fixture.institute._id}/subscription`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ expiresAt: nextYear });

      const restored = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(restored.statusCode).toBe(200);
    });
  });
  /**
   * **الردُّ يُنحّي أهلَ الدار، والقَبولُ يردّهم.**
   *
   * وهذا هو العطبُ الذي فُتح له هذا الطلب: دارٌ رُدَّت ثم قُبلت، فبقيت
   * مُنشئتُها ترى «لم يُقبل طلب إنشاء دارك» وهي مقبولةٌ في اللوحة.
   * والمسارانِ لا بدّ أن يبقيا متقابلَين: ما يفصله هذا يَصِله ذاك.
   */
  describe('الردُّ والقَبول — الوصلُ والفصل', () => {
    it('الردُّ يفصل المُنشئَ والمنضمّين، والقَبولُ يعيدهم بأدوارهم', async () => {
      const fx = await createInstituteFixture();
      const id = fx.institute._id || fx.institute.id;

      // تُعاد إلى «قيد المراجعة»: الفخُّ يعتمدها عند الإنشاء، والردُّ
      // لا يقع على مقبولةٍ عاملة — وذاك حارسٌ مقصود
      await Institute.findByIdAndUpdate(id, { approvalStatus: 'pending' });

      await request(app)
        .post(`/api/admin/institutes/${id}/reject`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'الاسم غير واضح' });

      // فُصل الجميع: المالكُ والشيخُ والطالب
      for (const who of [fx.owner, fx.teacher, fx.student]) {
        const me = await request(app)
          .get('/api/auth/me')
          .set('Authorization', `Bearer ${who.token}`);
        expect(me.body.data.institute).toBeFalsy();
        expect(me.body.data.needsOnboarding).toBe(true);
      }

      // وهو في سجلّ المردودة بسببه
      const list = await request(app)
        .get('/api/admin/institutes/pending')
        .set('Authorization', `Bearer ${admin.token}`);
      const logged = (list.body.rejected || [])
        .find((r) => String(r.id) === String(id));
      expect(logged).toBeTruthy();
      expect(logged.rejectionReason).toBe('الاسم غير واضح');
      expect(logged.decidedAt).toBeTruthy();

      // ثم يُراجَع الطلبُ فيُقبل
      const ok = await request(app)
        .post(`/api/admin/institutes/${id}/approve`)
        .set('Authorization', `Bearer ${admin.token}`);
      expect(ok.statusCode).toBe(200);

      // فيعود كلٌّ إلى داره بدورِه الذي كان
      const back = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.owner.token}`);
      expect(String(back.body.data.institute._id || back.body.data.institute))
        .toBe(String(id));
      expect(back.body.data.role).toBe('super_admin');
      expect(back.body.data.institutePending).toBe(false);

      const teacherBack = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.teacher.token}`);
      expect(teacherBack.body.data.role).toBe('teacher');

      const studentBack = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.student.token}`);
      expect(studentBack.body.data.needsOnboarding).toBe(false);

      // ولا أثرَ للردّ بعد القَبول
      const after = await request(app)
        .get('/api/admin/institutes/pending')
        .set('Authorization', `Bearer ${admin.token}`);
      expect((after.body.rejected || [])
        .some((r) => String(r.id) === String(id))).toBe(false);
    });

    it('ودارٌ لم تُردّ قطُّ يَصِلها القَبولُ بمُنشئها', async () => {
      const owner = await loginUser({
        phoneNumber: '+970590000077', name: 'صاحب الدار المعلّقة الكريم'
      });
      const created = await request(app)
        .post('/api/institutes')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ name: 'دار تنتظر البتّ' });
      const id = created.body.data._id || created.body.data.id;

      await request(app)
        .post(`/api/admin/institutes/${id}/approve`)
        .set('Authorization', `Bearer ${admin.token}`);

      const me = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${owner.token}`);
      expect(me.body.data.role).toBe('super_admin');
      expect(me.body.data.institutePending).toBe(false);
    });
    /**
     * **والردُّ يُستأنَف ولا يُعيد من أوّله.**
     *
     * فهو ليس عمليةً واحدة: تُحفَظ الوثيقةُ ثم يُفصَل الأعضاءُ واحداً
     * واحداً. فلو تعثّر أحدُهم أُعيد الردُّ ليُكمل ما لم يتمّ — ويجب
     * ألّا تمحوَ الإعادةُ ما تمّ قبلها، وإلّا ذهب من فُصل أوّلاً فلا
     * يعود إن قُبلت الدار.
     */
    it('وإعادةُ الردّ لا تمحو من فُصل قبلها', async () => {
      const fx = await createInstituteFixture();
      const id = fx.institute._id || fx.institute.id;
      await Institute.findByIdAndUpdate(id, { approvalStatus: 'pending' });

      await request(app)
        .post(`/api/admin/institutes/${id}/reject`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'الأولى' });

      // الثانيةُ لا تجد أحداً موصولاً — فيجب أن تُبقي السجلَّ كما هو
      const again = await request(app)
        .post(`/api/admin/institutes/${id}/reject`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'الثانية' });
      expect(again.statusCode).toBe(200);

      await request(app)
        .post(`/api/admin/institutes/${id}/approve`)
        .set('Authorization', `Bearer ${admin.token}`);

      // ويعود الثلاثة بأدوارهم رغم الردّ مرّتين
      const owner = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.owner.token}`);
      expect(owner.body.data.role).toBe('super_admin');
      const teacher = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.teacher.token}`);
      expect(teacher.body.data.role).toBe('teacher');
      const student = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.student.token}`);
      expect(student.body.data.needsOnboarding).toBe(false);
    });

    /**
     * **ولا تُهدَم دارٌ قُبلت.** الردُّ يفصل أهلَها كلَّهم، فمعرّفٌ خاطئ
     * أو طلبٌ مُعاد على دارٍ عاملة يُفرغها من أهلها. ومن أراد تعطيلها
     * فبابُه التجميدُ لا الردّ.
     */
    it('والمقبولةُ العاملة لا تُردّ', async () => {
      const fx = await createInstituteFixture(); // الفخُّ يعتمدها
      const id = fx.institute._id || fx.institute.id;

      const res = await request(app)
        .post(`/api/admin/institutes/${id}/reject`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'بالخطأ' });

      expect(res.statusCode).toBe(400);

      // وأهلُها في مواضعهم لم يُمسّوا
      const owner = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.owner.token}`);
      expect(String(owner.body.data.institute._id || owner.body.data.institute))
        .toBe(String(id));
      expect(owner.body.data.role).toBe('super_admin');
    });
    /**
     * **ويُكتب السجلُّ قبل الفصل لا بعده.**
     *
     * فلو كُتب بعد الحلقة كلِّها ثم تعثّر عضوٌ في وسطها، لَكان من قبله
     * قد فُصل وحُفظ فصلُه ولم يُكتب لهم سجلّ — ثم لا تجدهم الإعادةُ
     * لأنّها تسأل عمّن **لا يزال** موصولاً. فذهب دورُهم بلا رجعة.
     *
     * والاختبارُ الذي يردّ مرّتين تامّتين لا يكشف هذا: لا بدّ من محاكاة
     * الانقطاع في وسط الحلقة.
     */
    it('ويُكتب السجلُّ قبل الفصل، فلا يضيع من فُصل إن تعثّر من بعده', async () => {
      const fx = await createInstituteFixture();
      const id = fx.institute._id || fx.institute.id;
      await Institute.findByIdAndUpdate(id, { approvalStatus: 'pending' });

      // يتعثّر ثاني حفظٍ في حلقة الفصل — فيُفصَل الأوّل ويبقى من بعده
      const realSave = User.prototype.save;
      let calls = 0;
      const spy = jest.spyOn(User.prototype, 'save')
        .mockImplementation(function mocked(...args) {
          calls += 1;
          if (calls === 2) return Promise.reject(new Error('تعثّرَ الحفظ'));
          return realSave.apply(this, args);
        });

      const failed = await request(app)
        .post(`/api/admin/institutes/${id}/reject`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'انقطاعٌ في الأثناء' });
      expect(failed.statusCode).toBe(500);
      spy.mockRestore();

      // ومع التعثّر: السجلُّ كُتب للثلاثة قبل أن يُفصَل أحد
      const doc = await Institute.findById(id).lean();
      expect(doc.detachedOnReject).toHaveLength(3);

      // فتُكمل الإعادةُ ما لم يتمّ
      await request(app)
        .post(`/api/admin/institutes/${id}/reject`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ reason: 'إتمامُ الردّ' });

      await request(app)
        .post(`/api/admin/institutes/${id}/approve`)
        .set('Authorization', `Bearer ${admin.token}`);

      // ويعود الثلاثة بأدوارهم — ولا يضيع من فُصل قبل التعثّر
      const owner = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.owner.token}`);
      expect(owner.body.data.role).toBe('super_admin');
      const teacher = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.teacher.token}`);
      expect(teacher.body.data.role).toBe('teacher');
      const student = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${fx.student.token}`);
      expect(student.body.data.needsOnboarding).toBe(false);
    });
  });
});
