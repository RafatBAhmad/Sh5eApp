jest.mock('../src/models/Group', () => ({ find: jest.fn() }));

const Group = require('../src/models/Group');
const {
  __groupsOf: groupsOf,
  __meetingDaysOf: meetingDaysOf,
  __todayMeetingIndex: todayMeetingIndex
} = require('../src/controllers/planProgressController');

/**
 * **ولكلِّ جدولٍ حلقتُه، لا حلقةُ أوّلِه.**
 *
 * فالطالبُ يكون في حلقتين، ولكلِّ حلقةٍ أيامُ دوامها. وكانت أيامُ
 * **أوّلِ** حلقةٍ تُقرأ لجداوله كلِّها، فيُحسَب لقاءُ اليوم في الثانية
 * على تقويم الأولى.
 *
 * **ولا يُسقط ذلك شيئاً يُرى**: رقمُ لقاءٍ صحيحُ الصورة في غير موضعه —
 * وهو درجُ الخطة بعينه، الذي من أجله كُتب هذا كلُّه، عائداً من باب آخر.
 */
const schedule = (days) => days.map((day) => ({ day, time: '18:00' }));

/**
 * **ويُحاكى الطلبُ لا الجواب**: لو ردّ المحاكي الحلقتين أيّاً كان
 * `$in` لَما كشف من قرأ حلقةً واحدةً للجميع — فالمحاكي يُرشِّح بما
 * طُلب كما تُرشِّح قاعدةُ البيانات.
 */
const having = (...groups) => {
  Group.find.mockImplementation((q) => {
    const want = (q && q._id && q._id.$in) || [];
    const out = groups.filter((g) => want.includes(g._id));
    return { select: () => ({ lean: () => Promise.resolve(out) }) };
  });
};

const saturdayGroup = { _id: 'a', schedule: schedule(['saturday']) };
const twiceGroup = { _id: 'b', schedule: schedule(['tuesday', 'thursday']) };

describe('حلقةُ كلِّ جدول', () => {
  beforeEach(() => Group.find.mockReset());

  test('**فتُقرأ حلقاتُ الجداول كلُّها في طلبٍ واحد**', async () => {
    having(saturdayGroup, twiceGroup);

    const got = await groupsOf([
      { group: 'a' }, { group: 'b' }, { group: 'a' }, { group: null }
    ]);

    // طلبٌ واحدٌ لا طلبٌ لكلّ جدول، والمكرَّرُ مُوحَّد
    expect(Group.find).toHaveBeenCalledTimes(1);
    expect(Group.find.mock.calls[0][0]).toEqual({ _id: { $in: ['a', 'b'] } });
    expect(got.get('a').schedule).toHaveLength(1);
    expect(got.get('b').schedule).toHaveLength(2);
  });

  test('وبلا حلقاتٍ لا يُسأل أحد', async () => {
    const got = await groupsOf([{ group: null }, {}]);
    expect(Group.find).not.toHaveBeenCalled();
    expect(got.size).toBe(0);
  });

  /**
   * **وهذا هو الحارسُ على العطب**: جدولان لحلقتين، والثاني بلا أيامٍ
   * خاصّةٍ فيورِّث أيامَ حلقته. فإن قُرئت له حلقةُ الأوّل حُسب لقاءُ
   * يومه على السبوت وهو ثلاثاءُ وخميس.
   */
  test('**فلا يُحسَب لقاءُ الثانية على تقويم الأولى**', async () => {
    having(saturdayGroup, twiceGroup);
    const groups = await groupsOf([{ group: 'a' }, { group: 'b' }]);

    // خطّتان بلا أيامٍ خاصّة — فأيامُهما أيامُ حلقتيهما
    const plan = { term: { days: [] } };
    const term = {
      startDate: new Date('2026-10-01'),
      endDate: new Date('2026-11-01'),
      count: 0,
      today: '2026-10-08' // خميس
    };

    const atB = todayMeetingIndex({
      ...term,
      days: meetingDaysOf(plan, groups.get('b'))
    });
    const atA = todayMeetingIndex({
      ...term,
      days: meetingDaysOf(plan, groups.get('a'))
    });

    // ٨/١٠ خميسٌ: ثالثُ لقاءٍ على ثلاثاءٍ وخميس (١ و٦ و٨)
    expect(atB).toBe(3);
    // وليس من أيام حلقة السبت أصلاً — فلو قُرئت لها لرجع إلى أوّل معلَّق
    expect(atA).toBeNull();
    expect(atA).not.toBe(atB);
  });

  /**
   * **وأيامُ الخطة أَولى من أيام حلقتها** — وهو أصلُ الباب: حلقةٌ
   * دوامُها السبت وطالبٌ له خطّةٌ فردية ثلاثاءَ وخميساً
   */
  test('وأيامُ الخطة تغلب أيامَ حلقتها', () => {
    const group = { schedule: schedule(['saturday']) };
    expect(meetingDaysOf({ term: { days: ['tuesday'] } }, group))
      .toEqual(['tuesday']);
    expect(meetingDaysOf({ term: { days: [] } }, group))
      .toEqual(group.schedule);
    // وبلا حلقةٍ ولا أيامٍ لا تُخترَع أيام
    expect(meetingDaysOf({ term: { days: [] } }, undefined)).toEqual([]);
  });
});
