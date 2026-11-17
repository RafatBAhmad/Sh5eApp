jest.mock('../src/models/User', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/OTP', () => ({
  deleteMany: jest.fn().mockResolvedValue({}),
  createForPhone: jest.fn().mockResolvedValue({})
}));
jest.mock('../src/models/OtpRequest', () => ({
  findOne: jest.fn(),
  countDocuments: jest.fn(),
  create: jest.fn().mockResolvedValue({})
}));
jest.mock('../src/utils/sms', () => ({ sendSMS: jest.fn().mockResolvedValue({}) }));
jest.mock('../src/utils/logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()
}));

const OTP = require('../src/models/OTP');
const OtpRequest = require('../src/models/OtpRequest');
const { sendSMS } = require('../src/utils/sms');
const logger = require('../src/utils/logger');
const { requestOTP } = require('../src/controllers/authController');

/**
 * **المناولُ نفسُه** — لا الحسابُ وحدَه.
 *
 * شكا صاحبُ الدار أنّ رمزَين وصلاه في أسبوعين ولم يطلبهما. والبابُ
 * (`POST /api/auth/request-otp`) عامٌّ بالضرورة — الدخولُ بالرمز يسبق
 * وجودَ الحساب — وحدُّه كان على الـIP وحدَه، فالرقمُ بلا سقف.
 *
 * وهذه الفحوصُ تحرس ثلاثةً:
 *   ١. أنّ القراءةَ من القاعدة مُقيَّدةٌ بـ`sent: true` — فالمعدودُ
 *      الرسائلُ لا النداءات.
 *   ٢. أنّ المردودَ يُكتَب في السجلّ كالمقبول.
 *   ٣. أنّ العنوانَ والنيّةَ يصلان السجلَّ — وهو ما لم يكن، فلم يكن
 *      لسؤال «من طلبه؟» جواب.
 */

const PHONE = '+970599000001';

const mkRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.set = jest.fn(() => res);
  return res;
};

const mkReq = (body = {}, ip = '192.0.2.7') => ({
  body: { phoneNumber: PHONE, ...body },
  ip
});

/** لا رسالةَ سابقةً ولا عدد — الحالُ النظيف */
const allowAll = () => {
  OtpRequest.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(null) });
  OtpRequest.countDocuments.mockResolvedValue(0);
};

/** أُرسلت رسالةٌ قبل `secondsAgo` ثانية */
const lastSentSecondsAgo = (secondsAgo, countInWindow = 1) => {
  OtpRequest.findOne.mockReturnValue({
    sort: jest.fn().mockResolvedValue({
      createdAt: new Date(Date.now() - secondsAgo * 1000)
    })
  });
  OtpRequest.countDocuments.mockResolvedValue(countInWindow);
};

beforeEach(() => {
  jest.clearAllMocks();
  OTP.deleteMany.mockResolvedValue({});
  OTP.createForPhone.mockResolvedValue({});
  OtpRequest.create.mockResolvedValue({});
  sendSMS.mockResolvedValue({});
});

describe('الطلبُ المقبول', () => {
  it('يمضي حين لا سابقةَ له، ويُكتَب أثرُه', async () => {
    allowAll();
    const res = mkRes();
    await requestOTP(mkReq({ intent: 'reset' }), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(OTP.createForPhone).toHaveBeenCalled();

    const row = OtpRequest.create.mock.calls[0][0];
    expect(row.phoneNumber).toBe(PHONE);
    expect(row.ip).toBe('192.0.2.7');
    expect(row.intent).toBe('reset');
    expect(row.blockedReason).toBeNull();
  });

  it('**والعنوانُ والنيّةُ يصلان السجلَّ**', async () => {
    allowAll();
    await requestOTP(mkReq({ intent: 'reset' }), mkRes());

    const [, meta] = logger.info.mock.calls.find(([msg]) => msg === 'OTP requested');
    expect(meta.ip).toBe('192.0.2.7');
    expect(meta.intent).toBe('reset');
    expect(meta.phoneNumber).toBe(PHONE);
  });

  it('ونيّةٌ طويلةٌ تُقصّ قبل أن تُكتَب — فالنصُّ من العميل', async () => {
    allowAll();
    await requestOTP(mkReq({ intent: 'ب'.repeat(500) }), mkRes());
    expect(OtpRequest.create.mock.calls[0][0].intent).toHaveLength(32);
  });

  it('**والمعدودُ ما أُرسل فعلاً**: القراءةُ مُقيَّدةٌ بـsent', async () => {
    // لولا هذا القيدُ لَعُدَّت المحاولاتُ المردودةُ أيضاً، فأقفل فيضٌ
    // واحدٌ الرقمَ على صاحبه ساعةً كاملة — وهو عينُ ما يريده المؤذي
    allowAll();
    await requestOTP(mkReq(), mkRes());

    expect(OtpRequest.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ phoneNumber: PHONE, sent: true })
    );
    expect(OtpRequest.countDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ phoneNumber: PHONE, sent: true })
    );
  });
});

