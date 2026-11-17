jest.mock('../src/models/User', () => ({ findOne: jest.fn(), create: jest.fn() }));
jest.mock('../src/models/Institute', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/OTP', () => ({ findOne: jest.fn(), deleteMany: jest.fn() }));
jest.mock('../src/models/RefreshToken', () => ({ create: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/TrustedDevice', () => ({ findOne: jest.fn(), updateOne: jest.fn() }));
jest.mock('../src/models/Press', () => ({ findOne: jest.fn() }));
jest.mock('../src/services/accountDeletion', () => ({ deleteAccount: jest.fn() }));
jest.mock('../src/services/chatRooms', () => ({ syncGeneralRoomAsync: jest.fn() }));
jest.mock('../src/utils/sms', () => ({ sendSMS: jest.fn() }));
jest.mock('../src/utils/platformAdmin', () => ({ isPlatformAdmin: jest.fn(() => false) }));
jest.mock('../src/utils/logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()
}));

const User = require('../src/models/User');
const Institute = require('../src/models/Institute');
const OTP = require('../src/models/OTP');
const { verifyOTP } = require('../src/controllers/authController');

/**
 * **الثغرةُ بعينها: إغلاقُ التسجيل كان يُتجاوَز من بابِ الحساب الجديد.**
 *
 * `joinInstitute` يفحص `allowStudentRegistration` — فمن له حسابٌ
 * ويُدخل الرمزَ يُردّ. أمّا من يُنشئ حسابَه **والرمزُ معه في الطلب
 * نفسِه** فكان يمضي: `resolveInviteCode` يفحص الصلاحيةَ وحدَها.
 *
 * فصاحبُ الدار يُغلق بابَه فيُمنع القديمُ ويدخل الجديد — **وهو يحسبه
 * مغلقاً**. وإغلاقٌ يُتجاوَز أسوأُ من عدمه.
 */

const PHONE = '+970599000123';
const CODE = 'A1B2C3D4';

const mkRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const otpRecord = () => ({
  attempts: 0,
  verified: false,
  verifyCode: () => true,
  save: jest.fn().mockResolvedValue({})
});

const instituteDoc = (over = {}) => ({
  _id: 'inst-1',
  name: 'دار الفرقان',
  isActive: true,
  approvalStatus: 'approved',
  settings: { allowStudentRegistration: true },
  isInviteCodeValid: () => true,
  ...over
});

const body = (extra = {}) => ({
  phoneNumber: PHONE,
  otp: '123456',
  name: 'محمد أديب عثمان الأحمد',
  password: 'secret123',
  instituteInviteCode: CODE,
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  OTP.findOne.mockResolvedValue(otpRecord());
  User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });
});

describe('التسجيلُ المغلق لا يُتجاوَز بحسابٍ جديد', () => {
  it('**يُردّ ٤٠٣ ولا يُنشَأ حساب**', async () => {
    Institute.findOne.mockResolvedValue(
      instituteDoc({ settings: { allowStudentRegistration: false } })
    );
    const res = mkRes();
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].code).toBe('INVITE_CLOSED');
    expect(User.create).not.toHaveBeenCalled();
  });

  it('**ولا يُحرَق رمزُ التحقّق** — فالفحصُ قبل استهلاكه', async () => {
    // وهذا شرطٌ قائمٌ في الشيفرة: رمزُ الدعوة يُفحَص قبل تعليم رمز
    // التحقّق مستهلَكاً، وإلّا رُدَّ الطلبُ وأُحرق رمزٌ سليمٌ بلا ذنب
    const rec = otpRecord();
    OTP.findOne.mockResolvedValue(rec);
    Institute.findOne.mockResolvedValue(
      instituteDoc({ settings: { allowStudentRegistration: false } })
    );
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, mkRes());

    expect(rec.verified).toBe(false);
    expect(rec.save).not.toHaveBeenCalled();
  });

  it('ودارٌ مرفوضةٌ تُردّ كذلك', async () => {
    Institute.findOne.mockResolvedValue(instituteDoc({ approvalStatus: 'rejected' }));
    const res = mkRes();
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].code).toBe('INVITE_REJECTED');
    expect(User.create).not.toHaveBeenCalled();
  });

  it('ورمزٌ منتهٍ يُردّ ٤٠٠ بسببه لا بسببٍ عامّ', async () => {
    Institute.findOne.mockResolvedValue(instituteDoc({ isInviteCodeValid: () => false }));
    const res = mkRes();
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].code).toBe('INVITE_EXPIRED');
  });

  it('**ورمزٌ لا دارَ له يُردّ ٤٠٠ كما كان** — لا يُبدَّل عقدُ المسار', async () => {
    // `joinInstitute` يردّ ٤٠٤، وهذا المسارُ ٤٠٠ منذ كان. وتوحيدُ
    // الرمزين كسر `chatDirectory` — فالسببُ مشتركٌ والرمزُ لكلِّ بابه
    Institute.findOne.mockResolvedValue(null);
    const res = mkRes();
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].code).toBe('INVITE_INVALID');
  });
});

describe('وما لا يُمنَع', () => {
  it('دارٌ مفتوحةٌ مقبولةٌ تمضي إلى إنشاء الحساب', async () => {
    Institute.findOne.mockResolvedValue(instituteDoc());
    const res = mkRes();
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, res);

    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(res.status).not.toHaveBeenCalledWith(404);
  });

  it('**وبلا رمزِ دعوةٍ أصلاً لا يُمنَع أحد** — فالتسجيلُ بلا دارٍ قائم', async () => {
    const res = mkRes();
    await verifyOTP({ body: body({ instituteInviteCode: undefined }), ip: '1.2.3.4' }, res);

    expect(Institute.findOne).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalledWith(403);
  });

  it('ودارٌ منتظِرةُ الموافقةِ تمضي — فالدارُ تُنشَأ `pending` بالضرورة', async () => {
    Institute.findOne.mockResolvedValue(instituteDoc({ approvalStatus: 'pending' }));
    const res0 = mkRes();
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, res0);
    expect(res0.status).not.toHaveBeenCalledWith(403);
  });

  it('ودارٌ قديمةٌ بلا `approvalStatus` تمضي — فلا تُقفل على أهلها', async () => {
    Institute.findOne.mockResolvedValue(instituteDoc({ approvalStatus: undefined }));
    const res = mkRes();
    await verifyOTP({ body: body(), ip: '192.0.2.1' }, res);

    expect(res.status).not.toHaveBeenCalledWith(403);
  });
});
