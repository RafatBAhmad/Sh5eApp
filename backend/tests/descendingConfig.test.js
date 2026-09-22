/**
 * **موضعُ الطالب في النازل: سقفُ المدى لا قاعُه — ولا يتجاوز الخطة.**
 *
 * `descendingRange.test.js` يفحص المولِّدَ وحدَه، وهذا يفحص ما يُغذّيه:
 * `configFor` حين يجتمع فيها **النازلُ والبدءُ من موضع الطالب** — وهو
 * الموضعُ الذي يقع فيه الحسابُ حقّاً.
 *
 * وموضعُ الطالب يُقاس من محفوظه المسجَّل **في الدار كلِّها**، لا من هذه
 * الخطة. فقد يقع خارجَ ما وضعته — والصاعدُ يَقيه ذلك بأنّ `from > to`
 * فيُردّ `null` ولا يُولَّد جدول، وكان النازلُ **يَتّسع بلا حارس**
 * فيُسمِّع الطالبَ جزءاً لم تطلبه الخطةُ قطّ، صامتاً.
 */

jest.mock('../src/models/Recitation', () => ({ find: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const Recitation = require('../src/models/Recitation');
const User = require('../src/models/User');
const { __configFor: configFor } = require('../src/controllers/planProgressController');
const { partFirstPage, partLastPage } = require('../src/utils/planSchedule');

const INSTITUTE = 'inst-1';
const STUDENT = 'stu-1';

/** طالبٌ بمحفوظٍ مسجَّلٍ بالأجزاء */
const memorized = (parts) => {
  Recitation.find.mockReturnValue({ select: () => ({ lean: async () => [] }) });
  User.findById.mockReturnValue({
    select: async () => ({
      membershipFor: () => ({ priorMemorization: { parts } })
    })
  });
};

/** خطةٌ مدَويّةٌ تبدأ من موضع كلِّ طالب — في أيِّ المسارين */
const plan = (track, name) => ({
  institute: INSTITUTE,
  tracks: {
    [name]: {
      enabled: true,
      unit: 'page',
      pagesPerMeeting: 1,
      startFrom: 'student',
      ...track
    }
  }
});

/**
 * **والنزولُ يُطلَب صريحاً — لا يُستنبَط من محفوظ.**
 *
 * فمن أراد جدولاً نازلاً علَّم الخانةَ في الاستمارة. ولذلك تمرّ هذه
 * الفحوصُ `direction: 'desc'` كما تمرّره الشاشة.
 */
const cfgFor = (track, name = 'memorize') =>
  configFor(plan({ direction: 'desc', ...track }, name), name, STUDENT, new Map());

/** وهذه بلا وسمٍ — كما تُكتَب الخطةُ حين تُترَك الخانةُ فارغة */
const plainFor = (track, name = 'memorize') =>
  configFor(plan(track, name), name, STUDENT, new Map());

beforeEach(() => jest.clearAllMocks());

describe('النازلُ من موضع الطالب', () => {
  test('حدودُ الجزأين كما قالها صاحبُ الدار', () => {
    expect([partFirstPage(27), partLastPage(27)]).toEqual([522, 541]);
    expect([partFirstPage(28), partLastPage(28)]).toEqual([542, 561]);
    expect(partLastPage(29)).toBe(581);
  });

  /**
   * حالةُ صاحبِ الدار بعينها: حفظ ٣٠ و٢٩، وخطّتُه **من ٥٢٢ إلى ٥٦١**
   * مكتوبةً صاعدةً. فموضعُه ٥٤٢، وسقفُ مداه آخرُ جزئه ٥٦١، وقاعُه ما
   * وضعته الخطة ٥٢٢.
   */
  test('**موضعُه سقفُ المدى لا قاعُه**', async () => {
    memorized([30, 29]);
    const cfg = await cfgFor({ from: 522, to: 561 });
    expect(cfg.direction).toBe('desc');
    expect([cfg.from, cfg.to]).toEqual([522, 561]);
  });

  /**
   * **وهذه هي العلّة**: حفظ الثلاثين وحدَه، فموضعُه التاسعُ والعشرون
   * (٥٦٢) وسقفُ جزئه ٥٨١ — **وخطّتُه لا تتجاوز ٥٦١**.
   *
   * فكان المدى يصير ٥٢٢-٥٨١، فيدخل فيه الجزءُ التاسعُ والعشرون ولم
   * تطلبه الخطةُ قطّ.
   */
  test('**ولا يتجاوز ما وضعته الخطةُ وإن تجاوزه محفوظُه**', async () => {
    memorized([30]);
    const cfg = await cfgFor({ from: 522, to: 561 });
    expect(cfg.to).toBe(561);
    expect(cfg.to).not.toBe(581);
    expect(cfg.from).toBe(522);
  });

  test('ويعمل القيدُ بالأجزاء كما يعمل بالصفحات', async () => {
    memorized([30]);
    const cfg = await cfgFor({ unit: 'part', from: 27, to: 28 });
    expect(cfg.to).toBe(561);
  });

  /**
   * وموضعٌ **داخلَ** الخطة لا يُقصّ: من حفظ ٣٠ و٢٩ و٢٨ موضعُه ٥٢٢
   * وسقفُ جزئه ٥٤١ — وهو دون سقف الخطة، فيبقى.
   */
  test('وموضعٌ داخلَ الخطة لا يُقصّ إلى سقفها', async () => {
    memorized([30, 29, 28]);
    const cfg = await cfgFor({ from: 522, to: 561 });
    expect(cfg.to).toBe(541);
    expect(cfg.from).toBe(522);
  });

  /**
   * **ولا يكفي `from <= to`: جدولُ صفحةٍ واحدةٍ يستوفيه وهو باطل.**
   *
   * وكان هذا الفحصُ يقتصر عليه، فمرَّت به الحالةُ الآتية سالمةً.
   */
  test('وكلُّ ما يُولَّد داخلَ ما طلبته الخطة', async () => {
    for (const parts of [[30], [30, 29], [30, 29, 28]]) {
      memorized(parts);
      const cfg = await cfgFor({ from: 522, to: 561 });
      expect(cfg.from).toBeLessThanOrEqual(cfg.to);
      expect(cfg.from).toBeGreaterThanOrEqual(522);
      expect(cfg.to).toBeLessThanOrEqual(561);
    }
  });

  /**
   * **ومن نزل دون قاع الخطة فقد أتمّ ما طلبته.**
   *
   * فحفظ ٣٠ و٢٩ و٢٨ و٢٧ وخطّتُه في ٢٧-٢٨: موضعُه السادسُ والعشرون،
   * خارجَ الخطة من تحتها. وكان يُقصّ سقفُه إلى ٥٢١ ثمّ يُقصّ قاعُه
   * إليه، فيخرج جدولُ صفحةٍ واحدةٍ في جزءٍ لم تذكره الخطةُ قطّ.
   */
  test('**ومن أتمّ ما طلبته الخطةُ يُردّ فارغاً لا بصفحةٍ دخيلة**', async () => {
    memorized([30, 29, 28, 27]);
    const cfg = await cfgFor({ from: 522, to: 561 });
    expect(cfg).toBeNull();
  });

  /**
   * **وخطّةٌ بلا سقفٍ مكتوبٍ تبلغ آخرَ المصحف.**
   *
   * و`to` خالٍ مقبولٌ في النموذج، و`spanOf` تردُّ لمدىً بلا سقفٍ سقفَ
   * قاعِه — فمن الجزء الأوّل بلا سقفٍ تردّ ١-٢١. فكان يُقصّ به بلا
   * شرط، فيخرج لطالبٍ في الجزء ٢٨ جدولُ إحدى وعشرين صفحةً من أوّل
   * المصحف، وقد سقط سبعةٌ وعشرون جزءاً صامتاً.
   */
  test('**ولا يُقصّ النازلُ بسقفٍ لم تكتبه الخطة**', async () => {
    memorized([30, 29]);
    const cfg = await cfgFor({ unit: 'part', from: 1 });
    expect(cfg.direction).toBe('desc');
    expect(cfg.from).toBe(1);
    expect(cfg.to).toBe(partLastPage(28));
    expect(cfg.to).not.toBe(partLastPage(1));
  });

  /** والصاعدُ لم يُمَسّ: موضعُه بدايةُ المدى كما كان */
  test('والصاعدُ على حاله: موضعُه بدايةٌ لا سقف', async () => {
    memorized([1, 2]);
    const cfg = await plainFor({ from: 1, to: 100 });
    expect(cfg.direction).toBe('asc');
    expect(cfg.from).toBe(partLastPage(2) + 1);
    expect(cfg.to).toBe(100);
  });
});

/**
 * **النزولُ يُختار ولا يُستنبَط.**
 *
 * كان الاتجاهُ يُقاس من محفوظ الطالب: فمن حفظ ٣٠ و٢٩ يُعَدّ نازلاً،
 * فتُقلَب خطّتُه [٥٢٢-٥٦١] إلى ٥٤٢→٥٦١ ثمّ ٥٢٢→٥٤١ — **شاء الشيخُ أم
 * أبى**. وقال صاحبُ الدار: «أحياناً حتى لو كان الطالبُ تنازليّاً يريد
 * منه الشيخُ أن يحفظ جزء ٢٧ ثمّ ٢٨ وليس العكس».
 *
 * فصار النزولُ خانةً تُعلَّم، والأصلُ الصاعد.
 */
describe('النزولُ يُختار لا يُستنبَط', () => {
  /** محفوظٌ نازلٌ بيّن — ثلاثةُ أجزاءٍ من آخر المصحف */
  const descendingStudent = [30, 29, 28];

  test('**فخانةٌ فارغةٌ تُبقي الجدولَ صاعداً ولو كان محفوظُه نازلاً**', async () => {
    memorized(descendingStudent);
    const cfg = await plainFor({ from: 522, to: 561, startFrom: 'student' });
    expect(cfg.direction).toBe('asc');
  });

  test('وخانةٌ معلَّمةٌ تُنزِله ولو كان محفوظُه صاعداً', async () => {
    memorized([1, 2, 3]);
    const cfg = await plainFor({
      from: 522, to: 561, startFrom: 'student', direction: 'desc'
    });
    expect(cfg.direction).toBe('desc');
  });

  test('و`auto` كالصاعد — فالخططُ القائمةُ لا تنقلب', async () => {
    memorized(descendingStudent);
    const auto = await plainFor({
      from: 522, to: 561, startFrom: 'student', direction: 'auto'
    });
    const plain = await plainFor({ from: 522, to: 561, startFrom: 'student' });
    expect(auto.direction).toBe('asc');
    expect(plain.direction).toBe('asc');
  });

  /**
   * **ولا يُسأل عن محفوظه إلّا حيث يُنتفَع بالجواب.**
   *
   * ولم يبقَ له إلّا بابٌ واحد: البدءُ من موضع الطالب. وكنتُ وسّعتُه
   * لأجل استنباط الاتجاه، فصار يُقرأ محفوظُ كلِّ طالبٍ في الحلقة من
   * قاعدة البيانات ثمّ يُرمى.
   */
  test('ولا يُقرأ محفوظُه لخطّةٍ تبدأ من نقطتها', async () => {
    memorized(descendingStudent);
    await plainFor({ from: 1, to: 100, startFrom: 'plan', direction: 'desc' });
    expect(User.findById).not.toHaveBeenCalled();
  });

  test('ويُقرأ حيث يُبدَأ من الموضع', async () => {
    memorized([1, 2]);
    await plainFor({ from: 1, to: 100, startFrom: 'student' });
    expect(User.findById).toHaveBeenCalled();
  });
});

/**
 * **والمراجعةُ محدودةٌ بحدَّين: آخرِ ما حفظ، وآخرِ ما طلبته الخطة.**
 *
 * وكان القيدُ يقف بسقفه ثمّ يجيء حدُّ المحفوظ فيكتب فوقه — فتدخل
 * العلّةُ عينُها من بابٍ آخر.
 */
describe('المراجعةُ من محفوظ الطالب', () => {
  test('**ولا تتجاوز ما طلبته الخطةُ وإن جاوزه محفوظُه**', async () => {
    memorized([30, 29]);
    const cfg = await cfgFor({ from: 522, to: 561 }, 'review');
    expect(cfg.direction).toBe('desc');
    expect(cfg.to).toBe(561);
    expect(cfg.to).not.toBe(581);
  });

  test('ويقع ذلك في الصاعد كما يقع في النازل', async () => {
    memorized([1, 2, 3, 4, 5]);
    const cfg = await plainFor({ from: 1, to: 100 }, 'review');
    expect(cfg.direction).toBe('asc');
    expect(cfg.to).toBe(100);
    expect(cfg.to).toBeLessThanOrEqual(100);
  });

  /** وحدُّ المحفوظ يبقى عاملاً: من حفظ جزءاً لا يُراجَع عشرة */
  test('وحدُّ المحفوظ يبقى عاملاً حين يكون أدنى', async () => {
    memorized([1]);
    const cfg = await plainFor({ from: 1, to: 200 }, 'review');
    expect(cfg.to).toBe(partLastPage(1));
    expect(cfg.to).toBeLessThan(200);
  });

  /** وخطّةٌ بلا سقفٍ مكتوبٍ لا يُنحدَر بسقفها إلى قاعها */
  test('وخطّةٌ بلا سقفٍ مكتوبٍ تبقى على حدّ المحفوظ', async () => {
    memorized([1, 2]);
    const cfg = await plainFor({ from: 1 }, 'review');
    expect(cfg.to).toBe(partLastPage(2));
  });
});
