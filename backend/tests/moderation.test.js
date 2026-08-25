const request = require('supertest');
const app = require('../src/server');
const User = require('../src/models/User');
const ChatReport = require('../src/models/ChatReport');
const Institute = require('../src/models/Institute');
const { loginUser, createInstituteFixture } = require('./helpers');

/** دارٌ ثانية بمالكها — الفخّ المشترك لا يقبل وسائط ويحجز أرقاماً بعينها */
async function secondDar() {
  const phone = '+970599111222';
  const owner = await loginUser({
    phoneNumber: phone,
    name: 'سعيد خالد سعيد الغريب'
  });
  const res = await request(app)
    .post('/api/institutes')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'دار أخرى للاختبار', description: 'دار ثانية' });
  const created = res.body.data;
  await Institute.findByIdAndUpdate(created._id || created.id, {
    approvalStatus: 'approved'
  });
  const refreshed = await loginUser({ phoneNumber: phone });
  return { owner: { ...refreshed, id: refreshed.user.id } };
}

/**
 * الإبلاغ والحظر — ما تشترطه المتاجر على كل تطبيقٍ فيه محتوىً ينشئه
 * المستخدمون: أن يبلّغ كلُّ عضوٍ عمّا يسيء إليه وأن يحجب من يسيء، وألا
 * يكون ذلك بيد إدارة الدار وحدها (فقد يكون المسيء هو المشرف).
 */
