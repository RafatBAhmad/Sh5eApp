const request = require('supertest');
const app = require('../src/server');
const { loginUser, createInstituteFixture, approveInstitute } = require('./helpers');

describe('Institute API (onboarding flow)', () => {
  it('registered user can create an institute and becomes super_admin', async () => {
    const { token } = await loginUser({ phoneNumber: '+966500000010', name: 'مؤسس الدار الأول الكريم' });

    const res = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'دار النور', description: 'وصف' });

    expect(res.statusCode).toBe(201);
    expect(res.body.data.inviteCode).toHaveLength(8);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(me.body.data.role).toBe('super_admin');
    expect(me.body.data.needsOnboarding).toBe(false);
  });

  /**
   * **الدُورُ تُملَك عدداً — والذي يُمنَع طلبٌ على طلب.**
   *
   * وكان المنعُ على مِلكِ دارٍ أصلاً («أنت مدير دار بالفعل»)، وذاك منعُ
   * ما لا وجهَ لمنعه: للواحد أن يُنشئ أكثر من دارٍ ويديرهنّ جميعاً.
   * إنّما لا يُقدَّم طلبٌ جديد وطلبُه الأوّل لم يُبتّ فيه — إذ تصير
   * الدارُ المُنشأة دارَه النشِطة، فلو تراكمت المعلّقةُ تراكمت شاشاتُ
   * الانتظار عليه، وراجعت الإدارةُ دارَه الأولى فلا يرى أثر موافقتها.
   */
  it('صاحبُ دارٍ مقبولةٍ يُنشئ أخرى ويديرهما', async () => {
    const { owner } = await createInstituteFixture(); // مقبولةٌ في الفخّ

    const res = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'دار ثانية' });

    expect(res.statusCode).toBe(201);
  });

  it('ولا يُقدَّم طلبٌ وطلبُه الأوّل قيد المراجعة', async () => {
    const { token } = await loginUser({
      phoneNumber: '+966500000012', name: 'صاحب الطلب المعلّق الكريم'
    });

    // الأولى تُنشأ «قيد المراجعة» ولا تُعتمَد
    const first = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'دار أولى معلّقة' });
    expect(first.statusCode).toBe(201);

    const second = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'دار ثانية' });

    expect(second.statusCode).toBe(400);
    // ويُسمَّى له سببُ المنع بالاسم لا بعبارةٍ مبهمة
    expect(second.body.message).toContain('دار أولى معلّقة');

    // فإن قُبلت الأولى انفتح البابُ للثانية
    await approveInstitute(first.body.data._id || first.body.data.id);
    const third = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'دار ثالثة' });
    expect(third.statusCode).toBe(201);
  });

  it('registered user can join an institute with invite code', async () => {
    const { institute } = await createInstituteFixture();
    const joiner = await loginUser({ phoneNumber: '+966500000011', name: 'منضم جديد إلى الدار' });

    const res = await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${joiner.token}`)
      .send({ inviteCode: institute.inviteCode });

    expect(res.statusCode).toBe(200);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${joiner.token}`);
    expect(me.body.data.needsOnboarding).toBe(false);
  });

  it('rejects wrong invite code', async () => {
    const joiner = await loginUser({ phoneNumber: '+966500000012', name: 'منضم جديد إلى الدار' });

    const res = await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${joiner.token}`)
      .send({ inviteCode: 'WRONG123' });

    expect(res.statusCode).toBe(404);
  });

  it('institute members can view /institutes/me, outsiders cannot', async () => {
    const { owner } = await createInstituteFixture();
    const outsider = await loginUser({ phoneNumber: '+966500000013', name: 'سامي خارج الدار الغريب' });

    const ok = await request(app)
      .get('/api/institutes/me')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(ok.statusCode).toBe(200);

    const denied = await request(app)
      .get('/api/institutes/me')
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(denied.statusCode).toBe(403);
  });

  it('only admins can update the institute', async () => {
    const { student, owner } = await createInstituteFixture();

    const denied = await request(app)
      .put('/api/institutes/me')
      .set('Authorization', `Bearer ${student.token}`)
      .send({ name: 'اسم جديد' });
    expect(denied.statusCode).toBe(403);

    const ok = await request(app)
      .put('/api/institutes/me')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'اسم جديد' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body.data.name).toBe('اسم جديد');
  });

  it('stats endpoint is scoped and admin-only', async () => {
    const { owner, student } = await createInstituteFixture();

    const ok = await request(app)
      .get('/api/institutes/me/stats')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(ok.statusCode).toBe(200);
    expect(ok.body.data.students).toBe(1);
    expect(ok.body.data.teachers).toBe(1);

    const denied = await request(app)
      .get('/api/institutes/me/stats')
      .set('Authorization', `Bearer ${student.token}`);
    expect(denied.statusCode).toBe(403);
  });
});

describe('User management API', () => {
  it('super_admin can promote a member to teacher; student cannot', async () => {
    const { owner, institute } = await createInstituteFixture();

    const member = await loginUser({ phoneNumber: '+966500000014', name: 'عضو جديد في الدار' });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ inviteCode: institute.inviteCode });

    const res = await request(app)
      .put(`/api/users/${member.user.id}/role`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: 'teacher' });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.role).toBe('teacher');
  });

  it('admin cannot assign super_admin role', async () => {
    const { owner, student } = await createInstituteFixture();

    const res = await request(app)
      .put(`/api/users/${student.id}/role`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: 'super_admin' });

    expect(res.statusCode).toBe(400); // rejected by validation enum
  });

  it('admin can add a member by phone number (placeholder account)', async () => {
    const { owner } = await createInstituteFixture();

    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'طالب جديد', phoneNumber: '+966500000015', role: 'student' });

    expect(res.statusCode).toBe(201);

    // The new member can now login via OTP and is already in the institute
    const login = await loginUser({ phoneNumber: '+966500000015' });
    expect(login.user.needsOnboarding).toBe(false);
  });

  it('members of another institute are invisible (IDOR guard)', async () => {
    const fixtureA = await createInstituteFixture();

    // Second institute
    const ownerB = await loginUser({ phoneNumber: '+966500000020', name: 'باسم ثاني مدير الدار' });
    const instBRes = await request(app)
      .post('/api/institutes')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ name: 'دار ب' });
    await approveInstitute(instBRes.body.data._id);
    const ownerBRefreshed = await loginUser({ phoneNumber: '+966500000020' });

    const res = await request(app)
      .get(`/api/users/${fixtureA.student.id}`)
      .set('Authorization', `Bearer ${ownerBRefreshed.token}`);

    expect(res.statusCode).toBe(404);
  });
});
