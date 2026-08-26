const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');

/** المسابقات والأنشطة: الإنشاء والتسجيل وتقدّم المتن ولوحة الترتيب */
describe('Competitions and activities', () => {
  let fx;

  const create = (token, body) =>
    request(app)
      .post('/api/competitions')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  it('lists the ready-made matn presets', async () => {
    const res = await request(app)
      .get('/api/competitions/presets')
      .set('Authorization', `Bearer ${fx.teacher.token}`);

    expect(res.statusCode).toBe(200);
    const nawawi = res.body.data.find((p) => p.key === 'nawawi40');
    expect(nawawi.title).toBe('الأربعين النووية');
    expect(nawawi.units).toBe(42);
  });

  it('creates a matn competition and lets a student join it', async () => {
    const created = await create(fx.teacher.token, {
      title: 'مسابقة الأربعين النووية',
      kind: 'matn',
      matnKey: 'nawawi40',
      totalUnits: 42
    });
    expect(created.statusCode).toBe(201);
    const id = created.body.data._id;

    const joined = await request(app)
      .post(`/api/competitions/${id}/join`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({});
    expect(joined.statusCode).toBe(200);

    const list = await request(app)
      .get('/api/competitions')
      .set('Authorization', `Bearer ${fx.student.token}`);
    expect(list.body.data[0].participants).toBe(1);
    expect(list.body.data[0].myEntry).not.toBeNull();
  });

  it('refuses a matn competition without units', async () => {
    const res = await create(fx.owner.token, {
      title: 'متن بلا وحدات',
      kind: 'matn',
      matnKey: 'custom'
    });
    expect(res.statusCode).toBe(400);
  });

  it('records progress and ranks participants', async () => {
    const created = await create(fx.teacher.token, {
      title: 'المقدمة الجزرية',
      kind: 'matn',
      matnKey: 'jazariyyah',
      totalUnits: 107
    });
    const id = created.body.data._id;

    await request(app)
      .post(`/api/competitions/${id}/join`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({});

    const progress = await request(app)
      .post(`/api/competitions/${id}/progress`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ studentId: fx.student.id, from: 1, to: 20, grade: 9 });

    expect(progress.statusCode).toBe(200);
    expect(progress.body.data.progress).toBe(20);

    const details = await request(app)
      .get(`/api/competitions/${id}`)
      .set('Authorization', `Bearer ${fx.student.token}`);
    const top = details.body.data.leaderboard[0];
    expect(top.progress).toBe(20);
    expect(top.average).toBe(9);
  });

  it('marks the competition complete at the last unit', async () => {
    const created = await create(fx.teacher.token, {
      title: 'تحفة الأطفال',
      kind: 'matn',
      matnKey: 'tuhfat',
      totalUnits: 61
    });
    const id = created.body.data._id;
    await request(app)
      .post(`/api/competitions/${id}/join`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({});

    const done = await request(app)
      .post(`/api/competitions/${id}/progress`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ studentId: fx.student.id, from: 1, to: 61, grade: 10 });

    expect(done.body.data.completedAt).toBeTruthy();
  });

  it('refuses a range beyond the matn and progress from a student', async () => {
    const created = await create(fx.teacher.token, {
      title: 'الأربعين',
      kind: 'matn',
      matnKey: 'nawawi40',
      totalUnits: 42
    });
    const id = created.body.data._id;
    await request(app)
      .post(`/api/competitions/${id}/join`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({});

    const tooFar = await request(app)
      .post(`/api/competitions/${id}/progress`)
      .set('Authorization', `Bearer ${fx.teacher.token}`)
      .send({ studentId: fx.student.id, from: 1, to: 50 });
    expect(tooFar.statusCode).toBe(400);

    const byStudent = await request(app)
      .post(`/api/competitions/${id}/progress`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({ studentId: fx.student.id, from: 1, to: 5 });
    expect(byStudent.statusCode).toBe(403);
  });

  it('creates an activity and records who is attending', async () => {
    const created = await create(fx.owner.token, {
      title: 'رحلة الدار السنوية',
      kind: 'activity',
      location: 'شاطئ البحر'
    });
    expect(created.statusCode).toBe(201);
    const id = created.body.data._id;

    await request(app)
      .post(`/api/competitions/${id}/join`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({ attending: false });

    const details = await request(app)
      .get(`/api/competitions/${id}`)
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(details.body.data.leaderboard[0].attending).toBe(false);
  });

  it('keeps a circle-scoped competition inside its circle', async () => {
    // حلقة فيها طالبنا، وطالب آخر خارجها
    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة النور', teacherId: fx.teacher.id });
    const groupId = g.body.data._id || g.body.data.id;
    await request(app)
      .post(`/api/groups/${groupId}/students`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });

    const outsider = await loginUser({
      phoneNumber: '+966500000009',
      name: 'سالم خالد يوسف الغريب'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    const created = await create(fx.owner.token, {
      title: 'مسابقة حلقة النور',
      kind: 'matn',
      matnKey: 'nawawi40',
      totalUnits: 42,
      groups: [groupId]
    });
    const id = created.body.data._id;

    // عضو الحلقة يراها (populate كان يكسر المقارنة فتختفي عن الجميع)
    const forMember = await request(app)
      .get('/api/competitions')
      .set('Authorization', `Bearer ${fx.student.token}`);
    expect(forMember.body.data.map((c) => c._id)).toContain(id);

    // ومن هو خارجها لا يراها ولا يفتحها بمعرّفها
    const forOutsider = await request(app)
      .get('/api/competitions')
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(forOutsider.body.data).toHaveLength(0);

    const peek = await request(app)
      .get(`/api/competitions/${id}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    expect(peek.statusCode).toBe(403);
  });

  it('will not enrol someone from outside the competition circles', async () => {
    const g = await request(app)
      .post('/api/groups')
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ name: 'حلقة الضحى', teacherId: fx.teacher.id });
    const groupId = g.body.data._id || g.body.data.id;

    // الطالب لم يُضمّ لهذه الحلقة، فلا يُضاف لمسابقتها ولو أرادت الإدارة —
    // وإلا ظهر في لوحة ترتيب لا يستطيع فتحها
    const created = await create(fx.owner.token, {
      title: 'مسابقة حلقة الضحى',
      kind: 'matn',
      matnKey: 'nawawi40',
      totalUnits: 42,
      groups: [groupId]
    });

    const res = await request(app)
      .post(`/api/competitions/${created.body.data._id}/join`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: [fx.student.id] });

    expect(res.statusCode).toBe(400);
  });

  it('refuses unit progress on an activity', async () => {
    const created = await create(fx.owner.token, {
      title: 'محاضرة الجمعة',
      kind: 'activity',
      location: 'قاعة الدار'
    });
    const id = created.body.data._id;
    await request(app)
      .post(`/api/competitions/${id}/join`)
      .set('Authorization', `Bearer ${fx.student.token}`)
      .send({});

    const res = await request(app)
      .post(`/api/competitions/${id}/progress`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentId: fx.student.id, from: 1, to: 5 });

    expect(res.statusCode).toBe(400);
  });

  it('refuses to enrol a list with no active member in it', async () => {
    const created = await create(fx.owner.token, {
      title: 'مسابقة البيقونية',
      kind: 'matn',
      matnKey: 'baiquniyyah',
      totalUnits: 34
    });
    const id = created.body.data._id;

    const res = await request(app)
      .post(`/api/competitions/${id}/join`)
      .set('Authorization', `Bearer ${fx.owner.token}`)
      .send({ studentIds: ['64b7f1c2a1b2c3d4e5f60718'] });

    expect(res.statusCode).toBe(400);
  });

  it('ends a competition so it leaves the list', async () => {
    const created = await create(fx.teacher.token, {
      title: 'مسابقة قصيرة',
      kind: 'matn',
      matnKey: 'nawawi40',
      totalUnits: 42
    });
    const id = created.body.data._id;

    const ended = await request(app)
      .delete(`/api/competitions/${id}`)
      .set('Authorization', `Bearer ${fx.teacher.token}`);
    expect(ended.statusCode).toBe(200);

    const list = await request(app)
      .get('/api/competitions')
      .set('Authorization', `Bearer ${fx.owner.token}`);
    expect(list.body.data).toHaveLength(0);
  });
  // ===== التعديل والانسحاب والحذف =====
  describe('تعديل المسابقة والانسحاب منها', () => {
    const matn = (token) => create(token, {
      title: 'الجزرية',
      kind: 'matn',
      matnKey: 'custom',
      unit: 'بيت',
      totalUnits: 107
    });

    it('lets the creator edit the title and the image', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;

      const res = await request(app)
        .put(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ title: 'المقدمة الجزرية', image: 'data:image/png;base64,AAA' });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.title).toBe('المقدمة الجزرية');
      expect(res.body.data.image).toContain('base64');
    });

    it('clears the image when an empty string is sent', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;
      await request(app).put(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ image: 'data:image/png;base64,AAA' });

      const res = await request(app).put(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ image: '' });

      expect(res.body.data.image).toBeNull();
    });

    it('closes editing to a student', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;

      const res = await request(app)
        .put(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.student.token}`)
        .send({ title: 'اسم آخر' });

      expect(res.statusCode).toBe(403);
    });

    // لا يُنقَص العدد دون ما بلغه مشترك: تقدّمه يصير فوق النهاية
    it('will not shrink the matn below what someone reached', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;
      await request(app).post(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.student.token}`).send({});
      await request(app).post(`/api/competitions/${id}/progress`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ studentId: fx.student.id, from: 1, to: 60 });

      const res = await request(app).put(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ totalUnits: 40 });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('60');
    });

    it('lets a student withdraw themselves', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;
      await request(app).post(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.student.token}`).send({});

      const res = await request(app)
        .delete(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.student.token}`);

      expect(res.statusCode).toBe(200);
      const list = await request(app).get('/api/competitions')
        .set('Authorization', `Bearer ${fx.student.token}`);
      expect(list.body.data[0].participants).toBe(0);
      expect(list.body.data[0].myEntry).toBeNull();
    });

    it('lets the creator withdraw someone else', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;
      await request(app).post(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.student.token}`).send({});

      const res = await request(app)
        .delete(`/api/competitions/${id}/join?studentId=${fx.student.id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`);

      expect(res.statusCode).toBe(200);
      const CompetitionEntry = require('../src/models/CompetitionEntry');
      expect(await CompetitionEntry.countDocuments({ competition: id }))
        .toBe(0);
    });

    // القائمة تحمل صور الجميع وتُجلب بعد كل فعل، فالحدّ يحرس التحديث
    it('refuses an oversized image', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;

      const res = await request(app)
        .put(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ image: `data:image/png;base64,${'A'.repeat(300001)}` });

      expect(res.statusCode).toBe(400);
    });

    // إنقاص العدد إلى ما بلغه مشترك يجعله مكتملاً — ويُختم إتمامه
    it('seals completion when the matn shrinks to someone reached', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;
      await request(app).post(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.student.token}`).send({});
      await request(app).post(`/api/competitions/${id}/progress`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ studentId: fx.student.id, from: 1, to: 60 });

      const res = await request(app).put(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`)
        .send({ totalUnits: 60 });

      expect(res.statusCode).toBe(200);
      const CompetitionEntry = require('../src/models/CompetitionEntry');
      const entry = await CompetitionEntry.findOne({ competition: id });
      expect(entry.completedAt).not.toBeNull();
    });

    it('refuses to withdraw someone else', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;
      await request(app).post(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.teacher.token}`).send({});

      const res = await request(app)
        .delete(`/api/competitions/${id}/join?studentId=${fx.teacher.id}`)
        .set('Authorization', `Bearer ${fx.student.token}`);

      expect(res.statusCode).toBe(403);
    });

    it('says so when withdrawing without being enrolled', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;

      const res = await request(app)
        .delete(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.student.token}`);

      expect(res.statusCode).toBe(404);
    });

    // الحذف النهائي يمحوها بمشتركيها، بخلاف «الإنهاء» الذي يُؤرشف
    it('wipes the competition and its entries when permanent', async () => {
      const id = (await matn(fx.teacher.token)).body.data._id;
      await request(app).post(`/api/competitions/${id}/join`)
        .set('Authorization', `Bearer ${fx.student.token}`).send({});

      const res = await request(app)
        .delete(`/api/competitions/${id}?permanent=true`)
        .set('Authorization', `Bearer ${fx.teacher.token}`);

      expect(res.statusCode).toBe(200);
      const after = await request(app).get(`/api/competitions/${id}`)
        .set('Authorization', `Bearer ${fx.teacher.token}`);
      expect(after.statusCode).toBe(404);
      const CompetitionEntry = require('../src/models/CompetitionEntry');
      expect(await CompetitionEntry.countDocuments({ competition: id }))
        .toBe(0);
    });
  });
});
