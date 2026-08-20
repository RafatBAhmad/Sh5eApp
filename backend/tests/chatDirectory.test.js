const request = require('supertest');
const app = require('../src/server');
const OTP = require('../src/models/OTP');
const { loginUser, createInstituteFixture } = require('./helpers');

/**
 * دليل المراسلة: من يجوز لكل دور أن يراسله.
 * القاعدة: الطالب لا يرى إلا أعضاء حلقته، والشيخ طلاب حلقاته،
 * والمدير/المشرف كل أعضاء الدار.
 */
describe('Chat directory scoping', () => {
  let fx;
  let groupId;

  const names = (res) => res.body.data.map((u) => u.name).sort();

  beforeEach(async () => {
    fx = await createInstituteFixture();

    // حلقة للشيخ + إسناد الطالب إليها
    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الفجر', teacherId: fx.teacher.id });
    groupId = g.body.data._id || g.body.data.id;

    await request(app)
      .post(`/api/groups/${groupId}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });
  });

  it('gives the owner every member of the institute', async () => {
    const res = await request(app)
      .get('/api/chat/directory')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
    expect(names(res)).toEqual(
      ['أحمد محمود سعيد الشيخ', 'محمد أديب عثمان الأحمد'].sort());
  });

  it('limits the teacher to their own students plus management', async () => {
    // طالب ثانٍ في الدار لكن خارج حلقة الشيخ
    const outsider = await loginUser({
      phoneNumber: '+966500000009',
      name: 'سالم طالب حلقة أخرى'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    const res = await request(app)
      .get('/api/chat/directory')
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    expect(res.statusCode).toBe(200);
    const list = names(res);
    expect(list).toContain('محمد أديب عثمان الأحمد'); // طالبه
    expect(list).toContain('رأفت بشير أحمد المدير'); // الإدارة
    expect(list).not.toContain('طالب حلقة أخرى'); // ليس من حلقاته
  });

  it('limits the student to their own circle', async () => {
    const outsider = await loginUser({
      phoneNumber: '+966500000010',
      name: 'سالم طالب حلقة أخرى'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    // الطالب يعيد الدخول ليحمل التوكن عضويته المحدّثة (الحلقة)
    const student = await loginUser({ phoneNumber: '+966500000003' });

    const res = await request(app)
      .get('/api/chat/directory')
      .set('Authorization', `Bearer ${student.token}`);

    expect(res.statusCode).toBe(200);
    const list = names(res);
    expect(list).toContain('أحمد محمود سعيد الشيخ'); // شيخ حلقته
    expect(list).not.toContain('طالب حلقة أخرى');
    expect(list).not.toContain('رأفت بشير أحمد المدير');
  });

  it('returns nobody for a student who has no circle yet', async () => {
    const lone = await loginUser({
      phoneNumber: '+966500000011',
      name: 'وحيد طالب بلا حلقة'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${lone.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    const refreshed = await loginUser({ phoneNumber: '+966500000011' });
    const res = await request(app)
      .get('/api/chat/directory')
      .set('Authorization', `Bearer ${refreshed.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('never includes the caller themselves', async () => {
    const res = await request(app)
      .get('/api/chat/directory')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(names(res)).not.toContain('رأفت بشير أحمد المدير');
  });
});

/** إنشاء حساب من لوحة المطوّر مع كلمة سر يدخل بها مباشرة */
describe('Platform admin account creation with a password', () => {
  const ADMIN_PHONE = '+970590000001';

  it('creates an account the user can log into with the given password', async () => {
    const admin = await loginUser({
      phoneNumber: ADMIN_PHONE,
      name: 'مطور تطبيق شيخي الأول'
    });

    const created = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'شيخ جديد',
        phoneNumber: '+970591234567',
        role: 'teacher',
        password: 'sh5e-pass'
      });

    expect(created.statusCode).toBe(201);
    expect(created.body.data.hasPassword).toBe(true);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970591234567', password: 'sh5e-pass' });

    expect(login.statusCode).toBe(200);
    expect(login.body.data.user.name).toBe('شيخ جديد');
  });

  it('rejects a password shorter than 6 characters', async () => {
    const admin = await loginUser({
      phoneNumber: ADMIN_PHONE,
      name: 'مطور تطبيق شيخي الأول'
    });

    const res = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'حساب',
        phoneNumber: '+970591234568',
        password: '123'
      });

    expect(res.statusCode).toBe(400);
  });

  it('still allows creating an account without a password', async () => {
    const admin = await loginUser({
      phoneNumber: ADMIN_PHONE,
      name: 'مطور تطبيق شيخي الأول'
    });

    const res = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'بلا كلمة سر', phoneNumber: '+970591234569' });

    expect(res.statusCode).toBe(201);
    expect(res.body.data.hasPassword).toBe(false);
  });
});

