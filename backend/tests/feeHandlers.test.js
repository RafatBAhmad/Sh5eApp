jest.mock('../src/models/User', () => ({
  find: jest.fn(), findOne: jest.fn(), updateOne: jest.fn(),
  memberQuery: jest.fn(() => ({ memberships: {} }))
}));
jest.mock('../src/models/Institute', () => ({ findById: jest.fn() }));
jest.mock('../src/models/FeePayment', () => ({
  find: jest.fn(), create: jest.fn(), deleteOne: jest.fn(), aggregate: jest.fn()
}));
jest.mock('../src/utils/notify', () => ({ notify: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/utils/studentScope', () => ({
  scopedStudentIds: jest.fn(), canViewStudent: jest.fn()
}));
jest.mock('../src/utils/logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn()
}));

const User = require('../src/models/User');
const Institute = require('../src/models/Institute');
const FeePayment = require('../src/models/FeePayment');
const { notify } = require('../src/utils/notify');
const { scopedStudentIds, canViewStudent } = require('../src/utils/studentScope');
const {
  getStatus, pay, remind, setStudentFee
} = require('../src/controllers/feeController');

/**
 * **رسومُ الطلاب — المناولُ نفسُه.**
 *
 * «الطالبُ يدفع للشيخ، فيفتح التطبيقَ عند اسمه ويكبس زرَّ دفع الرسوم.
 * ويظهر من دفع ومن لم يدفع وكم باقٍ، ومن هم المتأخّرون.»
 */

const INST = 'inst-1';
const TZ = 'Asia/Hebron';

const mkRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

const admin = { _id: 'adm', role: 'admin', institute: INST };
const teacher = { _id: 'tch', role: 'teacher', institute: INST };

const instituteDoc = (fee = {}) => ({
  _id: INST,
  settings: {
    timezone: TZ,
    studentFee: {
      enabled: true, amount: 100, currency: 'شيكل', dueDay: 5, ...fee
    }
  }
});

/** طالبٌ في الدار — و`feeAmount` يخالف رسمَها إن كُتب */
const student = (id, name, feeAmount, parentId = null) => ({
  _id: id,
  name,
  parentId,
  memberships: [{ institute: INST, role: 'student', feeAmount }]
});

