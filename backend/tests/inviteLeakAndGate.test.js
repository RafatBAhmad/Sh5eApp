jest.mock('../src/models/Institute', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/services/chatRooms', () => ({ syncGeneralRoomAsync: jest.fn() }));
jest.mock('../src/utils/notify', () => ({ notify: jest.fn() }));
jest.mock('../src/utils/platformAdmin', () => ({
  isPlatformAdmin: jest.fn(() => false),
  findPlatformAdminIds: jest.fn(async () => [])
}));
jest.mock('../src/utils/logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()
}));

const Institute = require('../src/models/Institute');
const User = require('../src/models/User');
const { getMyInstitute, joinInstitute } = require('../src/controllers/instituteController');

/**
 * **المناولانِ نفسُهما** — فالحارسُ الصحيحُ لا ينفع إن لم يُنادَ.
 *
 * ١. `GET /institutes/me` كان يُفرد `toObject()` كلَّه، فيصل
 *    `inviteCode` إلى كلّ عضوٍ وفيهم الطالب. والتطبيقُ يُخفيه في
 *    الشاشة — **وذلك إخفاءٌ في الواجهة لا منعٌ في الخادم**.
 * ٢. و`joinInstitute` كان يكتب شرطَه بيده، و`resolveInviteCode` يكتب
 *    غيرَه — فافترقا وسقط إغلاقُ التسجيل من أحدهما.
 */

const INST_ID = 'inst-1';

const mkRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const instituteDoc = (over = {}) => ({
  _id: INST_ID,
  name: 'دار الفرقان',
  isActive: true,
  approvalStatus: 'approved',
  settings: { allowStudentRegistration: true },
  inviteCode: 'A1B2C3D4',
  inviteCodeExpiresAt: new Date(Date.now() + 3600_000),
  isInviteCodeValid: () => true,
  toObject() {
    const { toObject, isInviteCodeValid, ...rest } = this;
    return { ...rest };
  },
  ...over
});

beforeEach(() => jest.clearAllMocks());

describe('رمزُ الدعوة لا يصل الطالب', () => {
  const callAs = async (role) => {
    const doc = instituteDoc();
    Institute.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue(doc) });
    const res = mkRes();
    await getMyInstitute({ user: { institute: INST_ID, role } }, res);
    return res.json.mock.calls[0][0].data;
  };

  it('**الطالبُ لا يرى الرمزَ ولا تاريخَه**', async () => {
    const data = await callAs('student');
    expect(data.inviteCode).toBeUndefined();
    expect(data.inviteCodeExpiresAt).toBeUndefined();
    // ويبقى ما يَعنيه
    expect(data.name).toBe('دار الفرقان');
  });

  it('والمعلّمُ كذلك — فليس له أن يدعوَ', async () => {
    const data = await callAs('teacher');
    expect(data.inviteCode).toBeUndefined();
  });

  it('ووليُّ الأمر كذلك', async () => {
    const data = await callAs('parent');
    expect(data.inviteCode).toBeUndefined();
  });

  it('ويراه المديرُ ومديرُ الدار — وهما مَن يملك توليدَه', async () => {
    for (const role of ['super_admin', 'admin']) {
      const data = await callAs(role);
      expect(data.inviteCode).toBe('A1B2C3D4');
      expect(data.inviteCodeValid).toBe(true);
    }
  });

  it('ولا يُسرَّب في الردِّ كلِّه بأيّ مفتاحٍ آخر', async () => {
    const data = await callAs('student');
    expect(JSON.stringify(data)).not.toContain('A1B2C3D4');
  });
});

describe('بابُ الانضمام يُنادي الحارسَ الواحد', () => {
  const joinWith = async (over) => {
    Institute.findOne.mockResolvedValue(instituteDoc(over));
    const res = mkRes();
    await joinInstitute(
      { body: { inviteCode: 'a1b2c3d4' }, user: { _id: 'u1' } },
      res
    );
    return res;
  };

  it('**يُردّ ٤٠٣ إن كان التسجيلُ مغلقاً**', async () => {
    const res = await joinWith({ settings: { allowStudentRegistration: false } });
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].message).toContain('مغلق');
    expect(User.findById).not.toHaveBeenCalled();
  });

  it('**ويُردّ إن كانت الدارُ بانتظار الموافقة** — ولم يكن يُفحَص', async () => {
    const res = await joinWith({ approvalStatus: 'pending' });
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json.mock.calls[0][0].message).toContain('موافقة');
  });

  it('ويُردّ ٤٠٠ لرمزٍ منتهٍ', async () => {
    const res = await joinWith({ isInviteCodeValid: () => false });
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('ويُردّ ٤٠٤ لرمزٍ لا دارَ له', async () => {
    Institute.findOne.mockResolvedValue(null);
    const res = mkRes();
    await joinInstitute({ body: { inviteCode: 'ZZZZZZZZ' }, user: { _id: 'u1' } }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('**ودارٌ قديمةٌ بلا `approvalStatus` يُسمح بها** — فلا تُقفل على أهلها', async () => {
    User.findById.mockResolvedValue({
      _id: 'u1',
      memberships: [],
      membershipFor: () => undefined,
      setActiveMembership: jest.fn(),
      save: jest.fn().mockResolvedValue({})
    });
    const res = await joinWith({ approvalStatus: undefined });
    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(User.findById).toHaveBeenCalled();
  });
});
