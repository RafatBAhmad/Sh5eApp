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

const progress = ({
  items, days = [], group = 'g1', track = 'memorize', plan = 'plan-1'
}) => ({
  _id: `p-${group}-${track}`,
  group,
  track,
  items,
  config: {},
  ...TERM,
  // **ولخطّةِ الجدول معرّفٌ**: به يُعرَف جدولُ أيِّ خطةٍ هو، وعليه
  // يقوم قصرُ الدمج على خطّةٍ واحدة. ولولاه لَاستوت الخططُ في الفحص
  // فمرّ القصرُ ولم يُفحَص
  plan: {
    _id: plan, title: 'خطة', period: 'term', scope: 'student',
    term: { days }, ...TERM
  },
  pace() {
    return null;
  }
});

let sortedBy = null;

const serve = ({ docs, today = '2026-10-08', schedule = ['saturday'] }) => {
  zonedNow.mockReturnValue({ ymd: today });
  PlanProgress.find.mockReturnValue({
    // والسلسلةُ كما في المناول: `sort` ثمّ `populate`. ويُحفَظ ما
    // طُلب به الترتيبُ ليُفحَص — فأوّلُ الجداول هو المعتَبَر
    sort: (by) => {
      sortedBy = by;
      return { populate: () => Promise.resolve(docs) };
    }
  });
  Group.find.mockReturnValue({
    select: () => ({
      lean: () => Promise.resolve([
        { _id: 'g1', schedule: schedule.map((day) => ({ day, time: '18:00' })) },
        // حلقةٌ ثانيةٌ دوامُها ثلاثاءُ وخميس
        {
          _id: 'g2',
          schedule: [{ day: 'tuesday' }, { day: 'thursday' }].map(
            (d) => ({ ...d, time: '09:00' })
          )
        }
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

// ويُقبل التاريخُ نصّاً كما يُقبل كائناً: `plannedDate` تُرسَل نصّاً
// و`term.startDate` كائنَ تاريخ، فلا يُقرأ أحدُهما بقارئ الآخر
const ymd = (v) => {
  if (!v) return null;
  return v instanceof Date
    ? v.toISOString().slice(0, 10)
    : String(v).slice(0, 10);
};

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
  /**
   * **وطالبٌ في حلقتين: تُقرأ حلقةُ خطّتِه المعروضة لا حلقةُ غيرها.**
   *
   * وهذا هو الانحدارُ الذي شُكي منه: جدولان لحلقتين، دوامُ الأولى
   * السبتُ ودوامُ الثانية ثلاثاءُ وخميس. والخطةُ وحدودُها تُقرأ من
   * أوّل الجداول — فتُؤرَّخ لقاءاتُها بالسبوت. فلو قُرئت حلقةُ الثاني
   * لَأُرِّخت بالثلاثاءات والخمائس، وهي أيامُ حلقةٍ أخرى.
   */
  test('**وطالبٌ في حلقتين يُؤرَّخ على حلقة خطّته**', async () => {
    serve({
      docs: [
        progress({ items: [1, 2].map((i) => item(i)), group: 'g1' }),
        progress({
          items: [1, 2].map((i) => item(i)), group: 'g2', track: 'review'
        })
      ],
      schedule: ['saturday']
    });
    const body = await callGetMeetings();
    // سبوتٌ لا ثلاثاءاتٍ ولا خمائس
    expect(body.data.meetings.map((m) => ymd(m.plannedDate)))
      .toEqual(['2026-10-03', '2026-10-10']);
    // والمساران جميعاً في الجواب، مرتَّبين كما وردا
    expect(body.data.tracks.map((t) => t.track))
      .toEqual(['memorize', 'review']);
  });

  /**
   * **ولا تُدمَج خطّتان في بطاقةٍ واحدة.**
   *
   * فكان الدمجُ يعمّ جداولَ الطالب كلَّها، وقد تكون من خطّتين: خطةُ
   * حلقته وخطّةٌ فردية له. فيجتمع مسارانِ متشابهان في بطاقةٍ واحدة
   * **فيكتب ثانيهما فوق أوّلهما**، وتُؤرَّخ لقاءاتُ الثانية بتقويم
   * الأولى.
   *
   * فصار الدمجُ مقصوراً على خطّةٍ واحدة — **وهي آخرُ ما أُسند.**
   * فالكاتبُ فوق غيره كان هو الأخيرَ، فهو الذي كان يُرى فعلاً؛ وقصرُه
   * على الأوّل **قلبُ ما يعرفه صاحبُ الدار لا إصلاحٌ له** — وقد كتبتُه
   * على الأوّل فأسقط فحصاً قائماً في `termPlan` يُسند خطّةً ثانيةً
   * ويتوقّع أن يراها.
   */
  test('**فمقرَّرُ خطّةٍ لا يُمحى بمقرَّرِ أخرى**', async () => {
    const OLDER = {
      startDate: new Date('2026-11-01'),
      endDate: new Date('2026-12-01')
    };
    // الأقدمُ إسناداً، ومقرَّرُه ٥٠٠ — ولا يبلغ العرضَ
    const older = {
      ...progress({ items: [item(1), item(3)], plan: 'plan-1', group: 'g2' }),
      ...OLDER,
      plan: { _id: 'plan-1', title: 'أقدم', term: { days: ['tuesday'] }, ...OLDER }
    };
    older.items[0].fromPage = 500;
    older.items[0].toPage = 500;
    // والأحدثُ إسناداً، وهو المعروض، ومقرَّرُه ١٠٠
    const shown = progress({ items: [item(1), item(2)], plan: 'plan-2' });
    shown.items[0].fromPage = 100;
    shown.items[0].toPage = 100;

    // ومرتَّبةٌ بالإنشاء، فآخرُها أحدثُها
    serve({ docs: [older, shown], schedule: ['saturday'] });
    const body = await callGetMeetings();

    // بطاقتان لا ثلاث: لقاءُ الخطة الأقدم (٣) لا يُعرَض ههنا
    expect(body.data.meetings.map((m) => m.index)).toEqual([1, 2]);
    // **والصفحةُ صفحةُ الخطة المعروضة لا صفحةُ الأقدم**
    expect(body.data.meetings[0].memorize.fromPage).toBe(100);
    // والتواريخُ على سبوت فصلها هي — لا على ثلاثاءات الأقدم
    expect(body.data.meetings.map((m) => ymd(m.plannedDate)))
      .toEqual(['2026-10-03', '2026-10-10']);
    // والعنوانُ والمساراتُ لها وحدَها
    expect(body.data.term.title).toBe('خطة');
    expect(body.data.tracks).toHaveLength(1);
    // **وحدودُ الفصل حدودُها**: من المصدر الذي حُسبت به التواريخُ،
    // لا من قراءةٍ ثانيةٍ تفترق — فنهايةُ الأقدم ١/١٢ لا ١/١١
    expect(ymd(body.data.term.startDate)).toBe('2026-10-01');
    expect(ymd(body.data.term.endDate)).toBe('2026-11-01');
  });

  /**
   * **وأوّلُ الجداول لا يُترَك للمصادفة.**
   *
   * فالخطةُ وحدودُها وحلقتُها تُقرأ من `docs[0]`، و`find` بلا ترتيبٍ
   * لا تعِد بترتيب. فلو كان للطالب خطّتان لَتبدّلت المعروضةُ بين طلبٍ
   * وطلبٍ — يقرأ الطالبُ فصلاً ثمّ يُحدِّث الشاشةَ فيقرأ غيرَه، ولا
   * يُدرى أيُّهما الصواب.
   */
  test('**ويُطلَب ترتيبٌ ثابتٌ فلا يتبدّل أوّلُها**', async () => {
    serve({ docs: [progress({ items: [item(1)] })] });
    await callGetMeetings();
    expect(sortedBy).toEqual({ createdAt: 1, _id: 1 });
  });

  /**
   * **وبدءٌ محفوظٌ بساعةٍ تُخرجه من يومه يُزيح اللقاءَ الأوّل** — وهو
   * موثَّقٌ لا مُصلَح.
   *
   * فـ`utcDay` تُسوّي البدءَ إلى منتصف ليل UTC. فبدءٌ محفوظٌ
   * `٢٠٢٦-١٠-٠١T٢١:٠٠Z` مقصودُه الثاني من تشرين في دارٍ على UTC+3،
   * وتقرؤه الأوّلَ. **وذلك شأنُ ما يَكتب التاريخَ لا شأنُ الحساب** —
   * ومنتقي التاريخ في التطبيق يُرسل منتصفَ الليل.
   *
   * **ولا تُسوَّى عند الكتابة**: تبديلُ ما يُكتَب يُزيح تواريخَ خططٍ
   * محفوظةٍ قائمة، وذلك أخطرُ من الاحتياط الذي يُطلَب له — في بابٍ
   * غايتُه ألّا تُزاح التواريخ. فيُوثَّق ههنا ليُعلَم، ولا يُفاجأ به
   * من بدّله يوماً.
   */
  test('**وبدءٌ بساعةٍ غيرِ منتصف الليل يُقرأ بيوم UTC**', async () => {
    const TWENTY_ONE = {
      startDate: new Date('2026-10-01T21:00:00Z'),
      endDate: new Date('2026-11-01')
    };
    serve({
      docs: [{
        ...progress({ items: [item(1)], days: ['thursday'] }),
        ...TWENTY_ONE,
        plan: { title: 'خ', term: { days: ['thursday'] }, ...TWENTY_ONE }
      }],
      schedule: ['saturday']
    });
    const body = await callGetMeetings();
    // ١/١٠ خميسٌ بتوقيت UTC — فهو اللقاءُ الأوّل ولو كان المقصودُ الثاني
    expect(ymd(body.data.meetings[0].plannedDate)).toBe('2026-10-01');
  });

  /**
   * **وصيغةُ ما يُرسله التطبيقُ تقع على منتصف ليل UTC** — ما دام
   * الخادمُ عليه.
   *
   * فـ`DateTime.toIso8601String()` على وقتٍ محليٍّ تُخرج نصّاً **بلا
   * لاحقةِ منطقة** (`2026-10-01T00:00:00.000`)، فتقرؤه `new Date`
   * بمنطقة الخادم — وهو UTC — فيقع منتصفَ الليل.
   *
   * **وعميلٌ يُرسل اللاحقةَ يُزيح اليومَ**: `…T00:00:00+03:00` يُحفَظ
   * `2026-09-30T21:00Z` فتقرؤه `utcDay` الثلاثين من أيلول. وهو يقع
   * ولا يُرى: فصلٌ يبدأ قبل يومه بيوم.
   *
   * **ولا يُسوَّى ههنا**: التسويةُ الصحيحةُ تحتاج منطقةَ الدار
   * (`zonedDayStart`)، وبَترُ الوقت وحدَه يُزيح خطةً حُفظت على وجهها.
   * فيُثبَّت الوجهان ليُعلَم أيُّهما يقع.
   */
  test('**وصيغتان للبدء: بلا لاحقةٍ تقع في يومها، وباللاحقة تُزاح**', async () => {
    // وأيامُ الحلقة الأربعاءُ: فـ٣٠/٩ أربعاءٌ و١/١٠ خميس — وبها
    // يُرى الفرقُ. ولو كانت سبتاً لَاستوى الوجهان على ٣/١٠ فلم
    // يُكشف شيء
    const forms = [
      // ما يُرسله التطبيقُ فعلاً: بلا لاحقةٍ، فيقع على ١/١٠ (خميس)
      // فأوّلُ أربعاءٍ بعده ٧/١٠
      ['2026-10-01T00:00:00.000', '2026-10-07'],
      // وباللاحقة يُحفَظ ٣٠/٩ — وهو أربعاءٌ، فيقع اللقاءُ الأوّلُ فيه
      ['2026-10-01T00:00:00.000+03:00', '2026-09-30']
    ];
    for (const [sent, first] of forms) {
      const span = { startDate: new Date(sent), endDate: new Date('2026-11-01') };
      serve({
        docs: [{
          ...progress({ items: [item(1)] }),
          ...span,
          plan: { title: 'خ', term: { days: [] }, ...span }
        }],
        schedule: ['wednesday']
      });
      const body = await callGetMeetings();
      expect(ymd(body.data.meetings[0].plannedDate)).toBe(first);
    }
  });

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
