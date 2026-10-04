jest.mock('../src/models/Group', () => ({ find: jest.fn() }));
jest.mock('../src/models/Institute', () => ({ findById: jest.fn() }));
jest.mock('../src/models/PlanProgress', () => ({ find: jest.fn() }));
jest.mock('../src/utils/studentScope', () => ({
  canViewStudent: jest.fn(() => Promise.resolve(true))
}));
// **وتقويمُ الدار يُثبَّت ههنا** لا بتحريف `Date`: فـ`meetingDates`
// تبني تواريخَ حقيقيةً وتقرأ `toISOString`، ومن حرّف المُنشئَ حرّفها
// معها. والموضعُ الصحيح هو الذي يُسأل فيه عن تاريخ اليوم — و`zonedNow`
// عليها فحوصُها في `zonedTime.test.js`
jest.mock('../src/utils/zonedTime', () => ({ zonedNow: jest.fn() }));

const Group = require('../src/models/Group');
const Institute = require('../src/models/Institute');
const PlanProgress = require('../src/models/PlanProgress');
const { zonedNow } = require('../src/utils/zonedTime');
const {
  getNextItems,
  __workingItem: workingItem
} = require('../src/controllers/planProgressController');

/**
 * **مادّةُ اليوم تُملى من لقاء تاريخه — في المناول نفسِه.**
 *
 * وفحوصُ الأجزاء (`todayMeeting`, `planGroupDays`) تفحص الحسابَ
 * مُفرَّقاً، وهذا يفحص **ما يُرَدّ على الشاشة**: فالعقدُ قد يصحّ
 * مُفرَّقاً ويُركَّب في المناول على غير وجهه.
 *
 * والفصلُ ههنا: من ١/١٠ إلى ١/١١ ٢٠٢٦ على ثلاثاءٍ وخميس — تسعةُ
 * لقاءات، أوّلها ١/١٠ (خميس) ثمّ ٦/١٠ و٨/١٠ و١٣/١٠ و١٥/١٠ و٢٠/١٠…
 */
const TERM = {
  startDate: new Date('2026-10-01'),
  endDate: new Date('2026-11-01')
};

const item = (index, status = 'pending') => ({
  index,
  status,
  fromPage: 100 + index,
  toPage: 100 + index,
  pages: 1,
  toObject() {
    return { index: this.index, status: this.status, pages: 1 };
  }
});

/** جدولٌ واحدٌ كما يرجع من `find().populate()` */
const progress = ({ items, days = [], group = 'g1', track = 'memorize' }) => ({
  _id: `p-${group}-${track}`,
  group,
  track,
  items,
  ...TERM,
  plan: { title: 'خطة', term: { days }, ...TERM },
  nextItem() {
    return this.items.find((i) => i.status === 'pending') || null;
  },
  pace() {
    return null;
  }
});

const serve = ({
  docs, today, schedule = ['tuesday', 'thursday'], tz = 'Asia/Riyadh'
}) => {
  zonedNow.mockReturnValue({ ymd: today });
  PlanProgress.find.mockReturnValue({ populate: () => Promise.resolve(docs) });
  Group.find.mockReturnValue({
    select: () => ({
      lean: () => Promise.resolve([
        { _id: 'g1', schedule: schedule.map((day) => ({ day, time: '18:00' })) },
        { _id: 'g2', schedule: [{ day: 'saturday', time: '09:00' }] }
      ])
    })
  });
  Institute.findById.mockReturnValue({
    select: () => ({ lean: () => Promise.resolve({ settings: { timezone: tz } }) })
  });
};

/** يُنادى المناولُ ويُرَدّ ما كُتب في الجواب */
const callNextItems = async () => {
  let body = null;
  const res = {
    status() { return this; },
    json(payload) { body = payload; return this; }
  };
  await getNextItems({
    params: { studentId: 's1' },
    user: { institute: 'i1', _id: 'u1', role: 'admin' }
  }, res);
  return body;
};

