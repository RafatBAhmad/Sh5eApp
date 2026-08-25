const request = require('supertest');
const app = require('../src/server');
const User = require('../src/models/User');
const Institute = require('../src/models/Institute');
const Recitation = require('../src/models/Recitation');
const RefreshToken = require('../src/models/RefreshToken');
const ChatMedia = require('../src/models/ChatMedia');
const ChatReport = require('../src/models/ChatReport');
const {
  loginUser,
  createInstituteFixture,
  TEST_PASSWORD
} = require('./helpers');

/**
 * حذف الحساب الذاتي — متطلّب App Store 5.1.1(v).
 * المستخدم يجب أن يستطيع حذف حسابه من داخل التطبيق، لا تعطيله فقط.
 */
describe('Self-service account deletion', () => {
  describe('المعاينة قبل الحذف', () => {
    it('lists profiles and shows no owned institutes for a plain user', async () => {
      const user = await loginUser({
        phoneNumber: '+970591111101',
        name: 'مستخدم عادي بلا صلاحية'
      });

      const res = await request(app)
        .get('/api/auth/delete-account/preview')
        .set('Authorization', `Bearer ${user.token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.profiles).toEqual(['مستخدم عادي بلا صلاحية']);
      expect(res.body.data.ownedInstitutes).toEqual([]);
      expect(res.body.data.requiresPassword).toBe(true);
      expect(res.body.data.confirmWord).toBe('حذف');
    });

    it('warns the owner about the institute and its members', async () => {
      const fx = await createInstituteFixture();

      const res = await request(app)
        .get('/api/auth/delete-account/preview')
        .set('Authorization', `Bearer ${fx.owner.token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.ownedInstitutes).toEqual(['دار الاختبار']);
      // الشيخ والطالب — حسابهما يبقى لكن بيانات الدار تُحذف
      expect(res.body.data.affectedMembers).toBe(2);
    });
  });

  describe('حماية من الحذف بالخطأ', () => {
    it('rejects a wrong confirmation word', async () => {
      const user = await loginUser({
        phoneNumber: '+970591111102',
        name: 'مستخدم عام بلا دور'
      });

      const res = await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ confirm: 'نعم', password: TEST_PASSWORD });

      expect(res.statusCode).toBe(400);
      expect(await User.findById(user.user.id)).not.toBeNull();
    });

    it('rejects a wrong password', async () => {
      const user = await loginUser({
        phoneNumber: '+970591111103',
        name: 'مستخدم عام بلا دور'
      });

      const res = await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ confirm: 'حذف', password: 'wrong-password' });

      expect(res.statusCode).toBe(401);
      expect(await User.findById(user.user.id)).not.toBeNull();
    });

    it('requires authentication', async () => {
      const res = await request(app)
        .post('/api/auth/delete-account')
        .send({ confirm: 'حذف' });

      expect(res.statusCode).toBe(401);
    });
  });

  describe('الحذف الفعلي', () => {
    it('removes the user, their profiles and their sessions', async () => {
      const user = await loginUser({
        phoneNumber: '+970591111104',
        name: 'صاحب الحساب الأول الكريم'
      });

      await request(app)
        .post('/api/auth/profiles')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'عبدالله رأفت بشير أحمد' });

      expect(await User.countDocuments({ accountOwner: user.user.id })).toBe(1);

      const res = await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ confirm: 'حذف', password: TEST_PASSWORD });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.profiles).toBe(2);

      // الحساب والملف الفرعي اختفيا فعلاً — لا تعطيل ولا isActive:false
      expect(await User.findById(user.user.id)).toBeNull();
      expect(await User.countDocuments({ accountOwner: user.user.id })).toBe(0);
      expect(await RefreshToken.countDocuments({ user: user.user.id })).toBe(0);

      // والتوكن القديم لم يعد يعمل
      const after = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${user.token}`);
      expect(after.statusCode).toBe(401);
    });

    it('lets the same phone number register again afterwards', async () => {
      const phone = '+970591111105';
      const first = await loginUser({ phoneNumber: phone, name: 'أحمد سالم أول العابد' });

      await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${first.token}`)
        .send({ confirm: 'حذف', password: TEST_PASSWORD });

      const second = await loginUser({ phoneNumber: phone, name: 'خالد سالم ثاني العابد' });
      expect(second.user.name).toBe('خالد سالم ثاني العابد');
      expect(second.user.id).not.toBe(first.user.id);
    });

    it('purges the owned institute but keeps other members accounts', async () => {
      const fx = await createInstituteFixture();
      const instituteId = fx.institute._id || fx.institute.id;

      const res = await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ confirm: 'حذف', password: TEST_PASSWORD });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.institutes).toEqual(['دار الاختبار']);

      expect(await Institute.findById(instituteId)).toBeNull();
      expect(await Recitation.countDocuments({ institute: instituteId })).toBe(0);

      // حسابا الشيخ والطالب باقيان — بلا عضوية في الدار المحذوفة
      const teacher = await User.findById(fx.teacher.id);
      const student = await User.findById(fx.student.id);
      expect(teacher).not.toBeNull();
      expect(student).not.toBeNull();
      expect(teacher.memberships).toHaveLength(0);
      expect(student.memberships).toHaveLength(0);
      expect(student.institute).toBeNull();
    });

    // وسائط المحادثة أثقل ما في القاعدة. لو نجت من الحذف لبقيت إلى
    // الأبد: لا دار تُنسب إليها ولا واجهة تصل إليها — ونكون قد وعدنا
    // في سياسة الخصوصية بحذفٍ لم يقع.
    it('deletes the chat media of a purged institute', async () => {
      const fx = await createInstituteFixture();
      const instituteId = fx.institute._id || fx.institute.id;

      await ChatMedia.create({
        institute: instituteId,
        uploadedBy: fx.student.id,
        chatId: 'room-1',
        kind: 'image',
        contentType: 'image/jpeg',
        size: 1024,
        accessKey: 'k1',
        data: Buffer.from('x')
      });

      await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${fx.owner.token}`)
        .send({ confirm: 'حذف', password: TEST_PASSWORD });

      expect(await ChatMedia.countDocuments({ institute: instituteId })).toBe(0);
    });

    it('deletes media a leaving member uploaded, keeping the rest', async () => {
      const fx = await createInstituteFixture();
      const instituteId = fx.institute._id || fx.institute.id;

      await ChatMedia.create({
        institute: instituteId,
        uploadedBy: fx.student.id,
        chatId: 'room-1',
        kind: 'voice',
        contentType: 'audio/mp4',
        size: 2048,
        accessKey: 'k2',
        data: Buffer.from('x')
      });
      await ChatMedia.create({
        institute: instituteId,
        uploadedBy: fx.teacher.id,
        chatId: 'room-1',
        kind: 'image',
        contentType: 'image/jpeg',
        size: 512,
        accessKey: 'k3',
        data: Buffer.from('y')
      });

      await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${fx.student.token}`)
        .send({ confirm: 'حذف', password: TEST_PASSWORD });

      // ملفّه هو وحده — ووسائط الدار الباقية لم تُمسّ
      expect(await ChatMedia.countDocuments({ uploadedBy: fx.student.id })).toBe(0);
      expect(await ChatMedia.countDocuments({ uploadedBy: fx.teacher.id })).toBe(1);
    });

    // البلاغات فيها نصوص رسائل، وقوائم الحظر تحمل معرّفات. فلو نجا منها
    // شيءٌ بعد الحذف لبقي أثر العضو في قاعدةٍ يُفترض أنه غادرها.
    it('clears the reports and block lists of a deleted member', async () => {
      const fx = await createInstituteFixture();
      const instituteId = fx.institute._id || fx.institute.id;

      // بلاغٌ منه، وبلاغٌ عليه، وحظرٌ أوقعه غيره عليه
      await ChatReport.create({
        institute: instituteId,
        reporter: fx.student.id,
        reportedUser: fx.teacher.id,
        chatId: 'room_1',
        messageId: 'by_student',
        reason: 'spam'
      });
      await ChatReport.create({
        institute: instituteId,
        reporter: fx.teacher.id,
        reportedUser: fx.student.id,
        reportedName: 'محمد أديب عثمان الأحمد',
        chatId: 'room_1',
        messageId: 'against_student',
        reason: 'harassment'
      });
      await User.updateOne(
        { _id: fx.teacher.id },
        { $addToSet: { blockedUsers: fx.student.id } }
      );

      await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${fx.student.token}`)
        .send({ confirm: 'حذف', password: TEST_PASSWORD });

      // بلاغه هو ذهب معه
      expect(await ChatReport.countDocuments({ messageId: 'by_student' })).toBe(0);
      // والبلاغ عليه بقي للإدارة، بلا ارتباطٍ بحسابٍ لم يعد موجوداً
      const against = await ChatReport.findOne({ messageId: 'against_student' });
      expect(against).not.toBeNull();
      expect(against.reportedUser).toBeNull();
      expect(against.reportedName).toBe('محمد أديب عثمان الأحمد');
      // ولا بقي معرّفه في قائمة حظر غيره
      const teacher = await User.findById(fx.teacher.id).select('blockedUsers');
      expect(teacher.blockedUsers).toHaveLength(0);
    });

    it('lets a member delete their account without touching the institute', async () => {
      const fx = await createInstituteFixture();
      const instituteId = fx.institute._id || fx.institute.id;

      const res = await request(app)
        .post('/api/auth/delete-account')
        .set('Authorization', `Bearer ${fx.student.token}`)
        .send({ confirm: 'حذف', password: TEST_PASSWORD });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.institutes).toEqual([]);

      expect(await User.findById(fx.student.id)).toBeNull();
      expect(await Institute.findById(instituteId)).not.toBeNull();
      expect(await User.findById(fx.owner.id)).not.toBeNull();
    });
  });
});