const setInstitute = (doc) => {
  Institute.findById.mockReturnValue({ lean: jest.fn().mockResolvedValue(doc) });
};
const setStudents = (list) => {
  User.find.mockReturnValue({
    select: jest.fn(() => ({ lean: jest.fn().mockResolvedValue(list) }))
  });
};
const setPayments = (list) => {
  FeePayment.find.mockReturnValue({
    select: jest.fn(() => ({ lean: jest.fn().mockResolvedValue(list) }))
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  User.memberQuery.mockReturnValue({ memberships: {} });
  scopedStudentIds.mockResolvedValue({ all: true, ids: null });
  canViewStudent.mockResolvedValue(true);
});

describe('حالُ الشهر وإحصاؤه', () => {
  const call = async (user = admin, query = { year: 2026, month: 3 }) => {
    const res = mkRes();
    await getStatus({ user, query }, res);
    return res.json.mock.calls[0][0].data;
  };

  it('**من دفع ومن لم يدفع وكم باقٍ**', async () => {
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أحمد'), student('s2', 'محمد')]);
    setPayments([{ student: 's1', amount: 100 }]);

    const d = await call();
    const byId = Object.fromEntries(d.rows.map((r) => [r.student.id, r]));
    expect(byId.s1.state).toBe('paid');
    expect(byId.s1.remaining).toBe(0);
    expect(byId.s2.remaining).toBe(100);
    expect(d.summary.collected).toBe(100);
    expect(d.summary.remaining).toBe(100);
  });

  it('**ودفعاتُ الشهر تُجمَع ولا تُستبدَل**', async () => {
    // من دفع نصفَه ثمّ أتمّه له صفّان — ولو أُخذ الأخيرُ وحدَه لَبقي ناقصاً
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أحمد')]);
    setPayments([
      { student: 's1', amount: 40 },
      { student: 's1', amount: 60 }
    ]);

    const d = await call();
    expect(d.rows[0].paid).toBe(100);
    expect(d.rows[0].state).toBe('paid');
  });

  it('**والمعفى لا يُحسَب في المحصَّل ولا في الباقي**', async () => {
    // وخلطُه بالمدفوع يرفع المحصَّلَ بما لم يُقبَض
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أحمد'), student('s2', 'يتيم', 0)]);
    setPayments([]);

    const d = await call();
    const exempt = d.rows.find((r) => r.student.id === 's2');
    expect(exempt.state).toBe('exempt');
    expect(exempt.due).toBe(0);
    expect(d.summary.exempt).toBe(1);
    expect(d.summary.students).toBe(1);
    expect(d.summary.expected).toBe(100);
  });

  it('ورسمٌ خاصٌّ يسبق رسمَ الدار', async () => {
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أخٌ ثانٍ', 60)]);
    setPayments([{ student: 's1', amount: 60 }]);

    const d = await call();
    expect(d.rows[0].due).toBe(60);
    expect(d.rows[0].state).toBe('paid');
  });

  it('**ونطاقُ الشيخ طلابُه** — فلا يقرأ كشفَ غيره', async () => {
    setInstitute(instituteDoc());
    scopedStudentIds.mockResolvedValue({ all: false, ids: ['s1'] });
    setStudents([student('s1', 'أحمد')]);
    setPayments([]);

    await call(teacher);
    const q = User.find.mock.calls[0][0];
    expect(q._id).toEqual({ $in: ['s1'] });
  });

  it('وشيخٌ بلا طلابٍ لا يقرأ الدارَ كلَّها', async () => {
    setInstitute(instituteDoc());
    scopedStudentIds.mockResolvedValue({ all: false, ids: [] });
    setPayments([]);

    const d = await call(teacher);
    expect(User.find).not.toHaveBeenCalled();
    expect(d.rows).toEqual([]);
  });

  it('وشهرٌ لا يصحّ يُردّ', async () => {
    setInstitute(instituteDoc());
    const res = mkRes();
    await getStatus({ user: admin, query: { year: 2026, month: 13 } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('تسجيلُ الدفعة', () => {
  const callPay = async (body, user = teacher) => {
    const res = mkRes();
    await pay({ user, body }, res);
    return res;
  };

  beforeEach(() => {
    User.findOne.mockReturnValue({
      select: jest.fn(() => ({
        lean: jest.fn().mockResolvedValue(student('s1', 'أحمد'))
      }))
    });
    FeePayment.aggregate.mockResolvedValue([]);
    FeePayment.create.mockResolvedValue({ _id: 'p1' });
  });

  it('تُسجَّل بمبلغها وشهرِها', async () => {
    setInstitute(instituteDoc());
    const res = await callPay({ studentId: 's1', amount: 100, year: 2026, month: 3 });

    expect(res.status).toHaveBeenCalledWith(201);
    const row = FeePayment.create.mock.calls[0][0];
    expect(row.amount).toBe(100);
    expect(row.year).toBe(2026);
    expect(row.month).toBe(3);
    expect(row.recordedBy).toBe('tch');
  });

  it('**وبلا مبلغٍ يُحسَب الباقي عليه** — لا الرسمُ كاملاً', async () => {
    setInstitute(instituteDoc());
    FeePayment.aggregate.mockResolvedValue([{ _id: null, sum: 40 }]);
    await callPay({ studentId: 's1', year: 2026, month: 3 });
    expect(FeePayment.create.mock.calls[0][0].amount).toBe(60);
  });

  it('**ولا تُقبَل والرسومُ مُطفأة**', async () => {
    setInstitute(instituteDoc({ enabled: false }));
    const res = await callPay({ studentId: 's1', amount: 100 });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(FeePayment.create).not.toHaveBeenCalled();
  });

  it('**ولا يقبض الشيخُ من طالبِ غيره**', async () => {
    setInstitute(instituteDoc());
    canViewStudent.mockResolvedValue(false);
    const res = await callPay({ studentId: 'sX', amount: 100 });
    expect(res.status).toHaveBeenCalledWith(403);
    expect(FeePayment.create).not.toHaveBeenCalled();
  });

  it('ومبلغٌ صفرٌ أو سالبٌ يُردّ', async () => {
    setInstitute(instituteDoc());
    for (const bad of [0, -5]) {
      jest.clearAllMocks();
      User.findOne.mockReturnValue({
        select: jest.fn(() => ({
          lean: jest.fn().mockResolvedValue(student('s1', 'أحمد'))
        }))
      });
      canViewStudent.mockResolvedValue(true);
      setInstitute(instituteDoc());
      const res = await callPay({ studentId: 's1', amount: bad });
      expect(res.status).toHaveBeenCalledWith(400);
    }
  });
});

describe('تذكيرُ المتأخّرين', () => {
  const callRemind = async (body = { year: 2026, month: 3 }) => {
    const res = mkRes();
    await remind({ user: admin, body }, res);
    return res;
  };

  it('**يُذكَّر المتأخّرُ ووليُّه معاً** — هو الذي يدفع', async () => {
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أحمد', null, 'dad1')]);
    setPayments([]);

    await callRemind();
    expect(notify).toHaveBeenCalledTimes(1);
    const arg = notify.mock.calls[0][0];
    expect(arg.recipient).toEqual(['s1', 'dad1']);
    expect(arg.type).toBe('fee_reminder');
    expect(arg.message).toContain('100');
  });

  it('**ولا يُذكَّر من دفع ولا المعفى**', async () => {
    setInstitute(instituteDoc());
    setStudents([
      student('s1', 'دافع'),
      student('s2', 'معفى', 0),
      student('s3', 'متأخّر')
    ]);
    setPayments([{ student: 's1', amount: 100 }]);

    const res = await callRemind();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0].recipient).toEqual(['s3']);
    expect(res.json.mock.calls[0][0].data.reminded).toBe(1);
  });

  it('**والمتأخّرُ الجزئيُّ يُذكَّر بالباقي لا بالرسم كلِّه**', async () => {
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أحمد')]);
    setPayments([{ student: 's1', amount: 40 }]);

    await callRemind();
    expect(notify.mock.calls[0][0].message).toContain('60');
  });

  it('ومن اختِيروا بأعيانهم يُذكَّرون وحدَهم', async () => {
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أوّل'), student('s2', 'ثانٍ')]);
    setPayments([]);

    await callRemind({ year: 2026, month: 3, studentIds: ['s2'] });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0].recipient).toEqual(['s2']);
  });

  it('ولا متأخّرين فلا إشعار', async () => {
    setInstitute(instituteDoc());
    setStudents([student('s1', 'أحمد')]);
    setPayments([{ student: 's1', amount: 100 }]);

    const res = await callRemind();
    expect(notify).not.toHaveBeenCalled();
    expect(res.json.mock.calls[0][0].data.reminded).toBe(0);
  });
});

describe('رسمُ الطالب الخاصّ', () => {
  it('صفرٌ يُعفيه، وفراغٌ يُرجعه إلى رسم الدار', async () => {
    User.updateOne.mockResolvedValue({ modifiedCount: 1 });

    const res1 = mkRes();
    await setStudentFee({ user: admin, params: { id: 's1' }, body: { amount: 0 } }, res1);
    expect(User.updateOne.mock.calls[0][1].$set['memberships.$.feeAmount']).toBe(0);
    expect(res1.json.mock.calls[0][0].message).toContain('أُعفي');

    jest.clearAllMocks();
    User.updateOne.mockResolvedValue({ modifiedCount: 1 });
    const res2 = mkRes();
    await setStudentFee({ user: admin, params: { id: 's1' }, body: { amount: null } }, res2);
    expect(User.updateOne.mock.calls[0][1].$set['memberships.$.feeAmount']).toBeNull();
  });

  it('**ويُقيَّد بالدار** — فلا يُعدَّل رسمُ عضوٍ في دارٍ أخرى', async () => {
    User.updateOne.mockResolvedValue({ modifiedCount: 0 });
    const res = mkRes();
    await setStudentFee({ user: admin, params: { id: 'sX' }, body: { amount: 50 } }, res);

    expect(User.updateOne.mock.calls[0][0]['memberships.institute']).toBe(INST);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});
