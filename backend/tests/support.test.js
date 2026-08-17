const request = require('supertest');
const app = require('../src/server');
const { createInstituteFixture, loginUser } = require('./helpers');

/** زر الدعم الفني: بيانات التواصل مع المطوّر لإدارة الدار وحدها */
describe('Support contact', () => {
  it('gives the institute owner a way to reach the developer', async () => {
    const fx = await createInstituteFixture();

    // حساب المطوّر (رقمه في PLATFORM_ADMIN_PHONES)
    const dev = await loginUser({
      phoneNumber: '+970590000001',
      name: 'مطور تطبيق شيخي الأول'
    });

    const res = await request(app)
      .get('/api/support/contact')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.chatAvailable).toBe(true);
    expect(res.body.data.developer.id).toBe(dev.user.id);
    // رقم واتساب صالح لرابط wa.me (أرقام فقط)
    expect(res.body.data.whatsapp).toMatch(/^\d+$/);
  });

  it('falls back to the platform contact number with no developer account', async () => {
    const fx = await createInstituteFixture();

    const res = await request(app)
      .get('/api/support/contact')
      .set('Authorization', `Bearer ${fx.owner.token}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.data.chatAvailable).toBe(false);
    expect(res.body.data.whatsapp).toMatch(/^\d+$/);
  });

  it('hides support from the teacher and the student', async () => {
    const fx = await createInstituteFixture();

    for (const token of [fx.teacher.token, fx.student.token]) {
      const res = await request(app)
        .get('/api/support/contact')
        .set('Authorization', `Bearer ${token}`);
      expect(res.statusCode).toBe(403);
    }
  });
});
