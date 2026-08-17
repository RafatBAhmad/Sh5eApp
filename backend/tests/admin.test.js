const request = require('supertest');
const app = require('../src/server');
const Notification = require('../src/models/Notification');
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
});
