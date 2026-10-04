jest.mock('../src/models/Group', () => ({ find: jest.fn() }));
jest.mock('../src/models/Institute', () => ({ findById: jest.fn() }));
jest.mock('../src/models/PlanProgress', () => ({ find: jest.fn() }));
jest.mock('../src/utils/studentScope', () => ({
  canViewStudent: jest.fn(() => Promise.resolve(true))
}));
jest.mock('../src/utils/zonedTime', () => ({ zonedNow: jest.fn() }));

const Group = require('../src/models/Group');
const Institute = require('../src/models/Institute');
const PlanProgress = require('../src/models/PlanProgress');
const { zonedNow } = require('../src/utils/zonedTime');
const { getMeetings } = require('../src/controllers/planProgressController');

/**
 * **بطاقاتُ اللقاءات كما تُرَدّ على الشاشة.**
 *
 * وموضعُ العطب ههنا أنّ هذا المناولَ يقرأ الخطةَ وحدودَها من أوّل
 * جدولٍ (`docs[0]`) ويقرأ أيامَ الحلقة من موضعٍ آخر — فإن افترقا
 * **أُرِّخت لقاءاتُ خطّةٍ بأيام حلقةِ غيرها**، ولا يُرى ذلك خطأً:
 * تواريخُ تامّةُ الصورة في غير مواضعها، فيحضر الطالبُ في غير يومه.
 *
 * والفصلُ ههنا: من ١/١٠ إلى ١/١١ ٢٠٢٦. فعلى ثلاثاءٍ وخميس تسعةُ
 * لقاءاتٍ أوّلها ١/١٠، وعلى السبت أربعةٌ أوّلها ٣/١٠.
 */
const TERM = {
  startDate: new Date('2026-10-01'),
  endDate: new Date('2026-11-01')
};

const item = (index, status = 'pending') => ({
  index, status, type: 'memorize', fromPage: 100 + index, toPage: 100 + index,
  pages: 1, heldAt: null, score: null, note: ''
});

const progress = ({ items, days = [], group = 'g1', track = 'memorize' }) => ({
  _id: `p-${group}-${track}`,
  group,
  track,
  items,
  config: {},
  ...TERM,
  plan: {
    title: 'خطة', period: 'term', scope: 'student', term: { days }, ...TERM
  },
  pace() {
    return null;
  }
});

const serve = ({ docs, today = '2026-10-08', schedule = ['saturday'] }) => {
  zonedNow.mockReturnValue({ ymd: today });
  PlanProgress.find.mockReturnValue({ populate: () => Promise.resolve(docs) });
  Group.find.mockReturnValue({
    select: () => ({
      lean: () => Promise.resolve([
        { _id: 'g1', schedule: schedule.map((day) => ({ day, time: '18:00' })) }
      ])
    })
  });
  Institute.findById.mockReturnValue({
    select: () => ({ lean: () => Promise.resolve({ settings: {} }) })
  });
};

const callGetMeetings = async () => {
  let body = null;
  const res = {
    status() { return this; },
    json(payload) { body = payload; return this; }
  };
  await getMeetings({
    params: { studentId: 's1' },
    user: { institute: 'i1', _id: 'u1', role: 'admin' }
  }, res);
  return body;
};

const ymd = (iso) => (iso ? String(iso).slice(0, 10) : null);

