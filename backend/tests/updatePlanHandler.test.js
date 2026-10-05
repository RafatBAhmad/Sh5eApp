jest.mock('../src/models/StudyPlan', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/Group', () => ({
  findById: jest.fn(), findOne: jest.fn(), find: jest.fn()
}));
jest.mock('../src/models/User', () => ({ findOne: jest.fn(), find: jest.fn() }));
jest.mock('../src/utils/studentScope', () => ({
  canViewStudent: jest.fn(() => Promise.resolve(true))
}));

const StudyPlan = require('../src/models/StudyPlan');
const Group = require('../src/models/Group');
const { updatePlan } = require('../src/controllers/studyPlanController');

/**
 * **تعديلُ الخطة في المناول نفسِه** — وصلُ الأيام الموروثة بالاشتقاق.
 *
 * فالدوالُّ مفحوصةٌ مُفرَّقةً: `applyDerivedMeetings` على أيامٍ
 * مُعطاة، و`inheritedDays` على حلقةٍ مُحاكاة. **وما بينهما لم يكن
 * مفحوصاً**: أن تُوصَل الثانيةُ بالأولى في `updatePlan`، وأن يُنادى
 * `applyWeeklyCount` بعدها فيبني على عددها لا على الموروث. وهو أخطرُ
 * ما في الباب: عقدان صحيحان يُركَّبان على غير وجههما.
 *
 * والفصلُ ههنا: من ١/١٠ إلى ١/١١ ٢٠٢٦ — تسعةُ لقاءاتٍ على ثلاثاءٍ
 * وخميس، وأربعةٌ على الثلاثاء وحدَه، وخمسةٌ على السبت.
 */
const TERM = {
  startDate: new Date('2026-10-01'),
  endDate: new Date('2026-11-01')
};

/** وثيقةٌ تكفي ما يمسّه المناول: `Object.assign` ثمّ `save` */
const planDoc = ({ days = [], totalMeetings = null, group = 'g1' }) => ({
  _id: 'p1',
  institute: 'i1',
  scope: 'group',
  period: 'term',
  group,
  student: null,
  isActive: true,
  isPrimary: false,
  ...TERM,
  term: { days: [...days], totalMeetings, meetingsPerWeek: null },
  save: jest.fn(() => Promise.resolve())
});

const having = (schedule) => {
  Group.findById.mockReturnValue({
    select: () => ({ lean: () => Promise.resolve({ _id: 'g1', schedule }) })
  });
};

const callUpdate = async (plan, body) => {
  StudyPlan.findOne.mockReturnValue(Promise.resolve(plan));
  let status = 200;
  let body2 = null;
  const res = {
    status(c) { status = c; return this; },
    json(p) { body2 = p; return this; }
  };
  await updatePlan({
    params: { id: 'p1' },
    body,
    user: { institute: 'i1', _id: 'u1', role: 'admin' }
  }, res);
  return { status, body: body2 };
};

