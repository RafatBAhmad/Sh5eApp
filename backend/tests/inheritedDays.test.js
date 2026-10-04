jest.mock('../src/models/Group', () => ({ findById: jest.fn() }));

const Group = require('../src/models/Group');
const {
  __inheritedDays: inheritedDays
} = require('../src/controllers/studyPlanController');

/**
 * **أيامُ حلقةِ الخطة، تُقرأ لتُشتقّ عليها لقاءاتُها.**
 *
 * فخلوُّ `term.days` يعني «أيامَ حلقتي»، فلا بدّ أن يعرفها الاشتقاقُ
 * كما يعرفها عرضُ البطاقات. ومن محا أيامَه الخاصّةَ بقي عددُه مشتقّاً
 * من أيامٍ لم تبقَ: **فلا هو أيامُ خطّته ولا أيامُ حلقتها**.
 *
 * وفحوصُ `planDays` تفحص الاشتقاقَ على أيامٍ مُعطاة، وهذا يفحص **من
 * أين تُؤخَذ**.
 */
const having = (schedule) => {
  Group.findById.mockReturnValue({
    select: () => ({ lean: () => Promise.resolve({ _id: 'g1', schedule }) })
  });
};

describe('أيامُ حلقةِ الخطة', () => {
  beforeEach(() => Group.findById.mockReset());

  test('**فتُقرأ من جدول حلقتها مجرّدةً من الساعات**', async () => {
    having([
      { day: 'tuesday', time: '18:00' },
      { day: 'thursday', time: '18:00' }
    ]);
    await expect(inheritedDays({ group: 'g1', term: { days: [] } }))
      .resolves.toEqual(['tuesday', 'thursday']);
  });

  /**
   * **ولا تُستدعى الحلقةُ لخطّةٍ لها أيامُها** — فلا يُزاد على كلّ
   * حفظٍ طلبٌ لا يُقرأ جوابُه
   */
  test('**ولخطّةٍ لها أيامُها لا تُستدعى الحلقةُ أصلاً**', async () => {
    having([{ day: 'saturday', time: '09:00' }]);
    await expect(
      inheritedDays({ group: 'g1', term: { days: ['tuesday'] } })
    ).resolves.toEqual([]);
    expect(Group.findById).not.toHaveBeenCalled();
  });

  test('وبلا حلقةٍ لا يُسأل أحد', async () => {
    await expect(inheritedDays({ group: null, term: { days: [] } }))
      .resolves.toEqual([]);
    await expect(inheritedDays({})).resolves.toEqual([]);
    await expect(inheritedDays(undefined)).resolves.toEqual([]);
    expect(Group.findById).not.toHaveBeenCalled();
  });

  test('وجدولٌ معطوبٌ يُنقّى ولا يُسقط الحساب', async () => {
    having([{ time: '18:00' }, { day: 7 }, null, { day: 'friday' }]);
    await expect(inheritedDays({ group: 'g1', term: { days: [] } }))
      .resolves.toEqual(['friday']);
  });

  test('وحلقةٌ لا جدولَ لها، أو لا وجودَ لها', async () => {
    having(undefined);
    await expect(inheritedDays({ group: 'g1', term: { days: [] } }))
      .resolves.toEqual([]);
    Group.findById.mockReturnValue({
      select: () => ({ lean: () => Promise.resolve(null) })
    });
    await expect(inheritedDays({ group: 'g1', term: { days: [] } }))
      .resolves.toEqual([]);
  });

  /**
   * **وتعذُّرُ قراءتها يُبقي العددَ على ما كان، ولا يُسقط الحفظ.**
   *
   * فلو رُمي الخطأُ لَتعذّر حفظُ الخطة كلِّها لأنّ قراءةَ أيامٍ
   * احتياطيةٍ تعذّرت. ولو رُدّ صفرٌ لَذهب عددُ اللقاءات تحت صاحبه.
   * فتُرَدّ فارغةً: لا أيامَ تُشتَقّ عليها، فيبقى العددُ المحفوظ —
   * و`applyDerivedMeetings` لا تكتب إلّا إن وسع الفصلُ شيئاً.
   */
  test('**وتعذُّرُ قراءتها لا يُسقط الحفظَ ولا يمحو العدد**', async () => {
    Group.findById.mockImplementation(() => {
      throw new Error('قاعدةُ البيانات لا تُجيب');
    });
    await expect(inheritedDays({ group: 'g1', term: { days: [] } }))
      .resolves.toEqual([]);
  });

  test('وتعذُّرٌ بعد الطلب كذلك', async () => {
    Group.findById.mockReturnValue({
      select: () => ({ lean: () => Promise.reject(new Error('انقطع')) })
    });
    await expect(inheritedDays({ group: 'g1', term: { days: [] } }))
      .resolves.toEqual([]);
  });
});
