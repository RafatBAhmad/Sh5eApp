const {
  __attachPrintOrders: attach,
  getCertificates
} = require('../src/controllers/certificateController');

/**
 * **أُرسلت هذه الشهادةُ إلى المطبعة أم لا؟**
 *
 * سؤالٌ لم يكن له جواب. و`requested` حالةُ كلِّ شهادةٍ تُصدَر
 * (`default`)، والإرسالُ إلى المطبعة لا يُغيّرها، وإلغاءُ الطلب
 * **يُعيدها إليها** (`cancelled: 'requested'`). فثلاثُ حالاتٍ
 * مختلفاتٍ تُقرأ وسماً واحداً:
 *
 * - شهادةٌ صدرت ولم تُرسَل قطّ،
 * - وشهادةٌ أُرسلت وهي عند المطبعة تنتظر،
 * - وشهادةٌ أُرسلت فأُلغي طلبُها.
 *
 * **فشكا صاحبُ الدار أنّ المطبعة لا يصلها شيء**: عنده إحدى عشرة
 * «بانتظار الطباعة» وعند المطبعة طلبٌ واحد — ولم يضع شيءٌ، إنّما عشرٌ
 * منها لم تُرسَل ولا في الشاشة ما يفرّق.
 */

jest.mock('../src/models/PrintOrder', () => ({ find: jest.fn() }));
// وفرعُ وليِّ الأمر يسأل عن أبنائه قبل أن يقرأ الشهادات
jest.mock('../src/models/User', () => ({
  find: () => ({ select: async () => [{ _id: 'kid1' }] })
}));
const PrintOrder = require('../src/models/PrintOrder');

/** الطلباتُ كما يردّها المحرّك: مرتَّبةً الأحدثُ أوّلاً */
let lastSort;
const orders = (rows) => {
  lastSort = null;
  PrintOrder.find.mockReturnValue({
    select: () => ({
      sort: (s) => {
        lastSort = s;
        return { lean: async () => rows };
      }
    })
  });
};

const cert = (id) => ({ _id: id, status: 'requested' });

beforeEach(() => jest.clearAllMocks());

describe('خبرُ المطبعة يُلحَق بالشهادة', () => {
  test('**فشهادةٌ لم تُرسَل قطّ تُردّ بلا طلب**', async () => {
    orders([]);
    const [c] = await attach([cert('a')]);
    expect(c.printOrder).toBeNull();
  });

  test('والمرسَلةُ تُردّ بحال طلبها', async () => {
    orders([{ certificate: 'a', status: 'pending', createdAt: new Date() }]);
    const [c] = await attach([cert('a')]);
    expect(c.printOrder.status).toBe('pending');
  });

  /**
   * **وهي حالةُ صاحب الدار بعينها**: إحدى عشرة بوسمٍ واحد، واحدةٌ
   * منها عند المطبعة وعشرٌ لم تُرسَل.
   */
  test('**والوسمُ الواحدُ ينفكّ إلى حالين**', async () => {
    orders([{ certificate: 'c1', status: 'pending', createdAt: new Date() }]);
    const list = await attach(
      Array.from({ length: 11 }, (_, i) => cert(`c${i + 1}`))
    );
    const sent = list.filter((c) => c.printOrder);
    expect(sent).toHaveLength(1);
    expect(list.filter((c) => !c.printOrder)).toHaveLength(10);
    // والوسمُ نفسُه في الجميع — فلولا الطلبُ لَاستوت
    expect(new Set(list.map((c) => c.status))).toEqual(new Set(['requested']));
  });

  /**
   * **والملغى يُقال ولا يُطوى.** فالطلبُ الملغى يُعيد الشهادةَ إلى
   * `requested`، فتختلط بمن لم تُرسَل — وصاحبُها يظنّها ماضيةً.
   */
  test('**وطلبٌ أُلغي يُردّ ملغىً لا فارغاً**', async () => {
    orders([{ certificate: 'a', status: 'cancelled', createdAt: new Date() }]);
    const [c] = await attach([cert('a')]);
    expect(c.printOrder.status).toBe('cancelled');
    expect(c.printOrder).not.toBeNull();
  });

  /** ويُؤخذ آخرُ الطلبات لا أوّلُها: شهادةٌ أُلغيت ثمّ أُعيد إرسالُها */
  test('ويُؤخذ آخرُ طلبٍ لا أوّلُه', async () => {
    orders([
      { certificate: 'a', status: 'pending', createdAt: new Date('2026-02-01') },
      { certificate: 'a', status: 'cancelled', createdAt: new Date('2026-01-01') }
    ]);
    const [c] = await attach([cert('a')]);
    expect(c.printOrder.status).toBe('pending');
  });

  test('ولا يُسأل المحرّكُ عن قائمةٍ فارغة', async () => {
    expect(await attach([])).toEqual([]);
    expect(PrintOrder.find).not.toHaveBeenCalled();
  });

  /**
   * **ويُسأل المحرّكُ سؤالاً واحداً لا سؤالاً لكلِّ شهادة.**
   *
   * والترتيبُ جزءٌ من الجواب لا زينة: عليه يقوم «آخرُ طلب»، و`_id`
   * فاصلُه الثاني إذ تتساوى تواريخُ الدفعة الواحدة إلى المللي ثانية.
   */
  test('**استعلامٌ واحدٌ لجميع الشهادات، بترتيبٍ يحسم الآخِر**', async () => {
    orders([]);
    await attach([cert('a'), cert('b'), cert('c')]);
    expect(PrintOrder.find).toHaveBeenCalledTimes(1);
    expect(PrintOrder.find).toHaveBeenCalledWith({
      certificate: { $in: ['a', 'b', 'c'] }
    });
    expect(lastSort).toEqual({ createdAt: -1, _id: -1 });
  });

  /**
   * **وخبرٌ زائدٌ لا يُسقِط الكشفَ كلَّه.**
   *
   * الشهاداتُ هي المطلوب، وخبرُ المطبعة زيادةٌ عليها — فلو تعثّر
   * استعلامُها لَرُدَّ الطلبُ بخمسمئة فلا يرى الشيخُ شهاداتِه أصلاً.
   */
  test('**وتعثُّرُ الاستعلام يُردّ الشهاداتِ بلا خبرٍ لا فارغاً**', async () => {
    PrintOrder.find.mockImplementation(() => { throw new Error('انقطع'); });
    const list = await attach([cert('a'), cert('b')]);
    expect(list).toHaveLength(2);
    expect(list[0].printOrder).toBeNull();
    expect(list[0].status).toBe('requested');
  });

  /**
   * **ولا يُكذَب عن الخبر المتعذّر.**
   *
   * `printOrder: null` صامتاً يُقرأ في التطبيق «لم تُرسَل قطّ» — وهو
   * المعنى الذي قام هذا العملُ ليرفعه. فلو رُدَّ عند التعثّر لَعادت
   * العلّةُ عينُها من باب الخطأ. فيُفرَّق بين خلوٍّ يَعلم وخلوٍّ لا
   * يَعلم.
   */
  test('**ويُميَّز خلوٌّ لا يَعلم من خلوٍّ يَعلم**', async () => {
    PrintOrder.find.mockImplementation(() => { throw new Error('انقطع'); });
    const [failed] = await attach([cert('a')]);
    expect(failed.printOrderUnknown).toBe(true);

    orders([]);
    const [known] = await attach([cert('a')]);
    expect(known.printOrder).toBeNull();
    expect(known.printOrderUnknown).toBeUndefined();
  });

  test('وحقولُ الشهادة تبقى كما هي', async () => {
    orders([]);
    const [c] = await attach([{ _id: 'a', status: 'printed', studentName: 'زيد' }]);
    expect(c.status).toBe('printed');
    expect(c.studentName).toBe('زيد');
  });
});

