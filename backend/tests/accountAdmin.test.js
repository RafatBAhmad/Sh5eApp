const request = require('supertest');
const app = require('../src/server');
const User = require('../src/models/User');
const Institute = require('../src/models/Institute');
const { loginUser, createInstituteFixture, TEST_PASSWORD } = require('./helpers');
const { purgeScheduledAccounts } = require('../src/jobs/subscriptionJob');

const ADMIN_PHONE = '+970590000001';
const DAY_MS = 24 * 60 * 60 * 1000;

/** إدارة الحسابات من لوحة المطوّر: تجميد، حذف مؤجَّل، حذف نهائي */
describe('Platform admin account management', () => {
  let admin;
  let target;

  beforeEach(async () => {
    admin = await loginUser({ phoneNumber: ADMIN_PHONE, name: 'مطور تطبيق شيخي الأول' });
    target = await loginUser({ phoneNumber: '+970592220001', name: 'مستخدم عادي بلا صلاحية' });
  });

  const auth = (req) => req.set('Authorization', `Bearer ${admin.token}`);

  describe('القائمة', () => {
    it('lists root accounts with their status', async () => {
      const res = await auth(request(app).get('/api/admin/accounts'));

      expect(res.statusCode).toBe(200);
      const me = res.body.data.find((u) => u._id === target.user.id);
      expect(me.name).toBe('مستخدم عادي بلا صلاحية');
      expect(me.isActive).toBe(true);
      expect(me.deletionScheduledFor).toBeNull();
    });

    it('filters by name or phone', async () => {
      const res = await auth(
        request(app).get('/api/admin/accounts').query({ search: '592220001' })
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0]._id).toBe(target.user.id);
    });

    it('marks the institute owner with the institutes they own', async () => {
      const fx = await createInstituteFixture();
      const res = await auth(
        request(app).get('/api/admin/accounts').query({ search: 'رأفت بشير' })
      );

      const owner = res.body.data.find((u) => u._id === fx.owner.id);
      expect(owner.ownedInstitutes).toEqual(['دار الاختبار']);
    });

    it('is closed to non platform admins', async () => {
      const res = await request(app)
        .get('/api/admin/accounts')
        .set('Authorization', `Bearer ${target.token}`);

      expect(res.statusCode).toBe(403);
    });

    /**
     * حالُ «شيخي AI» في القائمة — وبها يرى المطوّرُ أثرَ منحه.
     *
     * وبلا هذا يمنح رصيداً ولا يدري أوقع المنحُ أم لا، فيمنح مرّةً بعد
     * مرّة. وهي القطعةُ التي تُغلق آخرَ بابٍ كان مفتوحاً في الخادم بلا
     * زرٍّ يفتحه.
     */
    it('تُظهر رصيدَ شيخي AI واشتراكَه', async () => {
      const User = require('../src/models/User');

      const before = await auth(request(app).get('/api/admin/accounts'));
      const empty = before.body.data.find((u) => u._id === target.user.id);
      expect(empty.ai).toEqual(expect.objectContaining({
        allowed: false, creditMinutes: 0, subscribed: false
      }));

      await User.findByIdAndUpdate(target.user.id,
        { ai: { creditSeconds: 605 } });

      const after = await auth(request(app).get('/api/admin/accounts'));
      const rich = after.body.data.find((u) => u._id === target.user.id);
      expect(rich.ai.allowed).toBe(true);
      expect(rich.ai.creditMinutes).toBe(10);
    });

    it('واشتراكٌ انقضت مدّتُه لا يُعرَض اشتراكاً', async () => {
      const User = require('../src/models/User');
      await User.findByIdAndUpdate(target.user.id, {
        ai: {
          subscription: {
            status: 'active',
            expiresAt: new Date(Date.now() - 1000)
          }
        }
      });

      const res = await auth(request(app).get('/api/admin/accounts'));
      const me = res.body.data.find((u) => u._id === target.user.id);
      expect(me.ai.subscribed).toBe(false);
      expect(me.ai.expiresAt).toBeNull();
    });
  });

  describe('التجميد', () => {
    it('blocks the frozen user from using their token', async () => {
      const res = await auth(
        request(app).post(`/api/admin/accounts/${target.user.id}/freeze`)
      );
      expect(res.statusCode).toBe(200);

      const me = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${target.token}`);
      expect(me.statusCode).toBe(401);
    });

    it('restores access after unfreezing', async () => {
      await auth(request(app).post(`/api/admin/accounts/${target.user.id}/freeze`));
      await auth(request(app).post(`/api/admin/accounts/${target.user.id}/unfreeze`));

      const me = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${target.token}`);
      expect(me.statusCode).toBe(200);
    });

    it('refuses to freeze the platform admin themselves', async () => {
      const res = await auth(
        request(app).post(`/api/admin/accounts/${admin.user.id}/freeze`)
      );
      expect(res.statusCode).toBe(400);
    });
  });

  describe('الحذف المؤجَّل', () => {
    it('freezes now and schedules deletion 30 days out', async () => {
      const res = await auth(
        request(app).post(`/api/admin/accounts/${target.user.id}/request-deletion`)
      );

      expect(res.statusCode).toBe(200);
      const user = await User.findById(target.user.id);
      expect(user.isActive).toBe(false);
      const days = Math.round(
        (user.deletion.scheduledFor - Date.now()) / DAY_MS
      );
      expect(days).toBe(30);
    });

    it('cancels the request and reactivates the account', async () => {
      await auth(
        request(app).post(`/api/admin/accounts/${target.user.id}/request-deletion`)
      );
      const res = await auth(
        request(app).post(`/api/admin/accounts/${target.user.id}/cancel-deletion`)
      );

      expect(res.statusCode).toBe(200);
      const user = await User.findById(target.user.id);
      expect(user.isActive).toBe(true);
      expect(user.deletion.scheduledFor).toBeNull();
    });

    it('keeps the account until the deadline, then the job purges it', async () => {
      await auth(
        request(app).post(`/api/admin/accounts/${target.user.id}/request-deletion`)
      );

      // قبل الموعد: لا شيء يُحذف
      expect(await purgeScheduledAccounts()).toBe(0);
      expect(await User.findById(target.user.id)).not.toBeNull();

      // نُقدّم الموعد للماضي كما لو انقضت المهلة
      await User.updateOne(
        { _id: target.user.id },
        { $set: { 'deletion.scheduledFor': new Date(Date.now() - 1000) } }
      );

      expect(await purgeScheduledAccounts()).toBe(1);
      expect(await User.findById(target.user.id)).toBeNull();
    });
  });

  describe('الحذف النهائي الفوري', () => {
    it('removes the account and frees its phone number', async () => {
      const res = await auth(
        request(app).delete(`/api/admin/accounts/${target.user.id}`)
      );

      expect(res.statusCode).toBe(200);
      expect(await User.findById(target.user.id)).toBeNull();

      // الرقم صار متاحاً للتسجيل من جديد
      const again = await loginUser({
        phoneNumber: '+970592220001',
        name: 'مستخدم جديد بعد الحذف'
      });
      expect(again.user.name).toBe('مستخدم جديد بعد الحذف');
    });

    it('deletes the institute owned by that account', async () => {
      const fx = await createInstituteFixture();
      const instituteId = fx.institute._id || fx.institute.id;

      const res = await auth(
        request(app).delete(`/api/admin/accounts/${fx.owner.id}`)
      );

      expect(res.statusCode).toBe(200);
      expect(await Institute.findById(instituteId)).toBeNull();
      // بقية الأعضاء تبقى حساباتهم
      expect(await User.findById(fx.student.id)).not.toBeNull();
    });

    it('refuses to delete the platform admin themselves', async () => {
      const res = await auth(
        request(app).delete(`/api/admin/accounts/${admin.user.id}`)
      );
      expect(res.statusCode).toBe(400);
      expect(await User.findById(admin.user.id)).not.toBeNull();
    });
  });

  describe('فاتورة الدار في قائمة الدور', () => {
    it('returns per-plan member price, count, months and total', async () => {
      await createInstituteFixture();

      await auth(request(app).put('/api/admin/settings')).send({
        pricing: {
          monthly: { pricePerMember: 5, currency: 'ILS' },
          semiannual: { pricePerMember: 5 },
          yearly: { pricePerMember: 5 }
        },
        minimumCharge: 0
      }).then((r) => expect(r.statusCode).toBe(200));

      const res = await auth(request(app).get('/api/admin/institutes'));
      const inst = res.body.data.find((i) => i.name === 'دار الاختبار');

      // الدار فيها مدير وشيخ وطالب — الفوترة على الأعضاء كلهم
      expect(inst.studentsCount).toBe(1);
      expect(inst.membersCount).toBe(3);
      expect(inst.quotes.monthly.pricePerMember).toBe(5);
      expect(inst.quotes.monthly.members).toBe(3);
      expect(inst.quotes.monthly.months).toBe(1);
      expect(inst.quotes.monthly.total).toBe(15);
      expect(inst.quotes.yearly.total).toBe(5 * 3 * 12);
    });
  });
});

/** كلمة السر ليست إلزامية لكنها ممكنة — تكرار مقصود للتوثيق */
describe('Created account can sign in', () => {
  it('logs in with the password set by the platform admin', async () => {
    const admin = await loginUser({
      phoneNumber: ADMIN_PHONE,
      name: 'مطور تطبيق شيخي الأول'
    });

    await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        name: 'حساب بكلمة سر',
        phoneNumber: '+970592220099',
        password: TEST_PASSWORD
      });

    const login = await request(app)
      .post('/api/auth/login')
      .send({ phoneNumber: '+970592220099', password: TEST_PASSWORD });

    expect(login.statusCode).toBe(200);
  });
});
