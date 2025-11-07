const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/server');
const User = require('../src/models/User');
const OTP = require('../src/models/OTP');

describe('Auth API', () => {
  beforeAll(async () => {
    // Connect to test database
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI_TEST || process.env.MONGODB_URI);
    }
  });

  afterAll(async () => {
    // Clean up and close connection
    await User.deleteMany({});
    await OTP.deleteMany({});
    await mongoose.connection.close();
  });

  afterEach(async () => {
    // Clean up after each test
    await User.deleteMany({});
    await OTP.deleteMany({});
  });

  describe('POST /api/auth/request-otp', () => {
    it('should request OTP successfully with valid phone number', async () => {
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '+966501234567' });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toContain('تم إرسال رمز التحقق');

      // Verify OTP was created in database
      const otp = await OTP.findOne({ phoneNumber: '+966501234567' });
      expect(otp).toBeTruthy();
      expect(otp.otp).toHaveLength(6);
    });

    it('should reject invalid phone number format', async () => {
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '0501234567' }); // Missing country code

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('should enforce rate limiting after 5 requests', async () => {
      const phoneNumber = '+966501234567';

      // Make 5 successful requests
      for (let i = 0; i < 5; i++) {
        await request(app)
          .post('/api/auth/request-otp')
          .send({ phoneNumber });
      }

      // 6th request should be rate limited
      const res = await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber });

      expect(res.statusCode).toBe(429);
      expect(res.body.message).toContain('تم تجاوز عدد المحاولات');
    });
  });

  describe('POST /api/auth/verify-otp', () => {
    it('should verify OTP and register new user', async () => {
      // First request OTP
      await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '+966501234567' });

      // Get OTP from database
      const otpRecord = await OTP.findOne({ phoneNumber: '+966501234567' });

      // Verify OTP
      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: otpRecord.otp,
          name: 'Test User',
          role: 'student'
        });

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeTruthy();
      expect(res.body.data.user.name).toBe('Test User');
    });

    it('should reject invalid OTP', async () => {
      // First request OTP
      await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '+966501234567' });

      // Verify with wrong OTP
      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: '000000',
          name: 'Test User'
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('غير صحيح');
    });

    it('should increment attempts counter on failed verification', async () => {
      // First request OTP
      await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '+966501234567' });

      // Try with wrong OTP
      await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: '000000'
        });

      // Check attempts counter was incremented
      const otpRecord = await OTP.findOne({ phoneNumber: '+966501234567' });
      expect(otpRecord.attempts).toBe(1);
    });

    it('should block verification after 5 failed attempts', async () => {
      // Request OTP
      await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '+966501234567' });

      // Make 5 failed attempts
      for (let i = 0; i < 5; i++) {
        await request(app)
          .post('/api/auth/verify-otp')
          .send({
            phoneNumber: '+966501234567',
            otp: '000000'
          });
      }

      // 6th attempt should be blocked
      const res = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: '000000'
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('تجاوزت الحد الأقصى من المحاولات');
    });
  });

  describe('GET /api/auth/me', () => {
    it('should return user data with valid token', async () => {
      // Create user and get token
      await request(app)
        .post('/api/auth/request-otp')
        .send({ phoneNumber: '+966501234567' });

      const otpRecord = await OTP.findOne({ phoneNumber: '+966501234567' });

      const loginRes = await request(app)
        .post('/api/auth/verify-otp')
        .send({
          phoneNumber: '+966501234567',
          otp: otpRecord.otp,
          name: 'Test User',
          role: 'student'
        });

      const token = loginRes.body.data.token;

      // Get user data
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Test User');
    });

    it('should reject request without token', async () => {
      const res = await request(app)
        .get('/api/auth/me');

      expect(res.statusCode).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });
});
