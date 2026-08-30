const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');

/**
 * مواعيد حلقات العضو القادمة — منها يُبنى عدّاد «كم بقي للحلقة».
 *
 * ويُطرح الملغى ويُحوَّل المؤجَّل إلى وقته الجديد: عدّادٌ يعدّ إلى لقاءٍ
 * أُلغي أسوأ من لا عدّاد.
 */
describe('مواعيد الحلقة القادمة', () => {
  let fx;
  let groupId;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const DAYS = [
    'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'
  ];

  // الغد تقويمياً — به يُضبط الجدول فيقع الموعد في النافذة يقيناً
  const tomorrow = () => {
    const d = new Date();
    return new Date(Date.UTC(
      d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  };
  const tomorrowISO = () => tomorrow().toISOString().slice(0, 10);
  const tomorrowDay = () => DAYS[tomorrow().getUTCDay()];

  const mine = (who) =>
    auth(request(app).get('/api/groups/my-sessions'), who);

  const decide = (body) =>
    auth(request(app).post(`/api/groups/${groupId}/cancel`), fx.teacher)
      .send({ date: tomorrowISO(), ...body });

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await auth(request(app).post('/api/groups'), fx.owner).send({
      name: 'حلقة الضحى',
      teacherId: fx.teacher.id,
      schedule: [{ day: tomorrowDay(), startTime: '16:00', endTime: '18:00' }]
    });
    groupId = g.body.data._id;
    await auth(request(app).post(`/api/groups/${groupId}/students`), fx.owner)
      .send({ studentIds: [fx.student.id] });
  });

  it('يعطي الطالب موعد حلقته بتاريخه ووقته', async () => {
    const res = await mine(fx.student);
    expect(res.statusCode).toBe(200);

    const slot = res.body.data.find((s) => s.date === tomorrowISO());
    expect(slot).toBeTruthy();
    expect(slot.groupName).toBe('حلقة الضحى');
    expect(slot.startTime).toBe('16:00');
    expect(slot.endTime).toBe('18:00');
    expect(slot.postponed).toBe(false);
  });

  it('المواعيد مرتّبة بالتاريخ ثم بالساعة', async () => {
    const { body } = await mine(fx.student);
    const keys = body.data.map((s) => `${s.date} ${s.startTime}`);
    expect(keys).toEqual([...keys].sort());
  });

  it('اللقاء الملغى لا موعد له', async () => {
    await decide({});
    const { body } = await mine(fx.student);
    expect(body.data.find((s) => s.date === tomorrowISO())).toBeUndefined();
  });

  it('المؤجَّل يأخذ وقته الجديد ويُعلَّم بأنه مؤجَّل', async () => {
    await decide({ postponedTo: '19:30' });
    const { body } = await mine(fx.student);

    const slot = body.data.find((s) => s.date === tomorrowISO());
    expect(slot.startTime).toBe('19:30');
    expect(slot.postponed).toBe(true);
    // النهاية القديمة لا تُحمل على البداية الجديدة: لقاءٌ أُجّل ساعتين
    // لا تنتهي ساعتُه الأصلية
    expect(slot.endTime).toBeNull();
  });

  it('من لا حلقة له لا مواعيد له', async () => {
    const outsider = await loginUser({
      phoneNumber: '+966500000033',
      name: 'زيد عامر ثابت الجديد'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ inviteCode: fx.institute.inviteCode });

    const res = await mine(outsider);
    expect(res.statusCode).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  // الشيخ ليس منتسباً لحلقته، وهو يحضرها كما يحضرها طلابه
  it('شيخ الحلقة يرى موعدها بلا انتسابٍ إليها', async () => {
    const { body } = await mine(fx.teacher);
    expect(body.data.find((s) => s.date === tomorrowISO())).toBeTruthy();
  });

  it('ولا يرى مواعيد حلقةٍ ليست له ولا هو فيها', async () => {
    const other = await loginUser({
      phoneNumber: '+966500000034',
      name: 'سالم فهد راشد المقرئ'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${other.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
    await auth(request(app).put(`/api/users/${other.user.id}/role`), fx.owner)
      .send({ role: 'teacher' });

    const res = await mine(other);
    expect(res.body.data).toEqual([]);
  });

  it('حلقةٌ بلا جدول لا تُنتج مواعيد', async () => {
    const g = await auth(request(app).post('/api/groups'), fx.owner).send({
      name: 'حلقة بلا موعد',
      teacherId: fx.teacher.id
    });
    const other = g.body.data._id;
    await auth(request(app).post(`/api/groups/${other}/students`), fx.owner)
      .send({ studentIds: [fx.student.id] });

    const { body } = await mine(fx.student);
    expect(body.data.every((s) => s.groupName === 'حلقة الضحى')).toBe(true);
  });
});
