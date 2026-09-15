/**
 * **«يبدأ من موضعه» حين لا يُعرَف له موضع.**
 *
 * الموضعُ يُعرَف من محفوظٍ مسجَّل: ما تُسجّله الإدارةُ عند الضمّ، أو ما
 * أُتمّ في التطبيق. فإن خلا الاثنان فلا موضع — **ولا حقلَ بدايةٍ
 * يُرجَع إليه**، لأنّ النموذج يُخفيه حين تُختار البدايةُ من الموضع.
 * فيبدأ من الصفحة الأولى.
 *
 * وهو صوابٌ لمبتدئٍ حقّاً، وخطأٌ صامتٌ لمن حفظ ولم يُسجَّل حفظُه —
 * والنظام لا يفرّق بينهما. فيُسنَد ويُخبَر صاحبُ الخطة.
 *
 * **والقصدُ يُحفَظ في النمطين جميعاً.** وكان يسقط من النمط المدَويّ
 * وحده، فلا يُعرَف بعد الإسناد أنّ الخطة أرادت البدءَ من الموضع —
 * فيسكت التنبيهُ في نصف الحالات، وهو الذي قام العملُ لأجله.
 */

jest.mock('../src/models/Recitation', () => ({ find: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const Recitation = require('../src/models/Recitation');
const User = require('../src/models/User');
const {
  __configFor: configFor,
  __startedBlind: startedBlind
} = require('../src/controllers/planProgressController');

const INSTITUTE = 'inst-1';
const STUDENT = 'stu-1';

/** طالبٌ بمحفوظٍ مسجَّلٍ بالأجزاء — أو بلا محفوظ */
const memorized = (parts) => {
  Recitation.find.mockReturnValue({ select: () => ({ lean: async () => [] }) });
  User.findById.mockReturnValue({
    select: async () => ({
      membershipFor: () => ({ priorMemorization: { parts } })
    })
  });
};

/** خطةٌ مدَويّة: مدىً وكميةٌ في اللقاء */
const rangePlan = (track = {}) => ({
  institute: INSTITUTE,
  tracks: {
    memorize: {
      enabled: true,
      unit: 'page',
      from: 1,
      to: 20,
      pagesPerMeeting: 1,
      ...track
    }
  }
});

/** وخطةٌ كمّية: كميةٌ تُقسَم على لقاءات الفصل */
const quantityPlan = (track = {}) => ({
  institute: INSTITUTE,
  term: { totalMeetings: 10 },
  tracks: {
    memorize: {
      enabled: true,
      mode: 'quantity',
      amount: 1,
      amountUnit: 'part',
      ...track
    }
  }
});

beforeEach(() => jest.clearAllMocks());

describe('القصدُ يُحفَظ في النمطين', () => {
  it('**والنمطُ المدَويّ كان يُسقطه — فيسكت التنبيه**', async () => {
    memorized([]);
    const cfg = await configFor(
      rangePlan({ startFrom: 'student' }), 'memorize', STUDENT, new Map()
    );
    expect(cfg.startFrom).toBe('student');
  });

  it('والنمطُ الكمّيّ يحفظه كما كان', async () => {
    memorized([]);
    const cfg = await configFor(
      quantityPlan({ startFrom: 'student' }), 'memorize', STUDENT, new Map()
    );
    expect(cfg.startFrom).toBe('student');
  });

  it('ومن بدأ من نقطة الخطة يُكتب له ذلك لا الفراغ', async () => {
    memorized([]);
    const range = await configFor(
      rangePlan({ startFrom: 'plan' }), 'memorize', STUDENT, new Map()
    );
    const quantity = await configFor(
      quantityPlan({ startFrom: 'plan' }), 'memorize', STUDENT, new Map()
    );
    expect(range.startFrom).toBe('plan');
    expect(quantity.startFrom).toBe('plan');
  });
});

describe('حكمُ «لا موضعَ له»', () => {
  const plan = { institute: INSTITUTE };

  it('**لا محفوظَ مسجَّلاً ← يُنبَّه**', async () => {
    memorized([]);
    expect(await startedBlind(plan, {}, STUDENT, new Map(), 'student'))
      .toBe(true);
  });

  it('وله محفوظٌ ← لا تنبيه، فقد بدأ من موضعه حقّاً', async () => {
    memorized([28, 29, 30]);
    expect(await startedBlind(plan, {}, STUDENT, new Map(), 'student'))
      .toBe(false);
  });

  /**
   * ومن بدأ من نقطة الخطة فالصفحةُ الأولى اختيارٌ لا سهو — فلا يُنبَّه
   * عمّا أراد.
   */
  it('ومن بدأ من نقطة الخطة لا يُنبَّه ولو لم يكن له محفوظ', async () => {
    memorized([]);
    expect(await startedBlind(plan, {}, STUDENT, new Map(), 'plan'))
      .toBe(false);
  });

  it('والمحفوظُ يُقرأ مرّةً واحدةً لكلّ طالبٍ في الإسناد', async () => {
    memorized([]);
    const cache = new Map();
    await startedBlind(plan, {}, STUDENT, cache, 'student');
    await startedBlind(plan, {}, STUDENT, cache, 'student');
    expect(User.findById).toHaveBeenCalledTimes(1);
  });
});
