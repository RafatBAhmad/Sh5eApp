/**
 * **فحصُ الإشعارات يُجيب عن جهاز السائل، لا عن مجموع الحساب.**
 *
 * كان يردّ «أُرسل إلى ١٥ من ٤٠» ثمّ يسرد الأخطاءَ سرداً — فقرأ صاحبُ
 * الدار «فشل خمسةٌ وعشرون» على هاتفٍ **وصله الإشعار**، وظنّ الفحصَ
 * معطوباً أو إشعاراتِه منقطعة. والخمسةُ والعشرون رموزُ آيفونَ على
 * الحساب نفسِه.
 *
 * ويُختبَر هذا بلا قاعدة بيانات: تُزوَّر قراءةُ المالك وإرسالُ فايربيس،
 * ويبقى ما بينهما — وهو موضعُ الحكم — على أصله.
 */

jest.mock('../src/utils/push', () => ({ sendPush: jest.fn() }));
jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  updateMany: jest.fn(async () => ({}))
}));

const { sendPush } = require('../src/utils/push');
const User = require('../src/models/User');
const { selfTest } = require('../src/controllers/notificationController');

const APNS = 'messaging/third-party-auth-error';
const DEAD = 'messaging/registration-token-not-registered';

/** مالكٌ بهذه الرموز — تُقرأ بسلسلة `findById().select().lean()` */
const ownerWith = (tokens) => {
  User.findById.mockReturnValue({
    select: () => ({ lean: async () => ({ fcmTokens: tokens }) })
  });
};

/** وجوابُ فايربيس: لكلّ رمزٍ حالُه */
const fcmReplies = (results) => {
  sendPush.mockResolvedValue({
    sent: results.filter((r) => r.success).length,
    invalidTokens: results.filter((r) => r.code === DEAD).map((r) => r.token),
    failures: results.filter((r) => !r.success).map((r) => r.code),
    results
  });
};

const run = async (body = {}) => {
  const req = { body, user: { _id: 'u1', accountOwner: null } };
  let payload = null;
  const res = {
    status() { return res; },
    json(p) { payload = p; return res; }
  };
  await selfTest(req, res);
  return payload.data;
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('فحصُ الإشعارات: جوابُ هذا الجهاز', () => {
  /** الحالُ التي شكا منها صاحبُ الدار بعينها */
  const theComplaint = () => {
    const mine = 'android-mine';
    ownerWith([mine, 'ios-a', 'ios-b']);
    fcmReplies([
      { token: mine, success: true, code: null },
      { token: 'ios-a', success: false, code: APNS },
      { token: 'ios-b', success: false, code: APNS }
    ]);
    return mine;
  };

  it('**جهازي وصله وإن فشل غيرُه** — وهذه شكوى الدار', async () => {
    const mine = theComplaint();
    const d = await run({ fcmToken: mine });

    expect(d.mine).toEqual({
      asked: true, known: true, sent: true, code: null
    });
    // ولا يُخفى ما فشل، ولكن لا يُقدَّم على جوابه
    expect(d.hint).toContain('وصل الإشعارُ إلى هذا الجهاز');
    expect(d.hint).toContain('آيفون');
  });

  it('ومن لم يُرسل رمزَه رجع إلى المجموع كما كان', async () => {
    theComplaint();
    const d = await run({});

    expect(d.mine.asked).toBe(false);
    // فلا يُخترَع له جوابٌ عن جهازٍ لم يُعرَّف به
    expect(d.hint).toContain('يرفض التسليم إلى آبل');
  });

  it('وجهازي هو الفاشل — فالإرشادُ إرشادُه', async () => {
    const mine = 'ios-mine';
    ownerWith([mine, 'android-other']);
    fcmReplies([
      { token: mine, success: false, code: APNS },
      { token: 'android-other', success: true, code: null }
    ]);

    const d = await run({ fcmToken: mine });
    expect(d.mine).toEqual({
      asked: true, known: true, sent: false, code: APNS
    });
    expect(d.hint).toContain('لهذا الجهاز');
  });

  /**
   * **ورمزٌ لم يبلغ الخادمَ ليس رمزاً فاشلاً**: ذاك عطبٌ في التسجيل
   * وهذا في التسليم، وعلاجُهما مختلف — فلا يُخلَطان.
   */
  it('ورمزٌ لم يبلغ الخادمَ يُسمّى باسمه', async () => {
    ownerWith(['other-device']);
    fcmReplies([{ token: 'other-device', success: true, code: null }]);

    const d = await run({ fcmToken: 'never-registered' });
    expect(d.mine).toEqual({
      asked: true, known: false, sent: false, code: 'not-registered'
    });
    expect(d.hint).toContain('لم يبلغ الخادمَ');
  });

  it('ولا رمزَ للحساب أصلاً — والفرعُ يسبق كلَّ شيء', async () => {
    ownerWith([]);
    sendPush.mockResolvedValue({
      sent: 0, invalidTokens: [], failures: ['no-tokens'], results: []
    });

    const d = await run({ fcmToken: 'x' });
    expect(d.hint).toContain('لا رمزَ لهذا الحساب');
  });

  it('والخادمُ بلا اعتماد فايربيس يسبقهما', async () => {
    ownerWith(['a']);
    sendPush.mockResolvedValue({
      sent: 0, invalidTokens: [], failures: ['no-credentials'], results: []
    });

    const d = await run({ fcmToken: 'a' });
    expect(d.hint).toContain('بلا اعتماد فايربيس');
  });
});

describe('فحصُ الإشعارات: الأخطاءُ تُعَدّ ولا تُسرَد', () => {
  it('**خمسةٌ وعشرون سطراً متطابقاً تصير سطراً وعدداً**', async () => {
    const tokens = Array.from({ length: 25 }, (_, i) => `ios${i}`);
    ownerWith(['mine', ...tokens]);
    fcmReplies([
      { token: 'mine', success: true, code: null },
      ...tokens.map((t) => ({ token: t, success: false, code: APNS }))
    ]);

    const d = await run({ fcmToken: 'mine' });
    expect(d.failureCounts).toEqual({ [APNS]: 25 });
    // والقائمةُ أسماءٌ لا تكرار — وكانت خمسةً وعشرين سطراً تملأ الشاشة
    expect(d.failures).toEqual([APNS]);
  });

  it('ويُعَدّ كلُّ نوعٍ على حدة', async () => {
    ownerWith(['a', 'b', 'c']);
    fcmReplies([
      { token: 'a', success: false, code: APNS },
      { token: 'b', success: false, code: DEAD },
      { token: 'c', success: false, code: APNS }
    ]);

    const d = await run({ fcmToken: 'a' });
    expect(d.failureCounts).toEqual({ [APNS]: 2, [DEAD]: 1 });
    // والميّتُ يُقلَّم، والفاشلُ لعلّةٍ في الإعداد يبقى
    expect(d.pruned).toBe(1);
  });
});