describe('تعديلُ الخطة', () => {
  beforeEach(() => jest.clearAllMocks());

  /**
   * **فمحوُ الأيام يرجع بالعدد إلى أيام الحلقة — موصولاً في المناول.**
   *
   * خطّةٌ أيامُها ثلاثاءُ وخميسٌ وعددُها تسعة، فيُمحى تخصيصُها
   * (`days: []`) ودوامُ حلقتها الثلاثاءُ وحدَه. فلولا وصلُ
   * `inheritedDays` بالاشتقاق لَبقي التسعةُ: أربعةٌ لها تاريخٌ وخمسةٌ
   * بلا موضعٍ من التقويم.
   */
  test('**فمحوُ الأيام يُعيد الحسابَ على أيام الحلقة**', async () => {
    having([{ day: 'tuesday', time: '18:00' }]);
    const plan = planDoc({ days: ['tuesday', 'thursday'], totalMeetings: 9 });

    const { status } = await callUpdate(plan, { term: { days: [] } });

    expect(status).toBe(200);
    expect(Group.findById).toHaveBeenCalledWith('g1');
    expect(plan.term.days).toEqual([]);
    expect(plan.term.totalMeetings).toBe(4);
    expect(plan.save).toHaveBeenCalled();
  });

  /**
   * **ونصيبُ الأسبوع يُبنى على العدد المشتقّ لا على الموروث** — وهذا
   * ترتيبُ النداءين: الاشتقاقُ ثمّ القسمةُ عليه
   */
  test('**ونصيبُ الأسبوع على العدد المشتقّ**', async () => {
    having([{ day: 'tuesday' }, { day: 'thursday' }]);
    const plan = planDoc({ days: [], totalMeetings: 40 });

    await callUpdate(plan, { term: { days: [] } });

    // تسعةُ لقاءاتٍ في اثنين وثلاثين يوماً ≈ أربعةُ أسابيعَ ونصف
    expect(plan.term.totalMeetings).toBe(9);
    expect(plan.term.meetingsPerWeek).toBe(2);
  });

  /**
   * **وعددٌ في الطلب لا يُدهَس** — ولا تُستدعى له الحلقةُ أصلاً
   */
  test('**وعددٌ مكتوبٌ في الطلب يبقى**', async () => {
    having([{ day: 'tuesday' }]);
    const plan = planDoc({ days: ['tuesday', 'thursday'], totalMeetings: 9 });

    await callUpdate(plan, { term: { days: [], totalMeetings: 6 } });

    expect(plan.term.totalMeetings).toBe(6);
    expect(Group.findById).not.toHaveBeenCalled();
  });

  /**
   * **وتعديلٌ لا يمسّ الجدولَ لا يُعيد الحساب** — فـ`plan.term` في
   * وثيقة mongoose لا تكون فارغةً أبداً، فالحارسُ الأوّل وحدَه لا يكفي
   */
  test('**وتبديلُ العنوان لا يُعيد حسابَ العدد**', async () => {
    having([{ day: 'tuesday' }]);
    const plan = planDoc({ days: ['tuesday', 'thursday'], totalMeetings: 40 });

    await callUpdate(plan, { title: 'عنوانٌ جديد' });

    expect(plan.term.totalMeetings).toBe(40);
    expect(Group.findById).not.toHaveBeenCalled();
  });

  /**
   * **ومدُّ نهاية الفصل يُعيد الحسابَ على المحفوظ** — وهو المقصود:
   * التواريخُ هي التي تُحدّد العدد
   */
  test('**ومدُّ النهاية يُعيد الحسابَ**', async () => {
    having([{ day: 'saturday' }]);
    const plan = planDoc({ days: [], totalMeetings: 5 });

    await callUpdate(plan, { endDate: '2026-12-01' });

    // سبوتُ المدّة من ١/١٠ إلى ١/١٢
    expect(plan.term.totalMeetings).toBe(9);
  });

  /**
   * **وتعذُّرُ قراءةِ الحلقة لا يُسقط الحفظَ ولا يمحو العدد** — فقراءةُ
   * أيامٍ احتياطيةٍ لا تُبطل تعديلَ خطةٍ كاملة
   */
  test('**وتعذُّرُ قراءةِ الحلقة لا يُسقط الحفظ**', async () => {
    Group.findById.mockImplementation(() => {
      throw new Error('لا تُجيب');
    });
    const plan = planDoc({ days: [], totalMeetings: 12 });

    const { status } = await callUpdate(plan, { term: { days: [] } });

    expect(status).toBe(200);
    expect(plan.term.totalMeetings).toBe(12);
    expect(plan.save).toHaveBeenCalled();
  });

  /**
   * **وما ليس قائمةً لا يُقرأ محواً** — في المناول كما في التنقية:
   * خطّةٌ خُصّت بأيامها لا ترجع إلى حلقتها بغلطةِ هجاء
   */
  test('**وقائمةٌ لا يبقى منها يومٌ لا تمحو التخصيص**', async () => {
    having([{ day: 'saturday' }]);
    const plan = planDoc({ days: ['tuesday', 'thursday'], totalMeetings: 9 });

    await callUpdate(plan, { term: { days: ['Tues'] } });

    expect(plan.term.days).toEqual(['tuesday', 'thursday']);
    expect(plan.term.totalMeetings).toBe(9);
  });
});
