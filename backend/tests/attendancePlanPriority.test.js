/**
 * **كشفُ الحضور حين يكون للطالب أكثرُ من خطة.**
 *
 * للطالب جداولُ لا جدول: فرديةٌ، وخطةُ حلقته، وخطةُ داره. وكان الكشفُ
 * يقرؤها بمفتاحَي الطالب والمسار، فيدهس آخرُ ما جاء من قاعدة البيانات
 * ما قبله — **وأيُّها يظهر متروكٌ لترتيبٍ لا يضبطه أحد**. فيقرأ الشيخُ
 * «الصفحات ١-٣» ولا يدري من أيّ خطةٍ جاءت، ويتبدّل بين فتحةٍ وأخرى.
 *
 * ويُختبَر بلا قاعدة بيانات: تُزوَّر قراءةُ الجداول والخطط، ويبقى ما
 * بينهما — وهو موضعُ الحكم — على أصله.
 */

jest.mock('../src/models/PlanProgress', () => ({ find: jest.fn() }));
jest.mock('../src/models/StudyPlan', () => ({ find: jest.fn() }));

const PlanProgress = require('../src/models/PlanProgress');
const StudyPlan = require('../src/models/StudyPlan');
const { __plannedForStudents } = require('../src/controllers/attendanceController');

const STUDENT = 'stu1';

/** لقاءٌ معلَّقٌ بمدىً من الصفحات */
const item = (index, from, to) => ({
  index,
  type: 'new',
  status: 'pending',
  sessionDate: null,
  fromPage: from,
  toPage: to,
  newFromPage: from,
  newToPage: to,
  pages: to - from + 1
});

const feed = (docs, plans) => {
  PlanProgress.find.mockReturnValue({ select: () => ({ lean: async () => docs }) });
  StudyPlan.find.mockReturnValue({ select: () => ({ lean: async () => plans }) });
};

beforeEach(() => jest.clearAllMocks());

describe('مقرّرُ اليوم حين تتزاحم الخطط', () => {
  /** الحالُ التي شكا منها صاحبُ الدار: فرديةٌ وخطةُ حلقة معاً */
  const twoPlans = () => {
    feed(
      [
        { student: STUDENT, track: 'memorize', plan: 'pG', items: [item(1, 1, 3)] },
        { student: STUDENT, track: 'memorize', plan: 'pS', items: [item(1, 570, 572)] }
      ],
      [
        { _id: 'pG', title: 'خطة الحلقة', scope: 'group' },
        { _id: 'pS', title: 'عم', scope: 'student' }
      ]
    );
  };

  it('**الفرديةُ تتقدّم على خطة الحلقة — ولا يُترَك للترتيب**', async () => {
    twoPlans();
    const out = await __plannedForStudents('inst', [STUDENT], new Date());
    const mem = out[STUDENT].memorize;

    expect(mem.planTitle).toBe('عم');
    expect(mem.due.label).toContain('570');
  });

  it('ولا يتبدّل الجوابُ بتبدّل ترتيب قاعدة البيانات', async () => {
    twoPlans();
    const first = (await __plannedForStudents('inst', [STUDENT], new Date()))[STUDENT];

    // النتيجةُ نفسُها مقلوبةً — وكان هذا وحده يقلب الجواب
    feed(
      [
        { student: STUDENT, track: 'memorize', plan: 'pS', items: [item(1, 570, 572)] },
        { student: STUDENT, track: 'memorize', plan: 'pG', items: [item(1, 1, 3)] }
      ],
      [
        { _id: 'pG', title: 'خطة الحلقة', scope: 'group' },
        { _id: 'pS', title: 'عم', scope: 'student' }
      ]
    );
    const second = (await __plannedForStudents('inst', [STUDENT], new Date()))[STUDENT];

    expect(second.memorize.planTitle).toBe(first.memorize.planTitle);
    expect(second.memorize.due.label).toBe(first.memorize.due.label);
  });

  it('ويُعَدّ المزاحِمُ ليُخبَر به — لا يُطرَح بصمت', async () => {
    twoPlans();
    const out = await __plannedForStudents('inst', [STUDENT], new Date());
    expect(out[STUDENT].memorize.otherPlans).toBe(1);
  });

  it('وخطةُ الحلقة تتقدّم على خطة الدار', async () => {
    feed(
      [
        { student: STUDENT, track: 'memorize', plan: 'pI', items: [item(1, 1, 3)] },
        { student: STUDENT, track: 'memorize', plan: 'pG', items: [item(1, 40, 42)] }
      ],
      [
        { _id: 'pI', title: 'خطة الدار', scope: 'institute' },
        { _id: 'pG', title: 'خطة الحلقة', scope: 'group' }
      ]
    );
    const out = await __plannedForStudents('inst', [STUDENT], new Date());
    expect(out[STUDENT].memorize.planTitle).toBe('خطة الحلقة');
  });

  it('وخطةٌ واحدةٌ لا مزاحمَ لها', async () => {
    feed(
      [{ student: STUDENT, track: 'memorize', plan: 'pG', items: [item(1, 5, 7)] }],
      [{ _id: 'pG', title: 'خطة الحلقة', scope: 'group' }]
    );
    const out = await __plannedForStudents('inst', [STUDENT], new Date());
    expect(out[STUDENT].memorize.otherPlans).toBe(0);
    expect(out[STUDENT].memorize.planTitle).toBe('خطة الحلقة');
  });

  it('والمساران يستقلّان: حفظٌ من خطةٍ ومراجعةٌ من أخرى', async () => {
    feed(
      [
        { student: STUDENT, track: 'memorize', plan: 'pS', items: [item(1, 570, 572)] },
        { student: STUDENT, track: 'review', plan: 'pG', items: [item(1, 1, 20)] }
      ],
      [
        { _id: 'pS', title: 'عم', scope: 'student' },
        { _id: 'pG', title: 'خطة الحلقة', scope: 'group' }
      ]
    );
    const out = await __plannedForStudents('inst', [STUDENT], new Date());
    expect(out[STUDENT].memorize.planTitle).toBe('عم');
    expect(out[STUDENT].review.planTitle).toBe('خطة الحلقة');
  });

  it('ولا جدولَ فلا مقرَّر', async () => {
    feed([], []);
    const out = await __plannedForStudents('inst', [STUDENT], new Date());
    expect(out).toEqual({});
  });
});
