const request = require('supertest');
const app = require('../src/server');
const OTP = require('../src/models/OTP');
const Institute = require('../src/models/Institute');

/**
 * Register (or login) a user through the real OTP flow and return
 * { token, refreshToken, user }.
 */
const TEST_PASSWORD = 'secret123';

async function loginUser({ phoneNumber, name }) {
  await request(app).post('/api/auth/request-otp').send({ phoneNumber });

  // Extract the dev OTP by re-creating it deterministically:
  // the controller stores only a hash, so we replace the OTP record
  // with a known code for the test.
  await OTP.deleteMany({ phoneNumber });
  await OTP.createForPhone(phoneNumber, '123456');

  const res = await request(app)
    .post('/api/auth/verify-otp')
    .send({ phoneNumber, otp: '123456', name, password: TEST_PASSWORD });

  if (!res.body.success) {
    throw new Error(`Test login failed: ${JSON.stringify(res.body)}`);
  }

  return {
    token: res.body.data.accessToken,
    refreshToken: res.body.data.refreshToken,
    user: res.body.data.user
  };
}

/**
 * Create a full institute fixture: super_admin + institute + teacher + student.
 * Returns tokens and ids for each actor.
 */
async function createInstituteFixture() {
  // Super admin registers and creates the institute
  const owner = await loginUser({ phoneNumber: '+966500000001', name: 'رأفت بشير أحمد المدير' });

  const instituteRes = await request(app)
    .post('/api/institutes')
    .set('Authorization', `Bearer ${owner.token}`)
    .send({ name: 'دار الاختبار', description: 'دار للاختبارات' });

  const institute = instituteRes.body.data;

  // الدور الجديدة تبدأ بحالة "pending" (تحتاج موافقة مدير المنصة)، و
  // requireInstitute يحجب أي عملية داخلها. نعتمدها هنا لتعكس داراً مُفعّلة
  // كي تختبر بقية المسارات وظائف الدار لا بوابة الموافقة.
  await Institute.findByIdAndUpdate(institute._id || institute.id, {
    approvalStatus: 'approved'
  });

  // Re-login to refresh role/institute in the returned user payload
  const ownerRefreshed = await loginUser({ phoneNumber: '+966500000001' });

  // Teacher joins with invite code then super_admin promotes him
  const teacher = await loginUser({ phoneNumber: '+966500000002', name: 'أحمد محمود سعيد الشيخ' });
  await request(app)
    .post('/api/institutes/join')
    .set('Authorization', `Bearer ${teacher.token}`)
    .send({ inviteCode: institute.inviteCode });

  await request(app)
    .put(`/api/users/${teacher.user.id}/role`)
    .set('Authorization', `Bearer ${ownerRefreshed.token}`)
    .send({ role: 'teacher' });

  // Student joins with invite code
  const student = await loginUser({ phoneNumber: '+966500000003', name: 'محمد أديب عثمان الأحمد' });
  await request(app)
    .post('/api/institutes/join')
    .set('Authorization', `Bearer ${student.token}`)
    .send({ inviteCode: institute.inviteCode });

  return {
    institute,
    owner: { ...ownerRefreshed, id: ownerRefreshed.user.id },
    teacher: { ...teacher, id: teacher.user.id },
    student: { ...student, id: student.user.id }
  };
}

/// اعتماد دار (تجاوز بوابة الموافقة) — لاستخدام الاختبارات التي تنشئ داراً مباشرة
async function approveInstitute(instituteId) {
  await Institute.findByIdAndUpdate(instituteId, { approvalStatus: 'approved' });
}

module.exports = { loginUser, createInstituteFixture, approveInstitute, app, TEST_PASSWORD };