/** نطاق الحلقات: الطالب لا يرى إلا حلقته */
describe('Group visibility for students', () => {
  let fx;
  let groupId;

  beforeEach(async () => {
    fx = await createInstituteFixture();
    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الفجر', teacherId: fx.teacher.id });
    groupId = g.body.data._id || g.body.data.id;

    await request(app)
      .post(`/api/groups/${groupId}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });
  });

  it('lets the student open their own circle with its members', async () => {
    const res = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.name).toBe('حلقة الفجر');
    expect(res.body.data.teacher.name).toBe('أحمد محمود سعيد الشيخ');
    expect(res.body.data.students.map((s) => s.name)).toEqual(['محمد أديب عثمان الأحمد']);
    // معرّف محادثة الحلقة التلقائية
    expect(res.body.data.chatId).toBe(`circle_${groupId}`);
  });

  it('hides phone numbers from students', async () => {
    const res = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.body.data.students[0].phoneNumber).toBeUndefined();
    expect(res.body.data.teacher.phoneNumber).toBeUndefined();
  });

  it('shows phone numbers to the institute owner', async () => {
    const res = await request(app)
      .get(`/api/groups/${groupId}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.body.data.students[0].phoneNumber).toBeDefined();
  });

  it('blocks a student from opening another circle', async () => {
    const other = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة العصر', teacherId: fx.teacher.id });
    const otherId = other.body.data._id || other.body.data.id;

    const res = await request(app)
      .get(`/api/groups/${otherId}`)
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(403);
  });

  it('lists only the student own circle', async () => {
    await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة العصر', teacherId: fx.teacher.id });

    const res = await request(app)
      .get('/api/groups')
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.map((g) => g.name)).toEqual(['حلقة الفجر']);
  });
});