describe('الطلبُ المردود', () => {
  it('يُردّ ٤٢٩ لمن أُرسل إليه قبل ثوانٍ، ولا رمزَ جديدٌ يُولَّد', async () => {
    lastSentSecondsAgo(5);
    const res = mkRes();
    await requestOTP(mkReq(), res);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json.mock.calls[0][0].code).toBe('OTP_THROTTLED');

    // **ولا يُمَسّ الرمزُ القائم**: لو مضى إلى `deleteMany` لَأبطل رمزاً
    // صحيحاً بيد صاحبه — فيصير الحارسُ سلاحاً على من يحرسه
    expect(OTP.deleteMany).not.toHaveBeenCalled();
    expect(OTP.createForPhone).not.toHaveBeenCalled();
  });

  it('ويُكتَب أثرُ المردودِ بسببه — وهو أوّلُ ما يُنظَر فيه عند الشكوى', async () => {
    lastSentSecondsAgo(5);
    await requestOTP(mkReq({ intent: 'reset' }), mkRes());

    const row = OtpRequest.create.mock.calls[0][0];
    expect(row.sent).toBe(false);
    expect(row.blockedReason).toBe('cooldown');
    expect(row.ip).toBe('192.0.2.7');
    expect(logger.warn).toHaveBeenCalledWith(
      'OTP request throttled',
      expect.objectContaining({ ip: '192.0.2.7', reason: 'cooldown' })
    );
  });

  it('ويُردّ ٤٢٩ لمن بلغ سقفَ الساعة وإن مضت المهلة', async () => {
    lastSentSecondsAgo(30 * 60, 5);
    const res = mkRes();
    await requestOTP(mkReq(), res);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(OtpRequest.create.mock.calls[0][0].blockedReason).toBe('window');
  });

  it('ومعه `Retry-After` — فيعرف العميلُ متى يعود', async () => {
    lastSentSecondsAgo(10);
    const res = mkRes();
    await requestOTP(mkReq(), res);

    expect(res.set).toHaveBeenCalledWith('Retry-After', '50');
    expect(res.json.mock.calls[0][0].retryAfterSeconds).toBe(50);
  });
});

describe('ما لم يتبدّل', () => {
  it('ورقمٌ آخرُ لا يتأثّر بسقفِ الأوّل — فالقيدُ على الرقم', async () => {
    allowAll();
    const res = mkRes();
    await requestOTP(mkReq({}, '203.0.113.9'), res);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('**ولا يُرسَل شيءٌ خارجَ الإنتاج**، فلا تُحسَب رسالةٌ لم تُرسَل', async () => {
    // `NODE_ENV` ههنا 'test'. ولو حُسبت رسالةٌ لم تخرج لَقُيِّد الرقمُ
    // في المِعمل بما لم يُكلِّف شيئاً
    allowAll();
    await requestOTP(mkReq(), mkRes());

    expect(sendSMS).not.toHaveBeenCalled();
    expect(OtpRequest.create.mock.calls[0][0].sent).toBe(false);
  });
});
