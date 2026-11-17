const {
  joinRejection,
  JOIN_MESSAGES,
  JOIN_STATUS
} = require('../src/utils/instituteJoinGate');

/**
 * **بابُ الانضمام** — خالصاً بلا قاعدةٍ ولا طلب.
 *
 * وأصلُه أنّ الشرطَ كان مكتوباً مرّتين فافترقا: `joinInstitute` يفحص
 * إغلاقَ التسجيل، و`resolveInviteCode` لا يفحصه. فمن أغلق بابَ داره
 * منع القديمَ ولم يمنع الجديد.
 */

const dar = (over = {}) => ({
  isActive: true,
  approvalStatus: 'approved',
  settings: { allowStudentRegistration: true },
  isInviteCodeValid: () => true,
  ...over
});

describe('ما يُقبَل', () => {
  it('دارٌ مقبولةٌ ورمزُها صالحٌ وبابُها مفتوح', () => {
    expect(joinRejection(dar())).toBeNull();
  });

  it('**ودارٌ قديمةٌ بلا `approvalStatus` مقبولة**', () => {
    // تساهُلُ `requireInstitute` بعينه. ولو شُدِّد لَأُقفلت كلُّ دارٍ
    // أُنشئت قبل بابِ الموافقة على أهلها، وهم لم يُذنبوا
    expect(joinRejection(dar({ approvalStatus: undefined }))).toBeNull();
    expect(joinRejection(dar({ approvalStatus: '' }))).toBeNull();
  });

  it('**ودارٌ منتظِرةُ الموافقةِ يُنضَمّ إليها** — والمنعُ كان يكسر مساراً', () => {
    // الدارُ تُنشَأ `pending` بالضرورة، فمن أنشأ داراً ثانيةً لم يستطع
    // أحدٌ أن ينضمّ إليها. **ولا يُكسَب بالمنع شيء**: `requireInstitute`
    // يحجبها عن كلّ مسارٍ أصلاً
    expect(joinRejection(dar({ approvalStatus: 'pending' }))).toBeNull();
  });

  it('**وغيابُ `settings` لا يُقرأ إغلاقاً**', () => {
    // وثيقةٌ ناقصةٌ تُقفل داراً لم تُغلِق — والافتراضُ في النموذج فتحٌ
    expect(joinRejection(dar({ settings: undefined }))).toBeNull();
    expect(joinRejection(dar({ settings: {} }))).toBeNull();
  });

  it('ووثيقةُ `lean()` بلا توابعَ تُحسَب بتاريخها', () => {
    const lean = dar({
      isInviteCodeValid: undefined,
      inviteCodeExpiresAt: new Date(Date.now() + 60 * 60 * 1000)
    });
    expect(joinRejection(lean)).toBeNull();
  });
});

describe('ما يُردّ', () => {
  it('لا دارَ بهذا الرمز', () => {
    expect(joinRejection(null)).toBe('invalid');
    expect(joinRejection(undefined)).toBe('invalid');
  });

  it('دارٌ مُعطَّلة', () => {
    expect(joinRejection(dar({ isActive: false }))).toBe('invalid');
  });

  it('رمزٌ منتهٍ — ويُفصَل عن غير الموجود', () => {
    expect(joinRejection(dar({ isInviteCodeValid: () => false }))).toBe('expired');
    // ولصاحبه بابٌ يُقال له، وللآخر لا باب
    expect(JOIN_MESSAGES.expired).not.toBe(JOIN_MESSAGES.invalid);
  });

  it('ووثيقةُ `lean()` منتهيةُ التاريخ تُردّ كذلك', () => {
    expect(
      joinRejection(
        dar({
          isInviteCodeValid: undefined,
          inviteCodeExpiresAt: new Date(Date.now() - 1000)
        })
      )
    ).toBe('expired');
    expect(
      joinRejection(dar({ isInviteCodeValid: undefined, inviteCodeExpiresAt: null }))
    ).toBe('expired');
  });

  it('**ودارٌ رُدَّ طلبُها لا تُستأنَف بضمّ أعضاء**', () => {
    expect(joinRejection(dar({ approvalStatus: 'rejected' }))).toBe('rejected');
  });

  it('**وبابُ التسجيل مغلق** — وهي الثغرةُ التي كانت تُتجاوَز', () => {
    expect(
      joinRejection(dar({ settings: { allowStudentRegistration: false } }))
    ).toBe('closed');
  });
});

describe('ترتيبُ الأسباب', () => {
  it('الرمزُ المنتهي يسبق الإغلاقَ — فلا يُقال «مغلق» لرمزٍ ميّت', () => {
    const d = dar({
      isInviteCodeValid: () => false,
      settings: { allowStudentRegistration: false }
    });
    expect(joinRejection(d)).toBe('expired');
  });

  it('وعدمُ الوجود يسبق كلَّ شيء', () => {
    expect(joinRejection(null)).toBe('invalid');
  });
});

describe('الرسائلُ والحالات', () => {
  it('لكلِّ سببٍ رسالتُه وحالتُه', () => {
    for (const reason of ['invalid', 'expired', 'rejected', 'closed']) {
      expect(typeof JOIN_MESSAGES[reason]).toBe('string');
      expect(JOIN_MESSAGES[reason].length).toBeGreaterThan(0);
      expect(JOIN_STATUS[reason]).toBeGreaterThanOrEqual(400);
    }
  });

  it('**ولا يُفشى في الرسالة ما لا يَعني صاحبَها**', () => {
    // لا اسمَ دارٍ ولا رمز — فالردُّ يصل لمن خمّن كما يصل لمن دُعي
    for (const m of Object.values(JOIN_MESSAGES)) {
      expect(m).not.toMatch(/[A-F0-9]{8}/);
    }
  });
});