/**
 * **والمُعالِجُ نفسُه يُجرَّب، لا المُساعِدُ مفرَداً.**
 *
 * فلو نُزع نداءُ `attachPrintOrders` من `getCertificates` لَمرّت
 * الفحوصُ السابقةُ كلُّها خضراء **وعادت العلّةُ كما كانت** — كلُّها
 * تفحص المُساعِدَ وحدَه.
 *
 * ومعه القيدُ الذي يقصره على من يُدبّر: خبرُ المطبعة شأنُ إدارة الدار،
 * والطالبُ ووليُّه لا يُعطَيانه — والشاشةُ لا تعرضه لهما أصلاً.
 */
describe('المُعالِجُ يردُّ الخبرَ لمن يُدبّر وحدَه', () => {
  const Certificate = require('../src/models/Certificate');

  /** سلسلةُ `find` كما يستعملها المُعالِج، حتى `lean` */
  const listing = (rows) => {
    jest.spyOn(Certificate, 'countDocuments').mockResolvedValue(rows.length);
    jest.spyOn(Certificate, 'find').mockReturnValue({
      populate: function () { return this; },
      sort: function () { return this; },
      skip: function () { return this; },
      limit: function () { return this; },
      lean: async () => rows
    });
  };

  const call = async (role) => {
    const req = { query: {}, user: { _id: 'u1', institute: 'i1', role } };
    let body;
    const res = {
      status: () => res,
      json: (b) => { body = b; return res; }
    };
    await getCertificates(req, res);
    return body;
  };

  beforeEach(() => {
    jest.restoreAllMocks();
    orders([{ certificate: 'c1', status: 'pending', createdAt: new Date() }]);
  });

  afterAll(() => jest.restoreAllMocks());

  test('**فمديرُ الدار يرى خبرَ المطبعة**', async () => {
    listing([cert('c1')]);
    for (const role of ['super_admin', 'admin']) {
      const body = await call(role);
      expect(body.success).toBe(true);
      expect(body.data[0].printOrder.status).toBe('pending');
    }
  });

  test('والطالبُ ووليُّه لا يُعطَيانه', async () => {
    for (const role of ['student', 'parent']) {
      listing([cert('c1')]);
      const body = await call(role);
      expect(body.success).toBe(true);
      expect(body.data[0].printOrder).toBeUndefined();
    }
  });

  test('ولا يُسأل المحرّكُ عن الطلبات لمن لا يراها', async () => {
    listing([cert('c1')]);
    PrintOrder.find.mockClear();
    await call('student');
    expect(PrintOrder.find).not.toHaveBeenCalled();
  });
});
