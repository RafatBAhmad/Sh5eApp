const request = require('supertest');
const app = require('../src/server');
const Institute = require('../src/models/Institute');
const { loginUser, createInstituteFixture, TEST_PASSWORD } = require('./helpers');

describe('كلمة السر (Password auth)', () => {
  it('login with phone + password works after registration', async () => {
    await loginUser({ phoneNumber: '+970591000001', name: 'مستخدم عام بلا دور' });

    const res = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970591000001', password: TEST_PASSWORD });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.hasPassword).toBe(true);
  });

  it('wrong password is rejected', async () => {
    await loginUser({ phoneNumber: '+970591000002', name: 'مستخدم عام بلا دور' });

    const res = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970591000002', password: 'wrong-pass' });

    expect(res.statusCode).toBe(401);
  });

  it('admin-created account (no password) gets NEEDS_PASSWORD_SETUP then sets one via OTP', async () => {
    // مطوّر المنصة ينشئ حساباً بلا كلمة سر
    const admin = await loginUser({ phoneNumber: '+970590000001', name: 'مطور منصة شيخي الثاني' });
    await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'حساب إداري', phoneNumber: '+970591000003' });

    const denied = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970591000003', password: 'anything' });
    expect(denied.statusCode).toBe(403);
    expect(denied.body.code).toBe('NEEDS_PASSWORD_SETUP');

    // الدخول بالكود مع تعيين كلمة سر جديدة
    const OTP = require('../src/models/OTP');
    await OTP.createForPhone('+970591000003', '123456');
    const setup = await request(app)
      .post('/api/auth/verify-otp')
      .send({ phoneNumber: '+970591000003', otp: '123456', newPassword: 'newpass99' });
    expect(setup.statusCode).toBe(200);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970591000003', password: 'newpass99' });
    expect(login.statusCode).toBe(200);
  });

  it('forgot password: OTP + newPassword resets it', async () => {
    await loginUser({ phoneNumber: '+970591000004', name: 'ناسي كلمة سره القديمة' });

    const OTP = require('../src/models/OTP');
    await OTP.createForPhone('+970591000004', '123456');
    await request(app)
      .post('/api/auth/verify-otp')
      .send({ phoneNumber: '+970591000004', otp: '123456', newPassword: 'changed77' });

    const oldPass = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970591000004', password: TEST_PASSWORD });
    expect(oldPass.statusCode).toBe(401);

    const newPass = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970591000004', password: 'changed77' });
    expect(newPass.statusCode).toBe(200);
  });
});

describe('العضويات المتعددة (Multi-dar memberships)', () => {
  it('removed member keeps an active account and can create his own dar', async () => {
    const fixture = await createInstituteFixture();

    // إزالة الطالب من الدار
    const removal = await request(app)
      .delete(`/api/users/${fixture.student.id}`)
      .set('Authorization', `Bearer ${fixture.owner.token}`);
    expect(removal.statusCode).toBe(200);

    // حسابه ما زال حياً — /me يعمل، بلا دار نشطة
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fixture.student.token}`);
    expect(me.statusCode).toBe(200);
    expect(me.body.data.needsOnboarding).toBe(true);

    // ويستطيع إنشاء دار خاصة به
    const create = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${fixture.student.token}`)
      .send({ name: 'دار الطالب المطرود' });
    expect(create.statusCode).toBe(201);
  });

  it('a member can leave the dar himself; super_admin cannot', async () => {
    const fixture = await createInstituteFixture();

    const left = await request(app)
      .post('/api/institutes/leave')
      .set('Authorization', `Bearer ${fixture.student.token}`);
    expect(left.statusCode).toBe(200);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fixture.student.token}`);
    expect(me.body.data.needsOnboarding).toBe(true);

    const ownerDenied = await request(app)
      .post('/api/institutes/leave')
      .set('Authorization', `Bearer ${fixture.owner.token}`);
    expect(ownerDenied.statusCode).toBe(403);
  });

  it('user can join a second dar and switch between them', async () => {
    const fixture = await createInstituteFixture();

    // دار ثانية بمدير آخر
    const ownerB = await loginUser({ phoneNumber: '+970591000010', name: 'باسم ثاني مدير الدار' });
    const darB = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ name: 'دار ب' });
    const inviteB = darB.body.data.inviteCode;

    // الطالب (عضو دار أ) ينضم لدار ب أيضاً
    const join = await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${fixture.student.token}`)
      .send({ inviteCode: inviteB });
    expect(join.statusCode).toBe(200);

    // له عضويتان، والدار النشطة الآن ب
    let me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fixture.student.token}`);
    expect(me.body.data.memberships).toHaveLength(2);
    expect(me.body.data.institute._id).toBe(darB.body.data._id);

    // التبديل عائداً لدار أ
    const switched = await request(app)
      .post('/api/institutes/switch')
      .set('Authorization', `Bearer ${fixture.student.token}`)
      .send({ instituteId: fixture.institute._id });
    expect(switched.statusCode).toBe(200);

    me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fixture.student.token}`);
    expect(me.body.data.institute._id).toBe(fixture.institute._id);

    // ولا يستطيع التبديل لدار ليس عضواً فيها
    const stranger = await request(app)
      .post('/api/institutes/switch')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ instituteId: fixture.institute._id });
    expect(stranger.statusCode).toBe(404);
  });

  it('a regular member (non-super_admin) can create his own dar too', async () => {
    const fixture = await createInstituteFixture();

    const create = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${fixture.teacher.token}`)
      .send({ name: 'دار الشيخ الخاصة' });
    expect(create.statusCode).toBe(201);

    // أصبح له عضويتان: شيخ في أ، مدير في داره
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${fixture.teacher.token}`);
    expect(me.body.data.memberships).toHaveLength(2);
    expect(me.body.data.role).toBe('super_admin');
  });
});

describe('صلاحية رمز الدعوة (24 ساعة)', () => {
  it('a freshly generated code is valid; an expired code is rejected', async () => {
    const fixture = await createInstituteFixture();

    // انتهاء الصلاحية يدوياً
    await Institute.updateOne(
      { _id: fixture.institute._id },
      { inviteCodeExpiresAt: new Date(Date.now() - 60 * 1000) }
    );

    const joiner = await loginUser({ phoneNumber: '+970591000020', name: 'منضم جديد إلى الدار' });
    const expired = await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${joiner.token}`)
      .send({ inviteCode: fixture.institute.inviteCode });
    expect(expired.statusCode).toBe(400);
    expect(expired.body.message).toContain('انتهت صلاحية');

    // توليد رمز جديد يعيد الصلاحية 24 ساعة
    const regen = await request(app)
      .post('/api/institutes/me/regenerate-invite')
      .set('Authorization', `Bearer ${fixture.owner.token}`);
    expect(regen.statusCode).toBe(200);
    expect(new Date(regen.body.data.inviteCodeExpiresAt) > new Date()).toBe(true);

    const joined = await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${joiner.token}`)
      .send({ inviteCode: regen.body.data.inviteCode });
    expect(joined.statusCode).toBe(200);
  });

  it('registration with an expired invite code is rejected', async () => {
    const fixture = await createInstituteFixture();
    await Institute.updateOne(
      { _id: fixture.institute._id },
      { inviteCodeExpiresAt: new Date(Date.now() - 1000) }
    );

    const OTP = require('../src/models/OTP');
    await OTP.createForPhone('+970591000021', '123456');
    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({
        phoneNumber: '+970591000021',
        otp: '123456',
        name: 'جديد',
        password: 'secret123',
        instituteInviteCode: fixture.institute.inviteCode
      });

    expect(res.statusCode).toBe(400);
  });
});
