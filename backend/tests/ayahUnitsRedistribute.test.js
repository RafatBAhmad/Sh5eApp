const { redistribute } = require('../src/utils/planDistribution');
const { pageAyahs, ayahsOnPage } = require('../src/utils/ayahs');

/**
 * **المكيالُ يتبدّل في منتصف الجدول — فمن أين يُعَدّ المنفَّذ؟**
 *
 * خطّةٌ تمضي بالصفحات، ثمّ يُسجَّل في لقاءٍ ثماني آياتٍ فيصير مكيالُها
 * الآيات. وكان `unitsOf` يقرأ `units` المحفوظ، وهو في اللقاءات الماضية
 * **بمكيال الصفحات**: `units: 1` لصفحةٍ فيها ثلاثون آية.
 *
 * فتُقرأ الصفحةُ آيةً واحدة، وينزاح `startOrd` عشراتِ الآيات، ويُحسَب
 * المغطّى غيرَ ما غُطّي — **فيُعاد على الطالب ما حفظ**.
 *
 * وكانت هذه ثغرةً مُقرَّةً في الشرح قيل إنّ أثرها محصورٌ في ترجيح أقرب
 * ظهورٍ لصفحةٍ مكرّرة — وصارت عطباً حقيقيّاً حين صار المكيالُ يتبدّل.
 */

const P1 = 582; // النبأ — ثلاثون آية
const P2 = 583;
const P3 = 584;

/** لقاءٌ نُفِّذ بالصفحات: `units` فيه بمكيال الصفحات */
const donePage = (index, page) => ({
  index,
  type: 'new',
  status: 'done',
  pages: 1,
  units: 1,
  fromPage: page,
  toPage: page,
  fromAyah: null,
  toAyah: null
});

const pending = (index) => ({
  index,
  type: 'new',
  status: 'pending',
  pages: 1,
  units: 1,
  fromPage: 0,
  toPage: 0,
  fromAyah: null,
  toAyah: null
});

const cfg = (over = {}) => ({
  unitKind: 'ayah',
  firstPage: P1,
  lastPage: P3,
  pages: 3,
  direction: 'asc',
  ...over
});

describe('المنفَّذُ بالصفحات يُعَدّ آياتِه حين يصير المكيالُ آيات', () => {
  it('**صفحةٌ منفَّذةٌ تُعَدّ آياتِها لا واحدة**', () => {
    const items = [donePage(1, P1), pending(2)];
    redistribute(items, cfg());

    // اللقاءُ الثاني يبدأ بعد آيات الصفحة الأولى كلِّها — لا بعد آيةٍ
    expect(items[1].fromAyah).toBe(pageAyahs(P2).first);
    expect(items[1].fromAyah).not.toBe(pageAyahs(P1).first + 1);
  });

  it('وصفحتان منفَّذتان كذلك', () => {
    const items = [donePage(1, P1), donePage(2, P2), pending(3)];
    redistribute(items, cfg());
    expect(items[2].fromAyah).toBe(pageAyahs(P3).first);
  });

  it('**ولا يُعاد على الطالب ما حفظ**', () => {
    const items = [donePage(1, P1), pending(2)];
    redistribute(items, cfg());
    // ما بقي معلَّقاً لا يبدأ داخل الصفحة الأولى
    expect(items[1].fromAyah).toBeGreaterThan(pageAyahs(P1).last);
  });

  it('والمنفَّذُ لا يُمَسّ', () => {
    const items = [donePage(1, P1), pending(2)];
    redistribute(items, cfg());
    expect(items[0].fromPage).toBe(P1);
    expect(items[0].toPage).toBe(P1);
    expect(items[0].pages).toBe(1);
  });
});

describe('والمنفَّذُ بالآيات يُعَدّ بطرفيه', () => {
  it('**ثماني آياتٍ تُعَدّ ثمانياً — ويُرحَّل الباقي**', () => {
    const span = pageAyahs(P1);
    const done = {
      ...donePage(1, P1),
      pages: 0.27,
      units: 8,
      fromAyah: span.first,
      toAyah: span.first + 7
    };
    const items = [done, pending(2)];
    redistribute(items, cfg());

    // اللقاءُ القادم يبدأ من الآية التاسعة — لا من الصفحة التالية
    expect(items[1].fromAyah).toBe(span.first + 8);
  });

  it('وطرفاه يسبقان `units` المحفوظَ إن تخالفا', () => {
    const span = pageAyahs(P1);
    const done = {
      ...donePage(1, P1),
      units: 1, // مكيالٌ قديمٌ خاطئ
      fromAyah: span.first,
      toAyah: span.first + 4
    };
    const items = [done, pending(2)];
    redistribute(items, cfg());
    expect(items[1].fromAyah).toBe(span.first + 5);
  });
});

describe('والغيابُ يعود بمادّته', () => {
  it('**لقاءٌ بلا مقرَّرٍ لا يُعَدّ مغطّى**', () => {
    // وإلّا حُسبت له آياتُ صفحاته وهي لم تُسمَّع، فسقطت من الخطة
    const absent = { ...donePage(1, P1), status: 'absent', pages: 0, units: 0 };
    const items = [absent, pending(2)];
    redistribute(items, cfg());
    expect(items[1].fromAyah).toBe(pageAyahs(P1).first);
  });
});

describe('وما لم يتبدّل', () => {
  it('جدولُ الصفحات يُقسَم بالصفحات كما كان', () => {
    const items = [donePage(1, P1), pending(2)];
    redistribute(items, cfg({ unitKind: undefined }));
    expect(items[1].fromPage).toBe(P2);
    expect(items[1].pages).toBeGreaterThan(0);
  });

  it('وجدولُ الأنصاف يُشتقّ من `pages` ضِعفاً كما كان', () => {
    // ونصفٌ حقيقيٌّ موسومُ الطرفين — فـ`coverOf` تقرأ `toHalf ?? 1`،
    // ولقاءٌ بلا وسمٍ يُقرأ صفحةً تامّةً وهو سلوكٌ قائمٌ مقصود
    const half = {
      ...donePage(1, P1), pages: 0.5, units: 1, fromHalf: 0, toHalf: 0
    };
    const items = [half, pending(2)];
    redistribute(items, cfg({ unitKind: 'half' }));
    // نصفُ صفحةٍ نُفِّذ، فالباقي يبدأ من أسفلها
    expect(items[1].fromPage).toBe(P1);
    expect(items[1].fromHalf).toBe(1);
  });

  it('وآياتُ الصفحة تُقرأ من الجدول لا تُقدَّر', () => {
    expect(ayahsOnPage(P1)).toBe(30);
  });
});
