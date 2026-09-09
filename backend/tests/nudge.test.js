const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');
const Notification = require('../src/models/Notification');
const User = require('../src/models/User');

/**
 * التنبيه اليدويّ: زرٌّ يُكبَس متى شاء صاحبه.
 *
 * الإشعارات كلُّها كانت تلقائية تقع عند حدثها ثم تنقضي: يُحجز التسميع
 * فيصل إشعارٌ واحد، ثم يمرّ أسبوع فينساه الطالب ولا يملك الشيخ أن
 * يُذكِّره إلا أن يعدّل الموعد ليصل إشعارُ التعديل — فيُفسد الموعد
 * ليُنبِّه عليه.
 */
describe('التنبيه اليدويّ', () => {
  let fx;
  let groupId;
  let parent;

  const auth = (req, who) => req.set('Authorization', `Bearer ${who.token}`);

  const nudge = (who, payload) =>
    auth(request(app).post('/api/notifications/nudge'), who).send(payload);

  const notesFor = (userId) =>
    Notification.find({ recipient: userId, type: 'general' }).lean();

  beforeEach(async () => {
    fx = await createInstituteFixture();

    const g = await auth(request(app).post('/api/groups'), fx.owner).send({
      name: 'حلقة العصر',
      teacherId: fx.teacher.id
    });
    groupId = g.body.data._id;
    await auth(request(app).post(`/api/groups/${groupId}/students`), fx.owner)
      .send({ studentIds: [fx.student.id] });

    parent = await loginUser({
      phoneNumber: '+966500000055',
      name: 'والد محمد أديب عثمان'
    });
    await request(app)
      .post('/api/institutes/join')
      .set('Authorization', `Bearer ${parent.token}`)
      .send({ inviteCode: fx.institute.inviteCode });
    await User.findByIdAndUpdate(fx.student.id, { parentId: parent.user.id });
  });

  describe('التنبيه على طالب', () => {
    it('يصل الطالبَ ووليَّه بنصٍّ تلقائي', async () => {
      const res = await nudge(fx.owner, {
        subject: 'student',
        id: fx.student.id
      });
      expect(res.statusCode).toBe(200);

      const mine = await notesFor(fx.student.id);
      expect(mine).toHaveLength(1);
      expect(mine[0].message).toContain('محمد');
      expect(await notesFor(parent.user.id)).toHaveLength(1);
    });

    it('النصّ المكتوب يُقدَّم على التلقائي', async () => {
      await nudge(fx.owner, {
        subject: 'student',
        id: fx.student.id,
        title: 'راجع جزء عمّ',
        body: 'لك تسميع بعد غد فاستعدّ'
      });
      const mine = await notesFor(fx.student.id);
      expect(mine[0].title).toBe('راجع جزء عمّ');
      expect(mine[0].message).toContain('بعد غد');
    });

    it('يُكبَس مرّتين فيصل مرّتين — التكرار هو المقصود', async () => {
      await nudge(fx.owner, { subject: 'student', id: fx.student.id });
      await nudge(fx.owner, { subject: 'student', id: fx.student.id });
      expect(await notesFor(fx.student.id)).toHaveLength(2);
    });

    it('شيخُ حلقته يُنبِّهه', async () => {
      const res = await nudge(fx.teacher, {
        subject: 'student',
        id: fx.student.id
      });
      expect(res.statusCode).toBe(200);
    });

    it('شيخٌ ليس شيخَه لا يُنبِّهه', async () => {
      const other = await loginUser({
        phoneNumber: '+966500000056',
        name: 'سالم فهد راشد المقرئ'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ inviteCode: fx.institute.inviteCode });
      await auth(request(app).put(`/api/users/${other.user.id}/role`), fx.owner)
        .send({ role: 'teacher' });

      const res = await nudge(other, { subject: 'student', id: fx.student.id });
      expect(res.statusCode).toBe(403);
    });

    it('من ليس في الدار لا يُنبَّه', async () => {
      const outsider = await loginUser({
        phoneNumber: '+966500000057',
        name: 'غريب بعيد نائي الدار'
      });
      const res = await nudge(fx.owner, {
        subject: 'student',
        id: outsider.user.id
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('التنبيه على حلقة', () => {
    it('يصل أعضاءها وأولياءهم', async () => {
      const res = await nudge(fx.teacher, { subject: 'group', id: groupId });
      expect(res.statusCode).toBe(200);
      expect(await notesFor(fx.student.id)).toHaveLength(1);
      expect(await notesFor(parent.user.id)).toHaveLength(1);
    });

    it('الطالبُ يُساق إلى الحلقة، ووليُّه إلى تقرير ابنه', async () => {
      await nudge(fx.teacher, { subject: 'group', id: groupId });

      const [mine] = await notesFor(fx.student.id);
      expect(mine.data.deepLink).toBe(`/groups/${groupId}`);

      // صفحةُ الحلقة محجوبةٌ عن الوليّ، فسَوقُه إليها ضغطةٌ تنتهي إلى منع
      const [his] = await notesFor(parent.user.id);
      expect(his.data.deepLink).toBe(`/reports/student/${fx.student.id}`);
      expect(his.title).toContain('محمد');
    });

    it('مشرفُ الدار عَلِقت به الحلقةُ لا يُنبَّه برسالة شيخها', async () => {
      // مشرفٌ أُسندت إليه الحلقة في عضويّته — والإسنادُ مباحٌ لكلّ دور
      const admin = await loginUser({
        phoneNumber: '+966500000060',
        name: 'خالد وليد ناصر المشرف'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ inviteCode: fx.institute.inviteCode });
      await auth(request(app).put(`/api/users/${admin.user.id}/role`), fx.owner)
        .send({ role: 'admin' });
      await auth(request(app).put(`/api/users/${admin.user.id}`), fx.owner)
        .send({ groupIds: [groupId] });

      await nudge(fx.teacher, { subject: 'group', id: groupId });
      expect(await notesFor(admin.user.id)).toHaveLength(0);
      // ولم يُحرَم الطلابُ من أجله
      expect(await notesFor(fx.student.id)).toHaveLength(1);
    });

    it('وليٌّ له ابنان في الحلقة يُنبَّه مرّةً بلا وجهةٍ لأحدهما', async () => {
      const brother = await loginUser({
        phoneNumber: '+966500000061',
        name: 'أنس محمد أديب عثمان'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${brother.token}`)
        .send({ inviteCode: fx.institute.inviteCode });
      await auth(request(app).post(`/api/groups/${groupId}/students`), fx.owner)
        .send({ studentIds: [brother.user.id] });
      await User.findByIdAndUpdate(brother.user.id, {
        parentId: parent.user.id
      });

      await nudge(fx.teacher, { subject: 'group', id: groupId });

      const his = await notesFor(parent.user.id);
      expect(his).toHaveLength(1);
      // و`data` نفسُها تغيب لا تُكتب فارغةً: منغوس لا يحفظ `{}` في حقل
      // `Mixed`. والمقصودُ ألّا تكون ثَمَّ وجهة، وغيابُ الحقل كلِّه أبلغُ
      expect(his[0].data?.deepLink).toBeFalsy();
      expect(his[0].title).toContain('محمد');
      expect(his[0].title).toContain('أنس');
    });

    it('النصّ المكتوب يبلغ الوليَّ كما بلغ ابنَه', async () => {
      await nudge(fx.teacher, {
        subject: 'group',
        id: groupId,
        body: 'التسميع غداً بعد العصر'
      });
      const [his] = await notesFor(parent.user.id);
      expect(his.message).toBe('التسميع غداً بعد العصر');
    });

    it('لا يصل المرسِلَ نفسه', async () => {
      await nudge(fx.teacher, { subject: 'group', id: groupId });
      expect(await notesFor(fx.teacher.id)).toHaveLength(0);
    });

    it('لا يُنبِّه على حلقةٍ ليست له', async () => {
      const other = await loginUser({
        phoneNumber: '+966500000058',
        name: 'عمر ياسر حامد الأمين'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ inviteCode: fx.institute.inviteCode });
      await auth(request(app).put(`/api/users/${other.user.id}/role`), fx.owner)
        .send({ role: 'teacher' });

      const res = await nudge(other, { subject: 'group', id: groupId });
      expect(res.statusCode).toBe(403);
    });
  });

  describe('التنبيه على تسميع', () => {
    let recitationId;

    beforeEach(async () => {
      const res = await auth(request(app).post('/api/recitations'), fx.owner)
        .send({
          studentId: fx.student.id,
          teacherId: fx.teacher.id,
          parts: [{ partNumber: 30 }],
          scheduledDate: '2027-05-20',
          scheduledTime: '09:30'
        });
      recitationId = res.body.data._id;
      await Notification.deleteMany({});
    });

    it('يصل الطرفين ووليَّ الطالب بموعد الجلسة', async () => {
      const res = await nudge(fx.teacher, {
        subject: 'recitation',
        id: recitationId
      });
      expect(res.statusCode).toBe(200);

      const mine = await notesFor(fx.student.id);
      expect(mine).toHaveLength(1);
      expect(mine[0].message).toContain('09:30');
      expect(await notesFor(parent.user.id)).toHaveLength(1);
    });

    it('الطالب نفسه يُنبِّه شيخَه بموعده', async () => {
      const res = await nudge(fx.student, {
        subject: 'recitation',
        id: recitationId
      });
      expect(res.statusCode).toBe(200);
      expect(await notesFor(fx.teacher.id)).toHaveLength(1);
    });

    it('من ليس طرفاً فيها ولا مديراً لا يُنبِّه', async () => {
      const other = await loginUser({
        phoneNumber: '+966500000059',
        name: 'زيد عامر ثابت الطالب'
      });
      await request(app)
        .post('/api/institutes/join')
        .set('Authorization', `Bearer ${other.token}`)
        .send({ inviteCode: fx.institute.inviteCode });

      const res = await nudge(other, {
        subject: 'recitation',
        id: recitationId
      });
      expect(res.statusCode).toBe(403);
    });
  });

  it('موضوعٌ ليس من المواضيع مردود', async () => {
    const res = await nudge(fx.owner, { subject: 'الدار', id: fx.student.id });
    expect(res.statusCode).toBe(400);
  });
});