describe('الإبلاغ والحظر', () => {
  let fx;

  beforeEach(async () => {
    fx = await createInstituteFixture();
  });

  const as = (token, method, url) =>
    request(app)[method](url).set('Authorization', `Bearer ${token}`);

  describe('البلاغ', () => {
    it('lets an ordinary student report a message', async () => {
      const res = await as(fx.student.token, 'post', '/api/chat/reports')
        .send({
          chatId: 'room_1',
          messageId: 'msg_1',
          reportedUserId: fx.teacher.id,
          reason: 'harassment',
          messageText: 'نصّ مسيء'
        });

      expect(res.statusCode).toBe(201);
      const saved = await ChatReport.findOne({ messageId: 'msg_1' });
      expect(saved.reporter.toString()).toBe(fx.student.id.toString());
      expect(saved.status).toBe('pending');
      // لقطة النصّ محفوظة: صاحب الرسالة يملك حذفها فيضيع الدليل
      expect(saved.messageText).toBe('نصّ مسيء');
    });

    it('refuses an unknown reason', async () => {
      const res = await as(fx.student.token, 'post', '/api/chat/reports')
        .send({ chatId: 'room_1', reason: 'لأني لا أحبه' });
      expect(res.statusCode).toBe(400);
    });

    it('does not duplicate when the same message is reported twice', async () => {
      const body = {
        chatId: 'room_1',
        messageId: 'msg_2',
        reportedUserId: fx.teacher.id,
        reason: 'spam'
      };
      await as(fx.student.token, 'post', '/api/chat/reports').send(body);
      const again = await as(fx.student.token, 'post', '/api/chat/reports')
        .send(body);

      // لا نُفشله في وجهه — نطمئنه أنه سبق أن أبلغ
      expect(again.statusCode).toBe(200);
      expect(await ChatReport.countDocuments({ messageId: 'msg_2' })).toBe(1);
    });

    it('refuses reporting yourself', async () => {
      const res = await as(fx.student.token, 'post', '/api/chat/reports')
        .send({
          chatId: 'room_1',
          reportedUserId: fx.student.id,
          reason: 'other'
        });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('النظر في البلاغات', () => {
    const report = (extra = {}) => ChatReport.create({
      institute: fx.institute._id || fx.institute.id,
      reporter: fx.student.id,
      reportedUser: fx.teacher.id,
      chatId: 'room_1',
      messageId: `m_${Math.random()}`,
      reason: 'harassment',
      ...extra
    });

    it('shows the dar owner the reports of their dar', async () => {
      await report();

      const res = await as(fx.owner.token, 'get', '/api/chat/reports');

      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].reasonLabel).toBe('مضايقة أو إساءة');
      expect(res.body.pagination.pending).toBe(1);
    });

    it('closes the list to an ordinary student', async () => {
      const res = await as(fx.student.token, 'get', '/api/chat/reports');
      expect(res.statusCode).toBe(403);
    });

    it('records who reviewed a report and what was decided', async () => {
      const r = await report();

      const res = await as(fx.owner.token, 'patch', `/api/chat/reports/${r._id}`)
        .send({ status: 'actioned' });

      expect(res.statusCode).toBe(200);
      const after = await ChatReport.findById(r._id);
      expect(after.status).toBe('actioned');
      expect(after.reviewedBy.toString()).toBe(fx.owner.id.toString());
      expect(after.reviewedAt).toBeTruthy();
    });

    it('never lets one dar review another dar report', async () => {
      const other = await secondDar();
      const r = await report();

      const res = await as(other.owner.token, 'patch',
        `/api/chat/reports/${r._id}`).send({ status: 'dismissed' });

      expect(res.statusCode).toBe(404);
      expect((await ChatReport.findById(r._id)).status).toBe('pending');
    });
  });

  describe('الحظر', () => {
    it('blocks a member and lists them', async () => {
      const res = await as(fx.student.token, 'post',
        `/api/chat/block/${fx.teacher.id}`);

      expect(res.statusCode).toBe(200);
      const me = await User.findById(fx.student.id).select('blockedUsers');
      expect(me.blockedUsers.map(String)).toContain(fx.teacher.id.toString());

      const list = await as(fx.student.token, 'get', '/api/chat/block');
      expect(list.body.data).toHaveLength(1);
    });

    it('does not double-add when blocking twice', async () => {
      await as(fx.student.token, 'post', `/api/chat/block/${fx.teacher.id}`);
      await as(fx.student.token, 'post', `/api/chat/block/${fx.teacher.id}`);

      const me = await User.findById(fx.student.id).select('blockedUsers');
      expect(me.blockedUsers).toHaveLength(1);
    });

    it('refuses blocking yourself', async () => {
      const res = await as(fx.student.token, 'post',
        `/api/chat/block/${fx.student.id}`);
      expect(res.statusCode).toBe(400);
    });

    it('unblocks', async () => {
      await as(fx.student.token, 'post', `/api/chat/block/${fx.teacher.id}`);
      await as(fx.student.token, 'delete', `/api/chat/block/${fx.teacher.id}`);

      const me = await User.findById(fx.student.id).select('blockedUsers');
      expect(me.blockedUsers).toHaveLength(0);
    });

    // من مالك الدار: دليله يضمّ كل الأعضاء. ودليل الطالب مقصورٌ على
    // حلقته، وطالب الفخّ بلا حلقة فدليله فارغ أصلاً — فلا يُقاس به.
    // بيت القصيد: لولا هذا لكان الحظر إخفاءً في الواجهة يخترقه الإشعار
    it('stops push notifications from the blocked sender', async () => {
      const before = await as(fx.teacher.token, 'post', '/api/chat/notify')
        .send({ recipientIds: [fx.student.id], title: 'رسالة', chatId: 'c1' });
      expect(before.body.data.sent).toBe(1);

      await as(fx.student.token, 'post', `/api/chat/block/${fx.teacher.id}`);

      const after = await as(fx.teacher.token, 'post', '/api/chat/notify')
        .send({ recipientIds: [fx.student.id], title: 'رسالة', chatId: 'c1' });
      expect(after.body.data.sent).toBe(0);
    });

    it('puts pending reports first, however old they are', async () => {
      const inst = fx.institute._id || fx.institute.id;
      const make = (status, messageId) => ChatReport.create({
        institute: inst,
        reporter: fx.student.id,
        reportedUser: fx.teacher.id,
        chatId: 'room_1',
        messageId,
        reason: 'spam',
        status
      });
      // المعلَّق أقدمها: لو رُتّب بالحروف لوقع آخراً (actioned < pending)
      await make('pending', 'old_pending');
      await make('actioned', 'new_actioned');

      const res = await as(fx.owner.token, 'get', '/api/chat/reports?status=');

      expect(res.body.data[0].status).toBe('pending');
    });

    it('hides the blocked member from the chat directory', async () => {
      const has = (res) => res.body.data
        .some((m) => m._id.toString() === fx.teacher.id.toString());

      const before = await as(fx.owner.token, 'get', '/api/chat/directory');
      expect(has(before)).toBe(true);

      await as(fx.owner.token, 'post', `/api/chat/block/${fx.teacher.id}`);

      const after = await as(fx.owner.token, 'get', '/api/chat/directory');
      expect(has(after)).toBe(false);
    });
  });
});