describe('بطاقاتُ اللقاءات', () => {
  beforeEach(() => jest.clearAllMocks());

  test('**فتُؤرَّخ على أيام حلقتها**', async () => {
    serve({
      docs: [progress({ items: [1, 2, 3, 4].map((i) => item(i)) })],
      schedule: ['saturday']
    });
    const body = await callGetMeetings();
    const dates = body.data.meetings.map((m) => ymd(m.plannedDate));
    // سبوتُ تشرينَ الأوّل: ٣ و١٠ و١٧ و٢٤
    expect(dates).toEqual(['2026-10-03', '2026-10-10', '2026-10-17', '2026-10-24']);
  });

  /**
   * **وهذا هو الحارسُ على استعارة حلقةِ غيرها.**
   *
   * فأوّلُ جدولٍ لخطّةٍ بلا حلقة (خطةُ الدار)، ومعه جدولٌ آخرُ في
   * حلقةٍ دوامُها السبت. والخطةُ والحدودُ تُقرأ من الأوّل — فلو
   * استُعيرت له حلقةُ الثاني لَأُرِّخت لقاءاتُه بالسبوت وهي ليست
   * أيامَه، ولا أيامَ له أصلاً.
   */
  test('**ولا تُستعار لخطّةٍ بلا حلقةٍ أيامُ حلقةِ غيرها**', async () => {
    serve({
      docs: [
        progress({ items: [1, 2].map((i) => item(i)), group: null }),
        progress({
          items: [1, 2].map((i) => item(i)), group: 'g1', track: 'review'
        })
      ],
      schedule: ['saturday']
    });
    const body = await callGetMeetings();
    // بلا حلقةٍ ولا أيامٍ خاصّة: لا تواريخَ تُخترَع
    expect(body.data.meetings.map((m) => m.plannedDate)).toEqual([null, null]);
  });

  /**
   * **وأيامُ الخطة أَولى من أيام حلقتها** — حلقةٌ دوامُها السبت
   * وطالبٌ له خطّةٌ فردية ثلاثاءَ وخميساً
   */
  test('**وأيامُ الخطة تغلب أيامَ حلقتها**', async () => {
    serve({
      docs: [progress({
        items: [1, 2, 3].map((i) => item(i)), days: ['tuesday', 'thursday']
      })],
      schedule: ['saturday']
    });
    const body = await callGetMeetings();
    expect(body.data.meetings.map((m) => ymd(m.plannedDate)))
      .toEqual(['2026-10-01', '2026-10-06', '2026-10-08']);
  });

  /**
   * **والإشارةُ على لقاء اليوم** — ٨/١٠ خميسٌ، وهو ثالثُ لقاءٍ على
   * ثلاثاءٍ وخميس. وكانت الإشارةُ على أقدم معلَّقٍ أبداً، فيقرأ الشيخُ
   * «اللقاء ١» وهو يُسجّل الثالث
   */
  test('**والإشارةُ على لقاء اليوم لا على أقدم معلَّق**', async () => {
    serve({
      today: '2026-10-08',
      docs: [progress({
        items: [item(1), item(2), item(3), item(4)],
        days: ['tuesday', 'thursday']
      })],
      schedule: ['saturday']
    });
    const body = await callGetMeetings();
    const marked = body.data.meetings.filter((m) => m.isNext);
    expect(marked).toHaveLength(1);
    expect(marked[0].index).toBe(3);
  });

  /**
   * **ولقاءٌ زائدٌ على ما يسعه الفصلُ يُوسَم** — فخلوُّ التاريخ وجهان،
   * ولولا الوسمُ لَاستوى البابان في العرض
   */
  test('**وما زاد على ما يسعه الفصلُ يُوسَم**', async () => {
    serve({
      docs: [progress({
        // والفصلُ يسع خمسةَ سبوتٍ (٣ و١٠ و١٧ و٢٤ و٣١)، فالسادسُ
        // والسابعُ لا موضعَ لهما — وذلك عددٌ وُرِث من خطة الحلقة
        items: [1, 2, 3, 4, 5, 6, 7].map((i) => item(i))
      })],
      schedule: ['saturday']
    });
    const body = await callGetMeetings();
    const at = (i) => body.data.meetings.find((m) => m.index === i);
    expect(ymd(at(5).plannedDate)).toBe('2026-10-31');
    expect(at(5).beyondTerm).toBe(false);
    for (const i of [6, 7]) {
      expect(at(i).plannedDate).toBeNull();
      expect(at(i).beyondTerm).toBe(true);
    }
  });
});
