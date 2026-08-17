const request = require('supertest');
const app = require('../src/server');
const Institute = require('../src/models/Institute');
const PlatformSettings = require('../src/models/PlatformSettings');
const { loginUser, createInstituteFixture } = require('./helpers');
const {
  notifyExpiringSoon,
  startGracePeriods,
  suspendAfterGrace,
  purgeScheduledDeletions
} = require('../src/jobs/subscriptionJob');

const ADMIN_PHONE = '+970590000001';
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

describe('Subscriptions & platform settings', () => {
  let admin;

  beforeEach(async () => {
    admin = await loginUser({ phoneNumber: ADMIN_PHONE, name: 'مطور تطبيق شيخي الأول' });
  });

  describe('إعدادات المنصة والأسعار', () => {
    it('returns defaults then persists updated pricing', async () => {
      const first = await request(app)
        .get('/api/admin/settings')
        .set('Authorization', `Bearer ${admin.token}`);

      expect(first.statusCode).toBe(200);
      expect(first.body.data.trialDays).toBe(7);
      expect(first.body.data.graceHours).toBe(72);
      expect(first.body.data.deletionGraceDays).toBe(30);
      expect(first.body.data.contactWhatsapp).toBe('+970598662581');

      const upd = await request(app)
        .put('/api/admin/settings')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          pricing: { monthly: { pricePerMember: 2, currency: 'ILS' } },
          trialDays: 14
        });

      expect(upd.statusCode).toBe(200);
      expect(upd.body.data.pricing.monthly.pricePerMember).toBe(2);
      expect(upd.body.data.trialDays).toBe(14);
    });

    it('rejects a negative price', async () => {
      const res = await request(app)
        .put('/api/admin/settings')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ pricing: { monthly: { pricePerMember: -5 } } });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('التجربة المجانية عند الموافقة', () => {
    it('grants a 7-day trial when the institute is approved', async () => {
      const fixture = await createInstituteFixture();
      // نُرجع الدار لحالة الانتظار كي نختبر مسار الموافقة
      await Institute.findByIdAndUpdate(fixture.institute._id, {
        approvalStatus: 'pending',
        'subscription.plan': 'trial',
        'subscription.expiresAt': null
      });

      const res = await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/approve`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(res.statusCode).toBe(200);
      const inst = await Institute.findById(fixture.institute._id);
      expect(inst.subscription.plan).toBe('trial');
      expect(inst.subscription.expiresAt).toBeTruthy();
      const days = Math.round(
        (inst.subscription.expiresAt - inst.subscription.startedAt) / DAY_MS
      );
      expect(days).toBe(7);
    });
  });

  describe('تفعيل الباقات', () => {
    it('monthly plan sets an expiry one month out', async () => {
      const fixture = await createInstituteFixture();

      const res = await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/activate`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ plan: 'monthly', amountPaid: 50 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.plan).toBe('monthly');
      expect(res.body.data.expiresAt).toBeTruthy();
      expect(res.body.data.daysRemaining).toBeGreaterThan(25);
    });

    it('semiannual plan sets an expiry six months out', async () => {
      const fixture = await createInstituteFixture();

      const res = await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/activate`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ plan: 'semiannual', amountPaid: 250 });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.plan).toBe('semiannual');
      expect(res.body.data.daysRemaining).toBeGreaterThan(175);
      expect(res.body.data.daysRemaining).toBeLessThan(190);
    });

    it('free grant has no expiry and stays active', async () => {
      const fixture = await createInstituteFixture();

      const res = await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/activate`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ plan: 'free' });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.expiresAt).toBeNull();
      expect(res.body.data.daysRemaining).toBeNull();
      expect(res.body.data.isActive).toBe(true);
    });

    it('rejects an unknown plan', async () => {
      const fixture = await createInstituteFixture();
      const res = await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/activate`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ plan: 'lifetime' });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('التجميد وفك التجميد', () => {
    it('freezing blocks institute activity and unfreezing restores it', async () => {
      const fixture = await createInstituteFixture();

      await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/freeze`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);

      const blocked = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(blocked.statusCode).toBe(403);
      expect(blocked.body.code).toBe('SUBSCRIPTION_EXPIRED');

      await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/unfreeze`)
        .set('Authorization', `Bearer ${admin.token}`)
        .expect(200);

      const ok = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(ok.statusCode).toBe(200);
    });
  });

  describe('الحذف المؤجَّل', () => {
    it('schedules deletion 30 days out and freezes the institute', async () => {
      const fixture = await createInstituteFixture();

      const res = await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/request-deletion`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(res.statusCode).toBe(200);
      const inst = await Institute.findById(fixture.institute._id);
      expect(inst.subscription.status).toBe('suspended');
      expect(inst.subscription.suspendReason).toBe('pending_deletion');
      const days = Math.round(
        (inst.deletion.scheduledFor - inst.deletion.requestedAt) / DAY_MS
      );
      expect(days).toBe(30);

      // الوصول محجوب برمز مخصّص لحالة الحذف
      const blocked = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(blocked.body.code).toBe('INSTITUTE_PENDING_DELETION');
    });

    it('cancelling deletion clears the schedule', async () => {
      const fixture = await createInstituteFixture();
      await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/request-deletion`)
        .set('Authorization', `Bearer ${admin.token}`);

      const res = await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/cancel-deletion`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(res.statusCode).toBe(200);
      const inst = await Institute.findById(fixture.institute._id);
      expect(inst.deletion.scheduledFor).toBeNull();
      // تبقى مجمّدة يدوياً حتى يفكّ المطوّر التجميد
      expect(inst.subscription.status).toBe('suspended');
      expect(inst.subscription.suspendReason).toBe('manual');
    });

    it('purges institutes whose deletion date has passed', async () => {
      const fixture = await createInstituteFixture();
      await Institute.findByIdAndUpdate(fixture.institute._id, {
        'deletion.requestedAt': new Date(Date.now() - 31 * DAY_MS),
        'deletion.scheduledFor': new Date(Date.now() - DAY_MS)
      });

      const purged = await purgeScheduledDeletions();

      expect(purged).toBe(1);
      expect(await Institute.findById(fixture.institute._id)).toBeNull();
    });
  });

  describe('دورة المهام: التنبيه ثم المهلة ثم التجميد', () => {
    it('sends one expiry notice for subscriptions ending within 3 days', async () => {
      const fixture = await createInstituteFixture();
      await Institute.findByIdAndUpdate(fixture.institute._id, {
        'subscription.status': 'active',
        'subscription.expiresAt': new Date(Date.now() + 2 * DAY_MS),
        'subscription.expiryNoticeSentAt': null
      });

      const settings = await PlatformSettings.get();
      expect(await notifyExpiringSoon(settings)).toBe(1);
      // لا يُكرَّر التنبيه لنفس الاشتراك
      expect(await notifyExpiringSoon(settings)).toBe(0);
    });

    it('expired subscription enters grace and stays usable until it lapses', async () => {
      const fixture = await createInstituteFixture();
      await Institute.findByIdAndUpdate(fixture.institute._id, {
        'subscription.status': 'active',
        'subscription.expiresAt': new Date(Date.now() - HOUR_MS),
        'subscription.graceUntil': null
      });

      const settings = await PlatformSettings.get();
      expect(await startGracePeriods(settings)).toBe(1);

      const inGrace = await Institute.findById(fixture.institute._id);
      expect(inGrace.subscription.status).toBe('grace');
      expect(inGrace.isSubscriptionActive()).toBe(true);

      // داخل المهلة: الدار ما زالت تعمل
      const stillOk = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(stillOk.statusCode).toBe(200);
    });

    it('suspends automatically once the grace period lapses', async () => {
      const fixture = await createInstituteFixture();
      await Institute.findByIdAndUpdate(fixture.institute._id, {
        'subscription.status': 'grace',
        'subscription.expiresAt': new Date(Date.now() - 4 * DAY_MS),
        'subscription.graceUntil': new Date(Date.now() - HOUR_MS)
      });

      expect(await suspendAfterGrace()).toBe(1);

      const inst = await Institute.findById(fixture.institute._id);
      expect(inst.subscription.status).toBe('suspended');
      expect(inst.subscription.suspendReason).toBe('expired');

      const blocked = await request(app)
        .get('/api/recitations')
        .set('Authorization', `Bearer ${fixture.owner.token}`);
      expect(blocked.statusCode).toBe(403);
    });
  });

  describe('الفوترة لكل عضو', () => {
    // الفاتورة = الأعضاء × سعر العضو شهرياً × أشهر الباقة
    const setPrice = (token, perMember, minimum = 0) =>
      request(app)
        .put('/api/admin/settings')
        .set('Authorization', `Bearer ${token}`)
        .send({
          pricing: {
            monthly: { pricePerMember: perMember },
            semiannual: { pricePerMember: perMember },
            yearly: { pricePerMember: perMember }
          },
          minimumCharge: minimum
        });

    it('counts every member, not just students', async () => {
      const fixture = await createInstituteFixture();
      await setPrice(admin.token, 3);

      const res = await request(app)
        .get('/api/institutes/me/subscription')
        .set('Authorization', `Bearer ${fixture.owner.token}`);

      // الدار فيها مدير وشيخ وطالب = ثلاثة أعضاء
      expect(res.body.data.activeMembers).toBe(3);
      const q = res.body.data.quotes.monthly;
      expect(q.pricePerMember).toBe(3);
      expect(q.members).toBe(3);
      expect(q.total).toBe(3 * 3);
    });

    it('multiplies by the plan months (1 / 6 / 12)', async () => {
      const fixture = await createInstituteFixture();
      await setPrice(admin.token, 5);

      const res = await request(app)
        .get('/api/institutes/me/subscription')
        .set('Authorization', `Bearer ${fixture.owner.token}`);

      const members = res.body.data.activeMembers;
      const { monthly, semiannual, yearly } = res.body.data.quotes;

      expect(monthly.months).toBe(1);
      expect(semiannual.months).toBe(6);
      expect(yearly.months).toBe(12);

      expect(monthly.total).toBe(5 * members);
      expect(semiannual.total).toBe(5 * members * 6);
      expect(yearly.total).toBe(5 * members * 12);
    });

    it('applies the minimum charge for very small institutes', async () => {
      const fixture = await createInstituteFixture();
      await request(app)
        .put('/api/admin/settings')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          pricing: { monthly: { pricePerMember: 1 } },
          minimumCharge: 500
        });

      const res = await request(app)
        .get('/api/institutes/me/subscription')
        .set('Authorization', `Bearer ${fixture.owner.token}`);

      expect(res.body.data.quotes.monthly.total).toBe(500);
      expect(res.body.data.quotes.monthly.minimumApplied).toBe(true);
    });
  });

  describe('حالة الاشتراك لمدير الدار', () => {
    it('owner sees plan, dates, pricing and the contact number', async () => {
      const fixture = await createInstituteFixture();
      await request(app)
        .post(`/api/admin/institutes/${fixture.institute._id}/activate`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ plan: 'yearly', amountPaid: 400 });

      const res = await request(app)
        .get('/api/institutes/me/subscription')
        .set('Authorization', `Bearer ${fixture.owner.token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.subscription.plan).toBe('yearly');
      expect(res.body.data.subscription.daysRemaining).toBeGreaterThan(300);
      expect(res.body.data.quotes).toBeDefined();
      expect(res.body.data.activeMembers).toBeGreaterThanOrEqual(0);
      expect(res.body.data.contactWhatsapp).toBeTruthy();
    });
  });
});