/** حذف الحلقة: المدير والمشرف لأي حلقة، والشيخ لحلقته فقط */
describe('Circle deletion permissions', () => {
  let fx;
  let mine;
  let other;

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const a = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الشيخ أحمد', teacherId: fx.teacher.id });
    mine = a.body.data._id || a.body.data.id;

    // حلقة يشرف عليها مدير الدار لا الشيخ
    const b = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة أخرى', teacherId: fx.owner.id });
    other = b.body.data._id || b.body.data.id;
  });

  it('lets the teacher delete their own circle', async () => {
    const res = await request(app)
      .delete(`/api/groups/${mine}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    expect(res.statusCode).toBe(200);
  });

  it('blocks the teacher from deleting someone else circle', async () => {
    const res = await request(app)
      .delete(`/api/groups/${other}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    expect(res.statusCode).toBe(403);
  });

  it('lets the institute owner delete any circle', async () => {
    const res = await request(app)
      .delete(`/api/groups/${mine}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
  });

  it('blocks a student from deleting a circle', async () => {
    const res = await request(app)
      .delete(`/api/groups/${mine}`)
      .set('Authorization', `Bearer ${fx.student.token}`);

    expect(res.statusCode).toBe(403);
  });
});

/**
 * تهيئة غرفة محادثة الحلقة: الغرفة تخصّ أعضاءها، فمن هو خارجها لا يهيّئها
 * ولا يحصل على معرّفها.
 */
describe('Circle chat room provisioning', () => {
  let fx;
  let group;
  let outsider;

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة المغرب', teacherId: fx.teacher.id });
    group = g.body.data._id || g.body.data.id;

    await request(app)
      .post(`/api/groups/${group}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });

    outsider = await loginUser({
      phoneNumber: '+966500000077',
      name: 'ياسر منير سليم الغريب'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
  });

  // Firebase غير مُهيّأة في بيئة الاختبار، فالتهيئة تردّ 503 بصدق بدل أن
  // تدّعي نجاحاً. المهم هنا أن الصلاحية تمرّ — لا 403 ولا 404.
  const passedAuth = (res) => {
    expect([200, 503]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body.data.chatId).toBe(`circle_${group}`);
    }
  };

  it('lets a circle member through to provisioning', async () => {
    const res = await request(app)
      .post(`/api/chat/rooms/circle/${group}`)
      .set('Authorization', `Bearer ${fx.student.token}`);

    passedAuth(res);
  });

  it('lets the circle teacher through to provisioning', async () => {
    const res = await request(app)
      .post(`/api/chat/rooms/circle/${group}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    passedAuth(res);
  });

  it('refuses a member of the institute who is not in the circle', async () => {
    const res = await request(app)
      .post(`/api/chat/rooms/circle/${group}`)
      .set('Authorization', `Bearer ${outsider.token}`);

    expect(res.statusCode).toBe(403);
  });
});

/**
 * إنشاء المجموعات صار على الخادم: التطبيق لا يستطيع كتابة غرفة جماعية
 * في Firestore (تمنعه القواعد)، والخادم لا يقبل في المجموعة إلا من يجوز
 * للمُنشئ مراسلته — فلا يُدَسّ طالب في مجموعة مشايخ ولا العكس.
 */
describe('Custom group membership is server-enforced', () => {
  let fx;
  let stranger;

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الفجر', teacherId: fx.teacher.id });
    const groupId = g.body.data._id || g.body.data.id;
    await request(app)
      .post(`/api/groups/${groupId}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });

    // عضو في الدار لكنه خارج حلقة الشيخ فليس من نطاق مراسلته
    stranger = await loginUser({
      phoneNumber: '+966500000088',
      name: 'وليد ماهر سامي البعيد'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
  });

  it('refuses a member outside the creator scope', async () => {
    const res = await request(app)
      .post('/api/chat/rooms/custom')
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ name: 'مجموعة المشايخ', memberIds: [stranger.user.id] });

    expect(res.statusCode).toBe(403);
  });

  it('refuses a student from creating a group at all', async () => {
    const res = await request(app)
      .post('/api/chat/rooms/custom')
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({ name: 'مجموعة الطلاب', memberIds: [fx.teacher.id] });

    expect(res.statusCode).toBe(403);
  });

  it('refuses an empty member list', async () => {
    const res = await request(app)
      .post('/api/chat/rooms/custom')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'مجموعة فارغة', memberIds: [] });

    expect(res.statusCode).toBe(400);
  });

  it('lets any institute member through to the general room', async () => {
    const res = await request(app)
      .post('/api/chat/rooms/general')
      .set('Authorization', `Bearer ${fx.student.token}`);

    // كما غرفة الحلقة: 503 بلا Firebase ردٌّ صادق لا نجاح مُدّعى
    expect([200, 503]).toContain(res.statusCode);
    if (res.statusCode === 200) {
      expect(res.body.data.chatId)
        .toBe(`general_${fx.institute._id || fx.institute.id}`);
    }
  });
});

/**
 * أعضاء المجموعة: منشئها يضمّ ويُخرج بلا صلاحية إشراف على الدار،
 * وغرف الحلقات تتبع الحلقة فلا تُعدَّل من شاشة المحادثة.
 */
describe('Custom group member management', () => {
  let fx;

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  it('never lets a non-creator edit members', async () => {
    const res = await request(app)
      .post('/api/chat/rooms/someroomid/members')
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({ userIds: [fx.teacher.id] });

    // فحص الصلاحية يقرأ وثيقة الغرفة، وFirebase غير مُهيّأة هنا فيسبقه
    // 503. ما نضمنه في كل الأحوال: لا نجاح — لا كتابة تحدث.
    expect(res.statusCode).not.toBe(200);
  });

  it('validates the member list', async () => {
    const res = await request(app)
      .post('/api/chat/rooms/someroomid/members')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ userIds: [] });

    expect(res.statusCode).toBe(400);
  });

  it('validates the member id on removal', async () => {
    const res = await request(app)
      .delete('/api/chat/rooms/someroomid/members/not-an-id')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(400);
  });
});

