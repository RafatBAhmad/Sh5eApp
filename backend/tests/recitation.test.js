const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/server');
const User = require('../src/models/User');
const Institute = require('../src/models/Institute');
const Recitation = require('../src/models/Recitation');

describe('Recitation API', () => {
  let adminToken;
  let instituteId;
  let studentId;
  let teacherId;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(process.env.MONGODB_URI_TEST || process.env.MONGODB_URI);
    }

    // Create test institute
    const institute = await Institute.create({
      name: 'Test Institute',
      inviteCode: 'TEST123'
    });
    instituteId = institute._id;

    // Create admin user
    const admin = await User.create({
      phoneNumber: '+966501234567',
      name: 'Admin User',
      role: 'admin',
      institute: instituteId,
      isActive: true,
      isPhoneVerified: true
    });

    // Generate admin token
    const jwt = require('jsonwebtoken');
    adminToken = jwt.sign({ id: admin._id }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRE || '30d'
    });

    // Create student
    const student = await User.create({
      phoneNumber: '+966507654321',
      name: 'Student User',
      role: 'student',
      institute: instituteId,
      isActive: true,
      isPhoneVerified: true
    });
    studentId = student._id;

    // Create teacher
    const teacher = await User.create({
      phoneNumber: '+966509876543',
      name: 'Teacher User',
      role: 'teacher',
      institute: instituteId,
      isActive: true,
      isPhoneVerified: true
    });
    teacherId = teacher._id;
  });

  afterAll(async () => {
    await User.deleteMany({});
    await Institute.deleteMany({});
    await Recitation.deleteMany({});
    await mongoose.connection.close();
  });

  afterEach(async () => {
    await Recitation.deleteMany({});
  });

  describe('POST /api/recitations', () => {
    it('should create recitation successfully', async () => {
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          studentId: studentId.toString(),
          teacherId: teacherId.toString(),
          parts: [{ partNumber: 1, partName: 'الجزء الأول' }],
          scheduledDate: new Date('2025-12-01'),
          scheduledTime: '10:00 AM',
          notes: 'Test recitation'
        });

      expect(res.statusCode).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.student).toBeTruthy();
    });

    it('should detect scheduling conflicts for student', async () => {
      const scheduledDate = new Date('2025-12-01');
      const scheduledTime = '10:00 AM';

      // Create first recitation
      await Recitation.create({
        student: studentId,
        teacher: teacherId,
        institute: instituteId,
        supervisor: teacherId,
        parts: [{ partNumber: 1, partName: 'الجزء الأول' }],
        scheduledDate,
        scheduledTime,
        status: 'scheduled'
      });

      // Try to create conflicting recitation
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          studentId: studentId.toString(),
          teacherId: teacherId.toString(),
          parts: [{ partNumber: 2, partName: 'الجزء الثاني' }],
          scheduledDate,
          scheduledTime
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toContain('تعارض في الموعد');
    });

    it('should reject missing required fields', async () => {
      const res = await request(app)
        .post('/api/recitations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          studentId: studentId.toString()
          // Missing teacherId, parts, scheduledDate, scheduledTime
        });

      expect(res.statusCode).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('GET /api/recitations', () => {
    it('should return paginated recitations', async () => {
      // Create multiple recitations
      for (let i = 0; i < 15; i++) {
        await Recitation.create({
          student: studentId,
          teacher: teacherId,
          institute: instituteId,
          supervisor: teacherId,
          parts: [{ partNumber: 1, partName: 'الجزء الأول' }],
          scheduledDate: new Date('2025-12-01'),
          scheduledTime: `${10 + i}:00 AM`,
          status: 'scheduled'
        });
      }

      const res = await request(app)
        .get('/api/recitations?page=1&limit=10')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(10);
      expect(res.body.pagination.total).toBe(15);
      expect(res.body.pagination.pages).toBe(2);
    });

    it('should filter by status', async () => {
      // Create recitations with different statuses
      await Recitation.create({
        student: studentId,
        teacher: teacherId,
        institute: instituteId,
        supervisor: teacherId,
        parts: [{ partNumber: 1, partName: 'الجزء الأول' }],
        scheduledDate: new Date('2025-12-01'),
        scheduledTime: '10:00 AM',
        status: 'scheduled'
      });

      await Recitation.create({
        student: studentId,
        teacher: teacherId,
        institute: instituteId,
        supervisor: teacherId,
        parts: [{ partNumber: 2, partName: 'الجزء الثاني' }],
        scheduledDate: new Date('2025-12-02'),
        scheduledTime: '11:00 AM',
        status: 'completed'
      });

      const res = await request(app)
        .get('/api/recitations?status=scheduled')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.statusCode).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].status).toBe('scheduled');
    });
  });
});
