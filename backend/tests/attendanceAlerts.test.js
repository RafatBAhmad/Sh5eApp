const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const Notification = require('../src/models/Notification');
const User = require('../src/models/User');

/**
 * إشعارا الغياب والعلامة الضعيفة.
 *
 * يصلان الطالبَ ووليَّ أمره معاً: من غاب قد لا يفتح التطبيق أصلاً،
 * ومن نزلت علامته أولى الناس بمعرفتها بيتُه.
 */
describe('تنبيهات الحضور', () => {
  let fx;
  let groupId;
  let parent;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  /** انتظار الإشعارات: تُرسَل خارج المسار الحاسم فلا تنتظرها الاستجابة */
  const settle = () => new Promise((r) => setTimeout(r, 60));

  const mark = (records) =>
    auth(request(app).post('/api/attendance'), fx.owner).send({
      groupId,
      date: '2027-03-10',
      records
    });

  const notesFor = (userId, type) =>
    Notification.find({ recipient: userId, type }).lean();

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await auth(request(app).post('/api/groups'), fx.owner).send({
      name: 'حلقة الفجر',
      teacherId: fx.teacher.id
    });
    groupId = g.body.data._id;

    // ولي أمرٍ للطالب — الإشعار يصله كما يصل ابنه
    parent = await loginUser({
      phoneNumber: '+966500000099',
      name: 'والد محمد أديب عثمان'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${parent.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
    await User.findByIdAndUpdate(fx.student.id, { parentId: parent.user.id });

    await auth(request(app).post(`/api/groups/${groupId}/students`), fx.owner)
      .send({ studentIds: [fx.student.id] });
  });

  it('الغائب يُشعَر هو ووليّ أمره', async () => {
    const res = await mark([{ studentId: fx.student.id, status: 'absent' }]);
    expect(res.statusCode).toBe(200);
    await settle();

    const mine = await notesFor(fx.student.id, 'attendance_alert');
    expect(mine).toHaveLength(1);
    expect(mine[0].title).toContain('غياب');

    const his = await notesFor(parent.user.id, 'attendance_alert');
    expect(his).toHaveLength(1);
    expect(his[0].message).toContain('محمد');
  });

  it('الحاضر لا يُشعَر بغياب', async () => {
    await mark([{ studentId: fx.student.id, status: 'present' }]);
    await settle();
    expect(await notesFor(fx.student.id, 'attendance_alert')).toHaveLength(0);
  });

  it('العلامة دون الحدّ تُنبِّه الطالب ووليَّه', async () => {
    await mark([{
      studentId: fx.student.id,
      status: 'present',
      memorization: { amount: 'صفحة', grade: 40 }
    }]);
    await settle();

    const mine = await notesFor(fx.student.id, 'result_published');
    expect(mine).toHaveLength(1);
    expect(mine[0].message).toContain('40');
    expect(await notesFor(parent.user.id, 'result_published')).toHaveLength(1);
  });

  it('العلامة فوق الحدّ لا تُنبِّه', async () => {
    await mark([{
      studentId: fx.student.id,
      status: 'present',
      memorization: { amount: 'صفحة', grade: 95 }
    }]);
    await settle();
    expect(await notesFor(fx.student.id, 'result_published')).toHaveLength(0);
  });

  it('حدُّ صفرٍ يُطفئ التنبيه كما تُطفأ أوزان الأخطاء', async () => {
    await auth(request(app).put('/api/institutes/me/grading-rules'), fx.owner)
      .send({ lowScoreAlert: 0 });

    await mark([{
      studentId: fx.student.id,
      status: 'present',
      memorization: { amount: 'صفحة', grade: 10 }
    }]);
    await settle();
    expect(await notesFor(fx.student.id, 'result_published')).toHaveLength(0);
  });

  it('لا غياب ولا ضعف = لا إشعار أصلاً', async () => {
    const before = await Notification.countDocuments();
    await mark([{ studentId: fx.student.id, status: 'present' }]);
    await settle();
    expect(await Notification.countDocuments()).toBe(before);
  });

  it('الغياب لا يُنبَّه عليه بعلامةٍ أيضاً — الغائب لم يُسمّع', async () => {
    await mark([{
      studentId: fx.student.id,
      status: 'absent',
      memorization: { amount: 'صفحة', grade: 0 }
    }]);
    await settle();
    expect(await notesFor(fx.student.id, 'result_published')).toHaveLength(0);
    expect(await notesFor(fx.student.id, 'attendance_alert')).toHaveLength(1);
  });

  // الحلقة قد لا يكون لها اسمٌ مضبوط في بعض الدور — لا يسقط الإشعار لذلك
  it('لا يسقط الإشعار إن لم يكن للطالب وليّ', async () => {
    await User.findByIdAndUpdate(fx.student.id, { parentId: null });
    await mark([{ studentId: fx.student.id, status: 'absent' }]);
    await settle();
    expect(await notesFor(fx.student.id, 'attendance_alert')).toHaveLength(1);
  });
});