describe('مادّةُ اليوم في المناول', () => {
  beforeEach(() => jest.clearAllMocks());

  /**
   * **فالمنضمُّ في منتصف الفصل يُسمَّع في لقاء يومه لا في أوّل معلَّق.**
   *
   * ١٥/١٠ خامسُ لقاءٍ على ثلاثاءٍ وخميس. وكان يُكتَب تسميعُه في
   * اللقاء ١ — فتبقى خطّتُه متأخّرةً عنه أربعةَ لقاءاتٍ أبداً.
   */
  test('**فيُملى اللقاءُ الخامسُ لمن انضمّ في ١٥/١٠**', async () => {
    serve({
      today: '2026-10-15',
      docs: [progress({ items: [1, 2, 3, 4, 5, 6].map((i) => item(i)) })]
    });
    const body = await callNextItems();
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
    expect(body.data[0].item.index).toBe(5);
    // ومعه الذي يليه، يُملى على الطالب قبل أن ينصرف
    expect(body.data[0].next.index).toBe(6);
    // وتقويمُ الدار من إعداداتها لا من ساعة الخادم
    expect(zonedNow).toHaveBeenCalledWith(expect.any(Date), 'Asia/Riyadh');
  });

  /**
   * **وهذا هو الحارسُ على البابِ الثاني للدرج.**
   *
   * شيخٌ سجّل تسميعَ اليوم ثمّ عاد إلى الشاشة: فلقاءُ اليوم (٥) لم
   * يبقَ معلَّقاً، وقبلَه فجوةٌ لم تُستدرَك. فلو رُجع إلى أقدم معلَّق
   * لَوجد أمامه مادّةَ اللقاء الأوّل — **وقد سُجِّل يومُه في موضعه**.
   */
  test('**ومن سُجّل لقاءُ يومه فالذي يليه لا أقدمُ ما فاته**', async () => {
    serve({
      today: '2026-10-15',
      docs: [progress({
        items: [
          item(1), item(2), item(3), item(4),
          item(5, 'done'), item(6), item(7)
        ]
      })]
    });
    const body = await callNextItems();
    expect(body.data[0].item.index).toBe(6);
  });

  /**
   * **ويومٌ ليس من أيام الجدول يرجع إلى أقدم معلَّق** — وهو الصواب في
   * جلسة الاستدراك: من جمع لطالبه ما فاته في غير يومه فأوّلُ ما فاته
   * هو المقصود
   */
  test('ويومٌ ليس من أيام الجدول يرجع إلى أقدم معلَّق', async () => {
    serve({
      today: '2026-10-14', // أربعاء — وأيامُ الحلقة ثلاثاءُ وخميس
      docs: [progress({ items: [1, 2, 3, 4, 5].map((i) => item(i)) })]
    });
    const body = await callNextItems();
    expect(body.data[0].item.index).toBe(1);
  });

  /**
   * **وأيامُ الخطة أَولى من أيام حلقتها** — وهو أصلُ الباب: حلقةٌ
   * دوامُها السبت وطالبٌ له خطّةٌ فردية ثلاثاءَ وخميساً
   */
  test('**وأيامُ الخطة تغلب أيامَ حلقتها**', async () => {
    serve({
      today: '2026-10-15', // خميس
      docs: [progress({
        items: [1, 2, 3, 4, 5, 6].map((i) => item(i)),
        days: ['tuesday', 'thursday']
      })],
      schedule: ['saturday'] // ودوامُ حلقته السبت
    });
    const body = await callNextItems();
    // فلو قُرئت أيامُ الحلقة لَما كان ١٥/١٠ يومَ لقاءٍ فرجع إلى ١
    expect(body.data[0].item.index).toBe(5);
  });

  /**
   * **ولكلِّ جدولٍ حلقتُه**: جدولان لحلقتين، والثاني دوامُه السبت —
   * فلا يُحسَب لقاءُ يومه على تقويم الأولى
   */
  test('**ولا يُحسَب جدولُ الثانية على تقويم الأولى**', async () => {
    serve({
      today: '2026-10-15', // خميس: خامسُ لقاءٍ في الأولى، وليس من أيام الثانية
      docs: [
        progress({ items: [1, 2, 3, 4, 5, 6].map((i) => item(i)), group: 'g1' }),
        progress({
          items: [1, 2, 3].map((i) => item(i)), group: 'g2', track: 'review'
        })
      ]
    });
    const body = await callNextItems();
    expect(body.data).toHaveLength(2);
    expect(body.data[0].item.index).toBe(5);
    // والثانية ليس الخميسُ من أيامها — فأقدمُ معلَّق
    expect(body.data[1].item.index).toBe(1);
  });

  /**
   * **وجدولٌ بلا حلقةٍ لا أيامَ له، فيرجع إلى أقدم معلَّق.**
   *
   * وهذا المناولُ يقرأ لكلِّ جدولٍ حلقتَه، فلا استعارةَ فيه أصلاً —
   * **وحارسُ الاستعارة في `meetingsHandler.test.js`**، فهي كانت في
   * `getMeetings` وحدَها.
   */
  test('وجدولٌ بلا حلقةٍ يرجع إلى أقدم معلَّق', async () => {
    serve({
      today: '2026-10-15', // خميس — وهو خامسُ لقاءٍ في حلقة `g1`
      docs: [
        progress({
          items: [1, 2, 3, 4, 5, 6].map((i) => item(i)), group: null
        }),
        progress({
          items: [1, 2, 3, 4, 5, 6].map((i) => item(i)), group: 'g1',
          track: 'review'
        })
      ]
    });
    const body = await callNextItems();
    // فالأولى بلا حلقةٍ ولا أيام — أقدمُ معلَّق
    expect(body.data[0].item.index).toBe(1);
    // والثانية في حلقتها — خامسُ لقاءٍ
    expect(body.data[1].item.index).toBe(5);
  });

  /**
   * وجدولٌ بلا لقاءاتٍ لا يُرَدّ — وهو ما كان قبلُ وبعدُ.
   *
   * **وحارسُ ألّا يُحسَب له تقويمُ فصلٍ كاملٍ ليس ههنا**: ذلك احتياطٌ
   * في الأداء لا أثرَ له في الجواب (`workingItem` تردُّ فارغاً على
   * كلّ حال، فيُطرَح الصفُّ)، فلا يُكشَف بفحصٍ على الجواب. وأقولها
   * ولا أزعم له حارساً.
   */
  test('وجدولٌ بلا لقاءاتٍ لا يُرَدّ', async () => {
    serve({ today: '2026-10-15', docs: [progress({ items: [] })] });
    const body = await callNextItems();
    expect(body.data).toEqual([]);
  });

  test('وجدولٌ لا معلَّقَ فيه لا يُرَدّ', async () => {
    serve({
      today: '2026-10-15',
      docs: [progress({ items: [item(1, 'done'), item(2, 'absent')] })]
    });
    const body = await callNextItems();
    expect(body.data).toEqual([]);
  });
});