/**
 * مالك الدار في محادثات حلقاتها: يدخلها ويشارك فيها ولو لم يكن شيخها ولا
 * طالباً فيها — خصيصةٌ له وحده دون المشرف.
 */
describe('Institute owner reaches every circle chat', () => {
  let fx;
  let group;

  beforeEach(async () => {
    fx = await createInstituteFixture();
    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الضحى', teacherId: fx.teacher.id });
    group = g.body.data._id || g.body.data.id;
  });

  it('lets the owner provision a circle they neither teach nor attend', async () => {
    const res = await request(app)
      .post(`/api/chat/rooms/circle/${group}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);

    // 503 بلا Firebase — المهم ألا يُردّ بعدم صلاحية
    expect([200, 503]).toContain(res.statusCode);
  });

  it('lets the owner sync every room in one request', async () => {
    const res = await request(app)
      .post('/api/chat/rooms/sync')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect([200, 503]).toContain(res.statusCode);
  });

  it('keeps the bulk sync away from teachers and students', async () => {
    for (const token of [fx.teacher.token, fx.student.token]) {
      const res = await request(app)
        .post('/api/chat/rooms/sync')
        .set('Authorization', `Bearer ${token}`);
      expect(res.statusCode).toBe(403);
    }
  });
});

/**
 * صور المحادثات: تُجلب من الخادم لا من وثائق Firestore (الصورة Data URI
 * ثقيلة، والوثيقة تُبثّ مع كل رسالة). ونطاقها كنطاق الرمز المخصّص: من لا
 * يرى الحلقة لا تصله صورتها.
 */
describe('Chat room images scoping', () => {
  let fx;
  let group;
  const tiny = 'data:image/jpeg;base64,AAAA';

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الظهر', teacherId: fx.teacher.id });
    group = g.body.data._id || g.body.data.id;

    await request(app)
      .post(`/api/groups/${group}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });

    await request(app)
      .put(`/api/groups/${group}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ image: tiny });
  });

  it('gives the owner the image of every circle in the institute', async () => {
    const res = await request(app)
      .get('/api/chat/room-images')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data[`circle_${group}`]).toBe(tiny);
  });

  it('gives a circle member the image of their own circle', async () => {
    const student = await loginUser({ phoneNumber: '+966500000003' });
    const res = await request(app)
      .get('/api/chat/room-images')
      .set('Authorization', `Bearer ${student.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data[`circle_${group}`]).toBe(tiny);
  });

  it('gives the teacher the images of circles they teach', async () => {
    const res = await request(app)
      .get('/api/chat/room-images')
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data[`circle_${group}`]).toBe(tiny);
  });

  it('hides from the teacher a circle they neither teach nor attend', async () => {
    // حلقة يشرف عليها مدير الدار لا الشيخ
    const other = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة العشاء', teacherId: fx.owner.id });
    const otherId = other.body.data._id || other.body.data.id;
    await request(app)
      .put(`/api/groups/${otherId}`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ image: tiny });

    const res = await request(app)
      .get('/api/chat/room-images')
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    expect(res.body.data[`circle_${group}`]).toBe(tiny); // حلقته
    expect(res.body.data[`circle_${otherId}`]).toBeUndefined(); // ليست له
  });

  it('never leaks a circle image to a member outside it', async () => {
    const outsider = await loginUser({
      phoneNumber: '+966500000066',
      name: 'نبيل جواد راتب الغريب'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    const refreshed = await loginUser({ phoneNumber: '+966500000066' });
    const res = await request(app)
      .get('/api/chat/room-images')
      .set('Authorization', `Bearer ${refreshed.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data[`circle_${group}`]).toBeUndefined();
  });
});

/**
 * رمز الدعوة عند الدخول برمز التحقق.
 * كان يُقرأ للحسابات الجديدة وحدها ويُتجاهَل بصمت لمن له حساب — فيدخل
 * صاحب الحساب الرمز ولا ينضمّ لشيء ولا يُخبَر بذلك.
 */
describe('Invite code on OTP verification', () => {
  let fx;

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  // الخادم لا يخزّن إلا بصمة الرمز، فنستبدل السجلّ برمز نعرفه — كما يفعل
  // loginUser في helpers. بدونه يُردّ الطلب بـ«رمز التحقق غير صحيح» فيبدو
  // أن رمز الدعوة هو المرفوض.
  const verify = async (phoneNumber, inviteCode) => {
    await request(app).post('/api/auth/request-otp').send({ phoneNumber });
    await OTP.deleteMany({ phoneNumber });
    await OTP.createForPhone(phoneNumber, '123456');

    return request(app).post('/api/auth/verify-otp').send({
      phoneNumber,
      otp: '123456',
      instituteInviteCode: inviteCode
    });
  };

  it('joins an existing account to the institute by its code', async () => {
    const phone = '+966500000099';
    const outsider = await loginUser({
      phoneNumber: phone,
      name: 'سامر وليد فؤاد الجديد'
    });
    expect(outsider.user.institute).toBeFalsy();

    const res = await verify(phone, fx.institute.inviteCode);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.joinedInstitute).toBe(fx.institute.name);
    expect(res.body.data.user.institute).toBeTruthy();
  });

  it('refuses to start a registration for a phone that already has one', async () => {
    const phone = '+966500000097';
    await loginUser({ phoneNumber: phone, name: 'فادي حسام نبيل الأول' });

    const res = await request(app)
      .post('/api/auth/request-otp')
      .send({ phoneNumber: phone, intent: 'register' });

    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('PHONE_ALREADY_REGISTERED');
  });

  it('still starts a registration for a phone with no account', async () => {
    const res = await request(app)
      .post('/api/auth/request-otp')
      .send({ phoneNumber: '+966500000096', intent: 'register' });

    expect(res.statusCode).toBe(200);
  });

  it('refuses the same registration at the verification step too', async () => {
    const phone = '+966500000095';
    await loginUser({ phoneNumber: phone, name: 'ماجد سليم راغب الثاني' });

    await OTP.deleteMany({ phoneNumber: phone });
    await OTP.createForPhone(phone, '123456');

    const res = await request(app)
      .post('/api/auth/verify-otp')
      .send({ phoneNumber: phone, otp: '123456', intent: 'register' });

    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('PHONE_ALREADY_REGISTERED');
  });

  it('refuses a wrong invite code instead of ignoring it', async () => {
    const phone = '+966500000098';
    await loginUser({ phoneNumber: phone, name: 'باسل نعيم راشد الثاني' });

    const res = await verify(phone, 'BADCODE1');

    expect(res.statusCode).toBe(400);
  });

  it('keeps the verification code usable after a wrong invite code', async () => {
    // رمز التحقق يُستعمل مرّة واحدة، فرفض الدعوة يجب ألا يحرقه: كان
    // يُعلَّم مستهلَكاً قبل فحص الدعوة، فيُطالَب صاحبه برمز جديد بلا ذنب
    const phone = '+966500000094';
    await loginUser({ phoneNumber: phone, name: 'زياد كامل نديم الثالث' });

    await request(app).post('/api/auth/request-otp').send({ phoneNumber: phone });
    await OTP.deleteMany({ phoneNumber: phone });
    await OTP.createForPhone(phone, '123456');

    const rejected = await request(app).post('/api/auth/verify-otp').send({
      phoneNumber: phone,
      otp: '123456',
      instituteInviteCode: 'BADCODE1'
    });
    expect(rejected.statusCode).toBe(400);

    // نفس الرمز، وقد صحّح رمز الدعوة
    const retry = await request(app).post('/api/auth/verify-otp').send({
      phoneNumber: phone,
      otp: '123456',
      instituteInviteCode: fx.institute.inviteCode
    });

    expect(retry.statusCode).toBe(200);
    expect(retry.body.data.joinedInstitute).toBe(fx.institute.name);
  });
});
