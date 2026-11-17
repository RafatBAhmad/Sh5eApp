jest.mock('../src/models/PlanProgress', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/Group', () => ({ find: jest.fn(), findById: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const PlanProgress = require('../src/models/PlanProgress');
const {
  updateItem,
  regenerate
} = require('../src/controllers/planProgressController');
const { pageAyahs } = require('../src/utils/ayahs');

/**
 * **الطالبُ لا يفهم «نصف صفحة» — ويفهم «من آية كذا إلى كذا».**
 *
 * قال صاحبُ الدار: «الخطةُ صفحةٌ بكلّ لقاء، أتى الطالبُ وعليه صفحةٌ
 * داخلها عشرُ آياتٍ وهو حافظٌ ثمانياً فقط — فكيف أسجّلها؟ عنده الآن
 * نقصُ آيتين، **وقد تكونان سطراً وقد تكونان نصفَ صفحةٍ أو أكثر**.
 * فأُسجّل محفوظَه من رقم كذا إلى كذا، وحفظُ اللقاء القادم يصير الصفحةَ
 * القادمةَ + هاتين الآيتين.»
 *
 * والخطةُ تبقى بالصفحات — المكيالُ الذي يتبدّل هو **مكيالُ التسجيل** لا
 * مكيالُ القسمة.
 */

const P = 582;              // صفحةُ النبأ — ثلاثون آية
const SPAN = pageAyahs(P);

const mkRes = () => {
  const res = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
};

/** لقاءٌ مقرَّرُه صفحةٌ كاملة، معلَّق */
const meeting = (index, page) => ({
  index,
  type: 'new',
  status: 'pending',
  pages: 1,
  units: 1,
  fromPage: page,
  toPage: page,
  newFromPage: page,
  newToPage: page,
  fromAyah: null,
  toAyah: null,
  newFromAyah: null,
  newToAyah: null,
  fromHalf: null,
  toHalf: null,
  newFromHalf: null,
  newToHalf: null,
  score: null,
  note: '',
  edited: false,
  toObject() {
    const { toObject, ...rest } = this;
    return { ...rest };
  }
});

const mkProgress = (items, config = {}) => ({
  _id: 'pp1',
  student: 's1',
  group: 'g1',
  institute: 'i1',
  items,
  config: {
    mode: 'quantity',
    firstPage: P,
    lastPage: P + 3,
    pages: 4,
    direction: 'asc',
    meetings: 4,
    ...config
  },
  markModified: jest.fn(),
  pace: () => ({}),
  save: jest.fn().mockResolvedValue({})
});

const admin = { _id: 'u1', role: 'admin', institute: 'i1' };

const call = async (progress, body, index = 1) => {
  PlanProgress.findOne.mockResolvedValue(progress);
  const res = mkRes();
  await updateItem(
    { params: { id: 'pp1', index: String(index) }, body, user: admin },
    res
  );
  return res;
};

beforeEach(() => jest.clearAllMocks());

describe('تسجيلُ ما حُفظ بالآيات', () => {
  it('**ثماني آياتٍ من ثلاثين: يُكتب المدى ويُقصَر عليه**', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    const res = await call(progress, { doneAyahs: 8 });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(items[0].fromAyah).toBe(SPAN.first);
    expect(items[0].toAyah).toBe(SPAN.first + 7);
    expect(items[0].units).toBe(8);
    expect(items[0].status).toBe('done');
  });

  it('**و`pages` يبقى صادقاً كسراً** — به تُقاس السرعةُ وما بقي', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    await call(progress, { doneAyahs: 8 });

    // ثماني آياتٍ من ثلاثين ≈ ٠٫٢٧ صفحة — لا صفحةً كاملة
    expect(items[0].pages).toBeGreaterThan(0);
    expect(items[0].pages).toBeLessThan(1);
  });

  it('**والنقصُ يُرحَّل: اللقاءُ القادم يبدأ من الآية التاسعة**', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    await call(progress, { doneAyahs: 8 });

    expect(items[1].fromAyah).toBe(SPAN.first + 8);
  });

  it('ولا يُعيد على الطالب ما حفظ', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    await call(progress, { doneAyahs: 8 });

    expect(items[1].fromAyah).toBeGreaterThan(items[0].toAyah);
  });

  it('**والمكيالُ يصير آياتٍ ويُوسَم ثابتاً**', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    await call(progress, { doneAyahs: 8 });

    expect(progress.config.unitKind).toBe('ayah');
    expect(progress.config.ayahStep).toBe(true);
    expect(progress.markModified).toHaveBeenCalledWith('config');
  });

  it('**والأنصافُ تُمحى** — فلا يتنازع مكيالان على مدىً واحد', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    items[0].fromHalf = 0;
    items[0].toHalf = 1;
    const progress = mkProgress(items);
    await call(progress, { doneAyahs: 8 });

    expect(items[0].fromHalf).toBeNull();
    expect(items[0].toHalf).toBeNull();
  });

  it('وصفرٌ مقبول: حضر ولم يُسمِّع — فتعود مادّتُه كلُّها', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    const res = await call(progress, { doneAyahs: 0 });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(items[0].pages).toBe(0);
    expect(items[0].units).toBe(0);
  });

  it('والعلامةُ تصل مع المدى في طلبٍ واحد', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    await call(progress, { doneAyahs: 8, score: 100, note: 'أتقن' });

    expect(items[0].score).toBe(100);
    expect(items[0].note).toBe('أتقن');
  });
});