/**
 * **واختيارُ اللقاء مجرّداً** — فالمناولُ يُركّبه، وهذا يفحص قاعدتَه
 */
describe('اختيارُ اللقاء', () => {
  const items = [
    { index: 1, status: 'pending' },
    { index: 2, status: 'done' },
    { index: 3, status: 'pending' },
    { index: 4, status: 'pending' }
  ];

  test('فلقاءُ اليوم إن كان معلَّقاً', () => {
    expect(workingItem(items, 3).index).toBe(3);
  });

  test('**وإن سُجّل فالذي يليه**', () => {
    expect(workingItem(items, 2).index).toBe(3);
  });

  test('وبلا يومٍ فأقدمُ معلَّق', () => {
    expect(workingItem(items, null).index).toBe(1);
  });

  /**
   * ورقمٌ لا لقاءَ له — زائدٌ على ما سُجّل من الجدول — يرجع إلى أقدم
   * معلَّق، فلا يُرَدّ فارغاً وفي الجدول ما لم يُسمَّع
   */
  test('ورقمٌ لا لقاءَ له يرجع إلى أقدم معلَّق', () => {
    expect(workingItem(items, 99).index).toBe(1);
  });

  test('ولا بعدَ آخرِ معلَّقٍ شيء', () => {
    const done = [{ index: 1, status: 'done' }, { index: 2, status: 'done' }];
    expect(workingItem(done, 2)).toBeNull();
    expect(workingItem([], 1)).toBeNull();
  });

  /**
   * **وآخرُ الفصل: سُجّل لقاءُ اليوم ولا شيءَ بعده — فما فات.**
   *
   * وهو مقصودٌ لا سهو: لا لقاءَ بعد اليوم يُعمَل عليه، والجدولُ فيه
   * معلَّقٌ لم يُستدرَك. فالرجوعُ إليه هو الصواب — وليس درجاً، إذ لا
   * بديلَ أمامه. ولو رُدّ فارغاً لَاختفى الجدولُ من الشاشة وفيه ما لم
   * يُسمَّع.
   */
  test('**وآخرُ الفصل يرجع إلى ما فات ولا يُرَدّ فارغاً**', () => {
    const last = [
      { index: 1, status: 'pending' },
      { index: 2, status: 'absent' },
      { index: 3, status: 'done' } // لقاءُ اليوم، وهو آخرُها
    ];
    expect(workingItem(last, 3).index).toBe(1);
  });
});
