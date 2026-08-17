const request = require('supertest');
const app = require('../src/server');
const User = require('../src/models/User');
const OTP = require('../src/models/OTP');
const { loginUser } = require('./helpers');

describe('Auth API', () => {
  describe('POST /api/auth/request-otp', () => {
    it('should request OTP successfully with valid phone number', async () => {
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '+966501234567' });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);

      // OTP record exists and is hashed (no plain otp field)
      const otp = await OTP.findOne({ phoneNumber: '+966501234567' });
      expect(otp).toBeTruthy();
      expect(otp.otpHash).toBeTruthy();
      expect(otp.otp).toBeUndefined();
    });

    it('should reject invalid phone number format', async () => {
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '0501234567' }); // Missing country code

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/verify-otp', () => {
    it('should register a new user without an institute (needs onboarding)', async () => {
      await OTP.createForPhone('+966501234567', '123456');

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: '123456',
          name: 'مستخدم تجريبي أول اختبار',
          password: 'secret123'
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accessToken).toBeTruthy();
      expect(res.body.data.refreshToken).toBeTruthy();
      expect(res.body.data.user.name).toBe('مستخدم تجريبي أول اختبار');
      expect(res.body.data.user.role).toBe('student');
      expect(res.body.data.user.needsOnboarding).toBe(true);
      expect(res.body.data.user.hasPassword).toBe(true);
    });

    it('registration requires a password (min 6 chars)', async () => {
      await OTP.createForPhone('+966501234567', '123456');

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({ phoneNumber: '+966501234567', otp: '123456', name: 'بلا كلمة سر مسجلة' });

      expect(res.statusCode).toBe(400);
      expect(res.body.code).toBe('PASSWORD_REQUIRED');
    });

    it('must NOT allow privilege escalation via role in request body', async () => {
      await OTP.createForPhone('+966501234567', '123456');

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: '123456',
          name: 'محاول رفع الصلاحية الخبيث',
          password: 'secret123',
          role: 'super_admin'
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.user.role).toBe('student');

      const user = await User.findOne({ phoneNumber: '+966501234567' });
      expect(user.role).toBe('student');
    });

    it('should reject invalid OTP and increment attempts', async () => {
      await OTP.createForPhone('+966501234567', '123456');

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: '000000',
          name: 'مستخدم تجريبي أول اختبار'
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);

      const otpRecord = await OTP.findOne({ phoneNumber: '+966501234567' });
      expect(otpRecord.attempts).toBe(1);
    });

    it('should block verification after 5 failed attempts', async () => {
      await OTP.createForPhone('+966501234567', '123456');

      for (let i = 0; i < 5; i++) {
        await request(app)
          .post('/api/auth/verify-otp')
          .send({ phoneNumber: '+966501234567', otp: '000000' });
      }

      // Even the correct OTP is now blocked
      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({ phoneNumber: '+966501234567', otp: '123456' });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('تجاوزت الحد الأقصى');
    });

    it('rejects a name that is not a four-part Arabic name', async () => {
      await OTP.createForPhone('+966501234599', '123456');
      const three = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234599',
          otp: '123456',
          name: 'محمد أديب عثمان',
          password: 'secret123'
        });
      expect(three.statusCode).toBe(400);
      expect(three.body.code).toBe('INVALID_NAME');

      await OTP.createForPhone('+966501234599', '123456');
      const latin = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234599',
          otp: '123456',
          name: 'Mohammad Adeeb Othman Ahmad',
          password: 'secret123'
        });
      expect(latin.statusCode).toBe(400);
      expect(latin.body.code).toBe('INVALID_NAME');
    });

    it('stores the four-part name with squeezed spaces', async () => {
      await OTP.createForPhone('+966501234598', '123456');
      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234598',
          otp: '123456',
          name: '  محمد   أديب  عثمان   الأحمد ',
          password: 'secret123'
        });
      expect(res.statusCode).toBe(200);
      expect(res.body.data.user.name).toBe('محمد أديب عثمان الأحمد');
    });

    it('should require a name for new users', async () => {
      await OTP.createForPhone('+966501234567', '123456');

      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({ phoneNumber: '+966501234567', otp: '123456' });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('الاسم مطلوب');
    });
  });

  describe('GET /api/auth/me', () => {
    it('should return user data with valid token', async () => {
      const { token } = await loginUser({ phoneNumber: '+966501234567', name: 'مستخدم تجريبي أول اختبار' });

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data.name).toBe('مستخدم تجريبي أول اختبار');
      expect(res.body.data.needsOnboarding).toBe(true);
    });

    it('should reject request without token', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.statusCode).toBe(401);
    });
  });

  describe('POST /api/auth/refresh-token', () => {
    it('should rotate refresh token', async () => {
      const { refreshToken } = await loginUser({ phoneNumber: '+966501234567', name: 'مستخدم تجريبي أول اختبار' });

      const res = await request(app)
        .post('/api/auth/refresh-token')
        .send({ refreshToken });

      expect(res.statusCode).toBe(200);
      expect(res.body.data.accessToken).toBeTruthy();
      expect(res.body.data.refreshToken).toBeTruthy();
      expect(res.body.data.refreshToken).not.toBe(refreshToken);

      // Old token is revoked
      const res2 = await request(app)
        .post('/api/auth/refresh-token')
        .send({ refreshToken });
      expect(res2.statusCode).toBe(401);
    });
  });
});