describe('ما يُردّ', () => {
  it('أكثرُ من المقرَّر — ويُقال بابُه', async () => {
    const items = [meeting(1, P), meeting(2, P + 1)];
    const res = await call(mkProgress(items), { doneAyahs: 31 });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].message).toContain('حرِّر المدى');
    expect(items[0].status).toBe('pending');
  });

  it('وكسرٌ أو سالب', async () => {
    for (const bad of [1.5, -1, 'كلام']) {
      const items = [meeting(1, P), meeting(2, P + 1)];
      const res = await call(mkProgress(items), { doneAyahs: bad });
      expect(res.status).toHaveBeenCalledWith(400);
    }
  });

  it('**ومقرَّرٌ يبدأ بنصف صفحةٍ لا تُعرَف آياتُه — ولا يُخمَّن**', async () => {
    // عندنا حدودُ الصفحات بالآيات ولا حدودَ للأنصاف، فلو اشتُقّ
    // لَخرج رقمٌ مكذوبٌ يُطالَب به الطالب
    const items = [meeting(1, P), meeting(2, P + 1)];
    items[0].fromHalf = 1;
    items[0].newFromHalf = 1;
    const res = await call(mkProgress(items), { doneAyahs: 3 });

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].message).toContain('نصف صفحة');
    expect(items[0].fromAyah).toBeNull();
  });
});

describe('والوسمُ يصمد لإعادة التوليد', () => {
  it('**`regenerate` لا تُعيد الجدولَ صفحاتٍ بعد تسجيلٍ بالآيات**', async () => {
    // `regenerate` تُعيد اشتقاقَ المكيال من الكمية وعددِ اللقاءات، ولا
    // تعلم أنّ طالباً وقف عند آيةٍ بعينها. فلولا الوسمُ لَعاد الجدولُ
    // صفحاتٍ **وطرفا المدى (`fromAyah`/`toAyah`) باقيان** — خبرانِ
    // متناقضان على مدىً واحد، وموضعُ الطالب يذهب تحت يد شيخه.
    const items = [meeting(1, P), meeting(2, P + 1)];
    const progress = mkProgress(items);
    await call(progress, { doneAyahs: 8 });
    expect(progress.config.unitKind).toBe('ayah');

    PlanProgress.findOne.mockResolvedValue(progress);
    const res = mkRes();
    await regenerate(
      { params: { id: 'pp1' }, body: { meetings: 6 }, user: admin },
      res
    );

    expect(progress.config.unitKind).toBe('ayah');
    expect(progress.config.ayahStep).toBe(true);
  });
});
