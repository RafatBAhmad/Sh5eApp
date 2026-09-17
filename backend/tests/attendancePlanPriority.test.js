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
        { _id: 'pG', title: 'خطة الحلقة', scope: 'group', group: 'grpA' },
        { _id: 'pS', title: 'عم', scope: 'student', group: 'grpA' }
      ]
    );
  };

  it('**الفرديةُ تتقدّم على خطة الحلقة — ولا يُترَك للترتيب**', async () => {
    twoPlans();
    const out = await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA');
    const mem = out[STUDENT].memorize;

    expect(mem.planTitle).toBe('عم');
    expect(mem.due.label).toContain('570');
  });

  it('ولا يتبدّل الجوابُ بتبدّل ترتيب قاعدة البيانات', async () => {
    twoPlans();
    const first = (await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA'))[STUDENT];

    // النتيجةُ نفسُها مقلوبةً — وكان هذا وحده يقلب الجواب
    feed(
      [
        { student: STUDENT, track: 'memorize', plan: 'pS', items: [item(1, 570, 572)] },
        { student: STUDENT, track: 'memorize', plan: 'pG', items: [item(1, 1, 3)] }
      ],
      [
        { _id: 'pG', title: 'خطة الحلقة', scope: 'group', group: 'grpA' },
        { _id: 'pS', title: 'عم', scope: 'student', group: 'grpA' }
      ]
    );
    const second = (await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA'))[STUDENT];

    expect(second.memorize.planTitle).toBe(first.memorize.planTitle);
    expect(second.memorize.due.label).toBe(first.memorize.due.label);
  });

  it('ويُعَدّ المزاحِمُ ليُخبَر به — لا يُطرَح بصمت', async () => {
    twoPlans();
    const out = await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA');
    expect(out[STUDENT].memorize.otherPlans).toBe(1);
  });

  it('وخطةُ الحلقة تتقدّم على خطة الدار', async () => {
    feed(
      [
        { student: STUDENT, track: 'memorize', plan: 'pI', items: [item(1, 1, 3)] },
        {
          student: STUDENT, track: 'memorize', plan: 'pG', group: 'grpA',
          items: [item(1, 40, 42)]
        }
      ],
      [
        { _id: 'pI', title: 'خطة الدار', scope: 'institute' },
        { _id: 'pG', title: 'خطة الحلقة', scope: 'group', group: 'grpA' }
      ]
    );
    const out = await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA');
    expect(out[STUDENT].memorize.planTitle).toBe('خطة الحلقة');
  });

  /**
   * **وخطةُ الدار تتقدّم على ما نُسب إلى حلقةٍ أخرى** — وإن كان أخصَّ
   * منها: فالخصوصُ يُقدَّم في موضعه، وخطةُ الدار تنطبق على هذه الجلسة
   * وتلك لا تنطبق.
   */
  it('وخطةُ الدار تتقدّم على خطة حلقته الأخرى', async () => {
    feed(
      [
        { student: STUDENT, track: 'memorize', plan: 'pI', items: [item(1, 1, 3)] },
        {
          student: STUDENT, track: 'memorize', plan: 'pG', group: 'grpB',
          items: [item(1, 40, 42)]
        }
      ],
      [
        { _id: 'pI', title: 'خطة الدار', scope: 'institute' },
        { _id: 'pG', title: 'خطة حلقته الأخرى', scope: 'group', group: 'grpB' }
      ]
    );
    const out = await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA');
    expect(out[STUDENT].memorize.planTitle).toBe('خطة الدار');
  });

  it('وخطةٌ واحدةٌ لا مزاحمَ لها', async () => {
    feed(
      [{ student: STUDENT, track: 'memorize', plan: 'pG', items: [item(1, 5, 7)] }],
      [{ _id: 'pG', title: 'خطة الحلقة', scope: 'group' }]
    );
    const out = await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA');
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
    const out = await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA');
    expect(out[STUDENT].memorize.planTitle).toBe('عم');
    expect(out[STUDENT].review.planTitle).toBe('خطة الحلقة');
  });

  /**
   * **وحالُ الدار بعينها**: الطالبُ في حلقتين، والكشفُ كشفُ إحداهما.
   * فيُملى عليه مقرَّرُ هذه لا مقرَّرُ تلك — وكان يُملى بالقرعة.
   */
  it('**وكشفُ الحلقة يُملي مقرَّرَ خطّتها لا خطةَ حلقته الأخرى**', async () => {
    const docs = [
      {
        student: STUDENT, track: 'memorize', plan: 'pOther', group: 'grpB',
        items: [item(1, 1, 3)]
      },
      {
        student: STUDENT, track: 'memorize', plan: 'pMine', group: 'grpA',
        items: [item(1, 570, 572)]
      }
    ];
    const plans = [
      { _id: 'pOther', title: 'خطة الحلقة الأخرى', scope: 'group', group: 'grpB' },
      { _id: 'pMine', title: 'خطة الحلقة', scope: 'group', group: 'grpA' }
    ];
    feed(docs, plans);

    const mine = (await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA'))
      [STUDENT].memorize;
    expect(mine.planTitle).toBe('خطة الحلقة');
    expect(mine.due.label).toContain('570');
    // **وخطةُ حلقته الأخرى ليست مزاحِمةً هنا** — لا يراها هذا الشيخ ولا
    // يملك ردَّها، فعدُّها يُقلق ولا يدلّ. وكانت تُعَدّ
    expect(mine.otherPlans).toBe(0);

    // وكشفُ الحلقة الأخرى يُملي خطّتَها هي
    feed(docs, plans);
    const other = (await __plannedForStudents('inst', [STUDENT], new Date(), 'grpB'))
      [STUDENT].memorize;
    expect(other.planTitle).toBe('خطة الحلقة الأخرى');
  });

  it('ولا جدولَ فلا مقرَّر', async () => {
    feed([], []);
    const out = await __plannedForStudents('inst', [STUDENT], new Date(), 'grpA');
    expect(out).toEqual({});
  });
});
