const {
  buildMeetings,
  redistribute,
  lastPageFor,
  termSpan,
  partsSpanPages,
  meetingsPerWeek
} = require('../src/utils/planDistribution');

/**
 * توزيع كمية الفصل على لقاءاته حسابٌ خالص لا يمسّ قاعدة بيانات، فيُختبر
 * وحده — وهو موضع الخطأ: القسمة غير المستوية، وإعادة التوزيع بعد الغياب.
 */

describe('كمية الفصل بالأجزاء', () => {
  it('الجزء قدرُ جزءٍ لا بقيّةُ جزء', () => {
    // الجزء الثاني ٢٢-٤١ = عشرون صفحة، فمن بدأ في وسطه وطُلب منه جزءٌ
    // أخذ عشرين صفحةً لا ما بقي من جزئه
    expect(partsSpanPages(30, 1)).toBe(20);
    expect(lastPageFor({ firstPage: 30, amount: 1, amountUnit: 'part' }))
      .toBe(49);
  });

  it('يجمع أطوال الأجزاء الفعلية لا قسمةً تقريبية', () => {
    // الجزء الأول ٢١ صفحة والثاني ٢٠ — لا عشرون وعشرون
    expect(partsSpanPages(1, 1)).toBe(21);
    expect(partsSpanPages(1, 2)).toBe(41);
    expect(lastPageFor({ firstPage: 1, amount: 2, amountUnit: 'part' }))
      .toBe(41);
  });

  it('يقف عند آخر المصحف ولا يتجاوزه', () => {
    expect(lastPageFor({ firstPage: 600, amount: 5, amountUnit: 'part' }))
      .toBe(604);
  });

  it('الصفحات تُؤخذ كما هي، والكمية الصفرية مرفوضة', () => {
    expect(lastPageFor({ firstPage: 10, amount: 20, amountUnit: 'page' }))
      .toBe(29);
    expect(lastPageFor({ firstPage: 10, amount: 0, amountUnit: 'page' }))
      .toBeNull();
  });
});

describe('بناء جدول الفصل', () => {
  it('عشرون لقاءً وعشرون صفحة ← صفحةٌ في كل لقاء', () => {
    const { items } = buildMeetings({ firstPage: 1, lastPage: 20, meetings: 20 });
    expect(items).toHaveLength(20);
    expect(items.every((i) => i.pages === 1)).toBe(true);
    expect(items[0].fromPage).toBe(1);
    expect(items[19].toPage).toBe(20);
  });

  it('لا يترك فجوةً ولا تداخلاً بين اللقاءات', () => {
    const { items } = buildMeetings({ firstPage: 22, lastPage: 61, meetings: 12 });
    expect(items[0].fromPage).toBe(22);
    expect(items[items.length - 1].toPage).toBe(61);
    for (let n = 1; n < items.length; n += 1) {
      expect(items[n].fromPage).toBe(items[n - 1].toPage + 1);
    }
    const total = items.reduce((s, i) => s + i.pages, 0);
    expect(total).toBe(40);
  });

  it('القسمة غير المستوية: الكسر إلى اللقاءات الأولى', () => {
    // ٢١ صفحة على ٤ لقاءات ← ٦ ثم ٥ ثم ٥ ثم ٥
    const { items } = buildMeetings({ firstPage: 1, lastPage: 21, meetings: 4 });
    expect(items.map((i) => i.pages)).toEqual([6, 5, 5, 5]);
  });

  /**
   * لقاءاتٌ أكثرُ من الصفحات: **يُفرَّق الفراغُ لا يُكدَّس.**
   *
   * وكان الجدولُ يُعطي الأوائلَ صفحةً لكلٍّ ويترك الأواخرَ صفراً
   * متتالية — خمسون لقاءً وأربعون صفحةً تعني عشرَ بطاقاتٍ متتاليةٍ في
   * آخر الفصل مكتوبٌ فيها «لا مقرَّر»، فيبدو الفصلُ منتهياً قبل أوانه.
   * فصار الفراغُ متباعداً: أربعُ صفحاتٍ ثم لقاءُ مراجعةٍ بلا جديد.
   */
  it('لقاءاتٌ أكثر من الصفحات: الفراغ متباعدٌ لا مكدَّس', () => {
    const { items } = buildMeetings({ firstPage: 1, lastPage: 3, meetings: 5 });
    expect(items.map((i) => i.pages)).toEqual([1, 1, 0, 1, 0]);
  });

  it('ولا يجتمع فراغان في خمسين لقاءً لأربعين صفحة', () => {
    const { items } = buildMeetings({
      firstPage: 1, lastPage: 40, meetings: 50
    });
    const sizes = items.map((i) => i.pages);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(40);
    expect(sizes.filter((s) => s === 0)).toHaveLength(10);
    // أطولُ تتابعٍ من الأصفار: واحد
    const longestGap = Math.max(
      ...sizes.join('').split(/[^0]+/).map((s) => s.length)
    );
    expect(longestGap).toBe(1);
  });

  it('يردّ فارغاً على مدخلاتٍ غير صالحة', () => {
    expect(buildMeetings({ firstPage: 5, lastPage: 1, meetings: 3 }).items)
      .toHaveLength(0);
    expect(buildMeetings({ firstPage: 1, lastPage: 10, meetings: 0 }).items)
      .toHaveLength(0);
  });
});

describe('إعادة التوزيع بعد الغياب', () => {
  const fresh = () => buildMeetings({
    firstPage: 1, lastPage: 20, meetings: 20
  }).items;

  it('الغياب يرفع نصيب ما بقي ولا يمدّ الفصل', () => {
    const items = fresh();
    // التزم بعشرة لقاءات ثم غاب في الحادي عشر
    for (let n = 0; n < 10; n += 1) items[n].status = 'done';
    items[10].status = 'absent';

    redistribute(items, { firstPage: 1, lastPage: 20 });

    // بقيت عشر صفحات (١١-٢٠) على تسعة لقاءات
    const pending = items.filter((i) => i.status === 'pending');
    expect(pending).toHaveLength(9);
    expect(pending[0].fromPage).toBe(11);
    expect(pending[pending.length - 1].toPage).toBe(20);
    expect(pending.reduce((s, i) => s + i.pages, 0)).toBe(10);
    // ولا يزال عددُ اللقاءات عشرين: الفصل لم يُمدّ
    expect(items).toHaveLength(20);
  });

  it('المنفَّذ لا يُمسّ', () => {
    const items = fresh();
    for (let n = 0; n < 10; n += 1) items[n].status = 'done';
    items[10].status = 'absent';
    const before = items.slice(0, 11).map((i) => `${i.fromPage}-${i.toPage}`);

    redistribute(items, { firstPage: 1, lastPage: 20 });

    expect(items.slice(0, 11).map((i) => `${i.fromPage}-${i.toPage}`))
      .toEqual(before);
  });

  it('من سمّع أقلّ ممّا قُرّر تعود بقيّته إلى الوعاء', () => {
    const items = buildMeetings({ firstPage: 1, lastPage: 20, meetings: 5 }).items;
    expect(items[0].toPage).toBe(4); // أربع صفحات في اللقاء
    // لم يُسمّع إلا صفحتين
    items[0].status = 'done';
    items[0].newToPage = 2;
    items[0].toPage = 2;

    redistribute(items, { firstPage: 1, lastPage: 20 });

    expect(items[1].fromPage).toBe(3);
    expect(items[items.length - 1].toPage).toBe(20);
    // ١٨ صفحةً على أربعة لقاءات ← ٥ ثم ٥ ثم ٤ ثم ٤
    expect(items.slice(1).map((i) => i.pages)).toEqual([5, 5, 4, 4]);
  });

  it('من سبق المقرّر لا يُعاد إلى ما حفظه', () => {
    const items = buildMeetings({ firstPage: 1, lastPage: 20, meetings: 5 }).items;
    items[0].status = 'done';
    items[0].newToPage = 10; // سمّع عشراً بدل أربع

    redistribute(items, { firstPage: 1, lastPage: 20 });

    expect(items[1].fromPage).toBe(11);
    expect(items.slice(1).reduce((s, i) => s + i.pages, 0)).toBe(10);
  });

  it('ما عدّله الشيخ يحتفظ بحجمه ويتزحزح موضعُه', () => {
    const items = buildMeetings({ firstPage: 1, lastPage: 20, meetings: 4 }).items;
    // الشيخ خفّض اللقاء الثالث إلى صفحةٍ واحدة
    items[2].pages = 1;
    items[2].edited = true;
    items[0].status = 'absent';

    redistribute(items, { firstPage: 1, lastPage: 20 });

    const third = items[2];
    expect(third.pages).toBe(1);
    expect(third.edited).toBe(true);
    // والباقي يُقسَم على اللقاءين الحرّين: ١٩ صفحةً منها واحدةٌ محجوزة
    expect(items[1].pages + items[3].pages).toBe(19);
    expect(items[3].toPage).toBe(20);
  });

  it('من أتمّ كميّته مبكراً تبقى لقاءاته بلا مقرّر', () => {
    const items = buildMeetings({ firstPage: 1, lastPage: 20, meetings: 5 }).items;
    items[0].status = 'done';
    items[0].newToPage = 20;

    redistribute(items, { firstPage: 1, lastPage: 20 });

    expect(items.slice(1).every((i) => i.pages === 0)).toBe(true);
  });

  it('لقاءٌ عُلّم منجزاً في غير ترتيبه لا يُسقط ما قبله', () => {
    const items = buildMeetings({
      firstPage: 1, lastPage: 20, meetings: 5
    }).items;
    // الشيخ صحّح اللقاء الثالث (٩-١٢) وما قبله لم يُسمَّع بعد
    items[2].status = 'done';

    redistribute(items, { firstPage: 1, lastPage: 20 });

    // الصفحات ١-٨ لا تسقط من الخطة: الوعاء يقف عند الفجوة
    const pending = items.filter((i) => i.status === 'pending');
    expect(pending[0].fromPage).toBe(1);
    expect(pending[pending.length - 1].toPage).toBe(20);
    expect(pending.reduce((s, i) => s + i.pages, 0)).toBe(20);
  });

  it('جدولٌ لا لقاء فيه معلَّق لا يتغيّر', () => {
    const items = buildMeetings({ firstPage: 1, lastPage: 20, meetings: 3 }).items;
    items.forEach((i) => { i.status = 'done'; });
    const result = redistribute(items, { firstPage: 1, lastPage: 20 });
    expect(result.changed).toBe(0);
  });
});

describe('اللقاءات الأسبوعية', () => {
  it('عشرون لقاءً في عشرة أسابيع ← لقاءان في الأسبوع', () => {
    const out = meetingsPerWeek({
      startDate: '2026-09-01',
      endDate: '2026-11-09', // عشرة أسابيع
      totalMeetings: 20
    });
    expect(out.perWeek).toBe(2);
  });

  it('القسمة إلى أعلى: لقاءٌ ونصفٌ لا يُجدوَل', () => {
    const out = meetingsPerWeek({
      startDate: '2026-09-01',
      endDate: '2026-11-09',
      totalMeetings: 15
    });
    expect(out.perWeek).toBe(2);
  });

  it('لا يتجاوز سبعة في الأسبوع', () => {
    const out = meetingsPerWeek({
      startDate: '2026-09-01',
      endDate: '2026-09-15',
      totalMeetings: 100
    });
    expect(out.perWeek).toBe(7);
  });

  it('يردّ null على مدىً غير صالح', () => {
    expect(meetingsPerWeek({ totalMeetings: 20 })).toBeNull();
    expect(meetingsPerWeek({
      startDate: '2026-09-01', endDate: '2026-08-01', totalMeetings: 20
    })).toBeNull();
  });
});

/**
 * الحفظ نازلاً: من الجزء الثلاثين إلى الأول.
 *
 * وهذا ما أظهره أوّلُ استعمالٍ حقيقيّ للخطة: طالبٌ أتمّ ٣٠ و٢٩ فالتالي
 * عنده ٢٨ — ومولّدُ الجدول كان صاعداً لا غير، فأعطاه صفحاتٍ لا صلةَ لها
 * بموضعه. والترتيبُ النازل ليس عكسَ الصاعد، وإنما **صاعدٌ داخل الجزء
 * نازلٌ بين الأجزاء**، فلا يصفه طرفان.
 */
describe('الاتجاه النازل', () => {
  it('يُكمل جزأه ثم ينزل إلى أوّل الذي قبله', () => {
    // جزءان من ٥٤٢: الجزء ٢٨ (٥٤٢-٥٦١) ثم الجزء ٢٧ (٥٢٢-٥٤١)
    const span = termSpan({
      firstPage: 542, amount: 2, amountUnit: 'part', direction: 'desc'
    });
    expect(span).toEqual({ pages: 40, lastPage: 541 });

    const { items } = buildMeetings({
      firstPage: 542, pages: span.pages, direction: 'desc', meetings: 40
    });
    expect(items[0].fromPage).toBe(542);
    expect(items[19].fromPage).toBe(561);
    // القفزة: بعد آخر الجزء ٢٨ يأتي أوّلُ ٢٧ لا ٥٦٢
    expect(items[20].fromPage).toBe(522);
    expect(items[39].toPage).toBe(541);
  });

  it('وينتهي قبل حيث بدأ — فلا يُحسَب المدى بالطرح', () => {
    const span = termSpan({
      firstPage: 542, amount: 40, amountUnit: 'page', direction: 'desc'
    });
    // ٥٤١ < ٥٤٢: طرحُ الطرفين يعطي عدداً سالباً، والطولُ أربعون
    expect(span.lastPage).toBeLessThan(542);
    expect(span.pages).toBe(40);
  });

  it('ولا يعبر لقاءٌ واحدٌ قفزةً بين جزأين', () => {
    // ثلاث صفحاتٍ في اللقاء على عشرين صفحةً في الجزء: السابع يقف عند
    // حدّ الجزء بصفحتين، ولا يُكتب «٥٦١–٥٢٢» وهو ليس مدىً
    const { items } = buildMeetings({
      firstPage: 542, pages: 40, direction: 'desc', meetings: 14
    });
    for (const item of items) {
      if (item.pages > 0) {
        expect(item.toPage - item.fromPage + 1).toBe(item.pages);
      }
    }
    const seventh = items[6];
    expect(seventh.toPage).toBe(561);
    expect(items[7].fromPage).toBe(522);
  });

  it('والصاعدُ لم يتغيّر', () => {
    const { items, totalPages } = buildMeetings({
      firstPage: 1, lastPage: 40, meetings: 40
    });
    expect(totalPages).toBe(40);
    expect(items[0].fromPage).toBe(1);
    expect(items[39].toPage).toBe(40);
  });

  it('وجدولٌ قديمٌ بلا `direction` يُقرأ صاعداً كما كان', () => {
    const { items } = buildMeetings({
      firstPage: 100, lastPage: 109, meetings: 10
    });
    expect(items.map((i) => i.fromPage)).toEqual(
      [100, 101, 102, 103, 104, 105, 106, 107, 108, 109]
    );
  });
});

/**
 * دورةُ المراجعة: الوعاءُ يعود على أوّله.
 *
 * ومن حفظ جزأين (٤٣ صفحة) وله خمسون لقاءَ مراجعةٍ يُتمّ وعاءه في الثالث
 * والأربعين، فيبقى سبعةَ لقاءاتٍ بلا مراجعةٍ آخرَ الفصل — وهو أحوجُ ما
 * يكون إليها. فيدور.
 *
 * وتكرارُ الصفحة هو ما كان يكسر إعادةَ التوزيع: كانت تُترجم الصفحةَ إلى
 * موضعها بخريطةٍ، فتُعطي موضعَ أوّل ظهور — فيُحسَب لقاءُ الدورة الثانية
 * كأنه في أوّل الفصل، فيُعاد توزيعُ ما سُمّع.
 */
describe('دورة المراجعة', () => {
  const { pageSequence, cycleSequence } = require('../src/utils/planSchedule');

  /** وعاءُ من حفظ ٣٠ و٢٩ نازلاً: ٥٨٢…٦٠٤ ثم ٥٦٢…٥٨١ */
  const vessel = () =>
    pageSequence({ firstPage: 582, pages: 43, direction: 'desc' });

  it('تعود على أوّلها حين ينفد المحفوظ', () => {
    const seq = cycleSequence(vessel(), 50);
    expect(seq).toHaveLength(50);
    expect(seq[0]).toBe(582);
    expect(seq[42]).toBe(581);   // آخرُ الوعاء
    expect(seq[43]).toBe(582);   // ثم يعود
  });

  it('ويُبنى منها جدولٌ صحيح', () => {
    const { items } = buildMeetings({
      sequence: cycleSequence(vessel(), 50),
      meetings: 50
    });
    expect(items).toHaveLength(50);
    expect(items[0].fromPage).toBe(582);
    expect(items[43].fromPage).toBe(582);
    expect(items.every((i) => i.pages === 1)).toBe(true);
  });

  it('ولقاءُ الدورة الثانية لا يُحسَب في أوّل الفصل', () => {
    const seq = cycleSequence(vessel(), 50);
    const { items } = buildMeetings({ sequence: seq, meetings: 50 });
    // نُفِّذت اللقاءاتُ الأربعةُ والأربعون الأولى — منها واحدٌ من الدورة
    // الثانية (٥٨٢ ثانيةً)
    for (let i = 0; i < 44; i += 1) items[i].status = 'done';

    redistribute(items, { sequence: seq });

    // ما بقي يُستأنف من الموضع ٤٤ لا من أوّل الوعاء
    expect(items[44].fromPage).toBe(seq[44]);
    expect(items[44].pages).toBe(1);
  });

  it('ومن أوقف الدوران وقف عند آخر محفوظه', () => {
    const { items } = buildMeetings({
      sequence: vessel(),
      meetings: 50
    });
    const sizes = items.map((i) => i.pages);
    expect(sizes.reduce((a, b) => a + b, 0)).toBe(43);
    expect(sizes.filter((s) => s === 0)).toHaveLength(7);
  });
});

/**
 * القسمةُ بالآيات — حين تفيض اللقاءاتُ عن الصفحات.
 *
 * «خمسون لقاءً وأربعون صفحة»: بالصفحات يبقى عشرةُ لقاءاتٍ بلا مقرَّر،
 * وبالآيات لا يبقى لقاءٌ فارغ. والمادّةُ واحدة، والمكيالُ وحده يدقّ.
 */
describe('القسمة بالآيات', () => {
  const base = {
    firstPage: 542, pages: 40, direction: 'desc', meetings: 50
  };

  it('بالصفحات تبقى عشرةُ لقاءاتٍ بلا مقرَّر', () => {
    const { items } = buildMeetings(base);
    expect(items.filter((i) => i.pages === 0)).toHaveLength(10);
  });

  it('وبالآيات لا يبقى لقاءٌ فارغ', () => {
    const { items } = buildMeetings({ ...base, unitKind: 'ayah' });
    expect(items).toHaveLength(50);
    expect(items.filter((i) => i.units === 0)).toHaveLength(0);
    expect(items.every((i) => i.fromAyah > 0 && i.toAyah >= i.fromAyah))
      .toBe(true);
  });

  /**
   * **ولا تسقط آيةٌ من الوعاء.**
   *
   * وهذا ما كشف عطباً قديماً: كان يُخصَم من الوعاء نصيبُ اللقاء **قبل**
   * قصِّه عند حدّ الجزء، فيُحسَب عليه ما لم يأخذه، فينفد الوعاءُ قبل
   * أوانه — ستُّ آياتٍ من ٥٣٦ سقطت في أوّل تجربة. ولم يظهر في الصفحات
   * لأنّ صفحةً واحدةً في اللقاء لا تُقصّ أصلاً.
   */
  it('ويُسنَد التسلسلُ كلُّه بلا سقوط', () => {
    const out = buildMeetings({ ...base, unitKind: 'ayah' });
    const assigned = out.items.reduce((s, i) => s + i.units, 0);
    expect(assigned).toBe(out.totalUnits);

    const seen = new Set();
    for (const i of out.items) {
      for (let a = i.fromAyah; a <= i.toAyah; a += 1) seen.add(a);
    }
    expect(seen.size).toBe(out.totalUnits);
  });

  it('وكميةُ الفصل تبقى أربعين صفحةً وإن قُسّمت آيات', () => {
    const out = buildMeetings({ ...base, unitKind: 'ayah' });
    // كسرُ التقريب في كل لقاءٍ لا يتجاوز نصفَ صفحةٍ في المجموع
    expect(Math.abs(out.totalPages - 40)).toBeLessThan(0.5);
  });

  it('ولا يعبر اللقاءُ قفزةَ الجزء وإن كان بالآيات', () => {
    const { items } = buildMeetings({ ...base, unitKind: 'ayah' });
    for (const i of items) {
      if (i.units === 0) continue;
      // آياتُ اللقاء متّصلة — والقفزةُ بين الأجزاء تقطع الاتصال
      expect(i.toAyah - i.fromAyah + 1).toBe(i.units);
    }
  });

  /**
   * **والغيابُ في جدولٍ مقسومٍ بالآيات يُعاد توزيعه بالآيات.**
   *
   * وهذا موضعُ عطبٍ كان: `rebalance` ينتقي من الإعداد أربعةَ حقول
   * فيسقط `unitKind`، فتُقسَم البقيّةُ بالصفحات في جدولٍ مكيالُه الآية
   * — فتُقرأ الكسورُ صفحاتٍ، وتبقى `fromAyah` قديمةً في لقاءٍ أُعيد
   * وسمُه. وهو يقع **في أوّل غيابٍ بعد الإسناد**.
   */
  it('والغيابُ يُعاد توزيعه بالآيات لا بالصفحات', () => {
    const cfg = { ...base, unitKind: 'ayah' };
    const items = buildMeetings(cfg).items;
    for (let n = 0; n < 10; n += 1) items[n].status = 'done';
    items[10].status = 'absent';

    const rest = items.slice(11).reduce((s, i) => s + i.units, 0);
    redistribute(items, cfg);

    const pending = items.filter((i) => i.status === 'pending');
    expect(pending).toHaveLength(39);
    // آياتُ الغائب عادت إلى الوعاء فارتفع نصيبُ الباقين
    expect(pending.reduce((s, i) => s + i.units, 0))
      .toBe(rest + items[10].units);
    // ولا لقاءَ بقي بلا مقرَّر، ولا وسمٌ تخلّف عن مداه
    for (const i of pending) {
      expect(i.units).toBeGreaterThan(0);
      expect(i.toAyah - i.fromAyah + 1).toBe(i.units);
    }
  });

  it('والمنفَّذُ قبله لا تُمسّ آياته', () => {
    const cfg = { ...base, unitKind: 'ayah' };
    const items = buildMeetings(cfg).items;
    for (let n = 0; n < 10; n += 1) items[n].status = 'done';
    items[10].status = 'absent';
    const before = items.slice(0, 11).map((i) => `${i.fromAyah}-${i.toAyah}`);

    redistribute(items, cfg);

    expect(items.slice(0, 11).map((i) => `${i.fromAyah}-${i.toAyah}`))
      .toEqual(before);
  });
});

/**
 * تعديلُ كمية الفصل بعد إسناده (`regenerate`).
 *
 * وكان يحسب آخرَ الصفحات صاعداً دائماً، ولا يكتب عددَها، ويترك تسلسلَ
 * المراجعة مُداراً على كميةٍ مضت.
 */
describe('تعديل الكمية بعد الإسناد', () => {
  const {
    pageSequence,
    cycleSequence,
    cycleVessel
  } = require('../src/utils/planSchedule');

  it('النازلُ ينتهي قبل حيث بدأ لا بعده', () => {
    // من يبدأ في ٥٤٢ وله أربعون صفحةً نازلاً: ٥٤٢…٥٦١ ثم ٥٢٢…٥٤١
    expect(termSpan({
      firstPage: 542, amount: 40, amountUnit: 'page', direction: 'desc'
    })).toEqual({ pages: 40, lastPage: 541 });

    // وصاعداً من الصفحة نفسِها: ٥٨١ — والفرقُ أربعون صفحة في الاتجاه
    expect(termSpan({
      firstPage: 542, amount: 40, amountUnit: 'page', direction: 'asc'
    })).toEqual({ pages: 40, lastPage: 581 });
  });

  it('يُستخرَج الوعاءُ من تسلسلٍ مُدار', () => {
    const v = pageSequence({ firstPage: 582, pages: 43, direction: 'desc' });
    expect(cycleVessel(cycleSequence(v, 50))).toEqual(v);
    // وما لم يُدَر يُردّ كما هو
    expect(cycleVessel(v)).toEqual(v);
    expect(cycleVessel([])).toEqual([]);
    // ووعاءُ صفحةٍ واحدةٍ مُدارٍ صفحةٌ واحدة
    expect(cycleVessel([7, 7, 7])).toEqual([7]);
  });

  it('ويُعاد الدورانُ على الكمية الجديدة لا على القديمة', () => {
    const v = pageSequence({ firstPage: 582, pages: 43, direction: 'desc' });
    const old = cycleSequence(v, 50);
    const fresh = cycleSequence(cycleVessel(old), 90);
    expect(fresh).toHaveLength(90);
    expect(fresh.slice(0, 43)).toEqual(v);
    expect(fresh[43]).toBe(582);
    expect(fresh[86]).toBe(582);
  });
});

/**
 * **ما في الشهادة مادّةٌ لا تكرار** — وهو ما تُبنى عليه ورقةٌ تُسلَّم
 * لأهل الطالب، فلا يجوز أن تقول ضِعفَ ما حفظ.
 *
 * وهذا حسابٌ خالصٌ لا يمسّ قاعدة بيانات، فيُختبر وحده.
 */
describe('قياسُ المادّة لا التكرار', () => {
  const { spanOf, pagesOfSpans } = require('../src/utils/planDistribution');
  const { generateSchedule } = require('../src/utils/planSchedule');

  /** لقاءُ صفحاتٍ كاملة */
  const pageItem = (from, to) => ({
    fromPage: from, toPage: to, newFromPage: from, newToPage: to,
    pages: to - from + 1
  });
  /** ولقاءُ نصفٍ واحد: `half` صفرٌ لأعلى الصفحة وواحدٌ لأسفلها */
  const halfItem = (page, half) => ({
    fromPage: page, toPage: page, newFromPage: page, newToPage: page,
    fromHalf: half, toHalf: half, newFromHalf: half, newToHalf: half,
    pages: 0.5, units: 1
  });

  const measure = (items, opts) =>
    pagesOfSpans(items.map((i) => spanOf(i, opts)));

  it('المكيالُ مكيالُ اللقاء: النصفُ نصفٌ والصفحةُ صفحة', () => {
    expect(measure([halfItem(342, 0)])).toBe(0.5);
    expect(measure([pageItem(342, 342)])).toBe(1);
    // وستةُ أنصافٍ ثلاثُ صفحاتٍ لا ستٌّ — وكان الطرحُ يقولها ستّاً
    expect(measure([
      halfItem(342, 0), halfItem(342, 1), halfItem(343, 0),
      halfItem(343, 1), halfItem(344, 0), halfItem(344, 1)
    ])).toBe(3);
  });

  it('ولا مقرَّرَ فلا مدى — واللقاءُ الفارغُ موسومٌ بموضعه', () => {
    // يقع حين تفيض اللقاءاتُ عن المادّة: طرفاه واحدٌ و`pages` صفر
    expect(spanOf({ fromPage: 5, toPage: 5, pages: 0, units: 0 })).toBeNull();
    expect(measure([{ ...halfItem(5, 0), pages: 0, units: 0 }])).toBe(0);
  });

  /**
   * **وهذا هو العيبُ الذي شكا منه صاحبُ الدار**: عشرون صفحةً رُوجعت
   * ثلاثاً كانت الشهادةُ تقول فيها ستّين.
   */
  it('المراجعةُ ثلاثاً مراجعةُ المادّة نفسِها', () => {
    const thrice = [pageItem(1, 20), pageItem(1, 20), pageItem(1, 20)];
    expect(thrice.reduce((s, i) => s + i.pages, 0)).toBe(60);
    expect(measure(thrice)).toBe(20);
  });

  it('والمتراكمُ في الكتلة يُدمَج ولا يُجمَع', () => {
    // مدى التسميع يشمل ما قبله: ١، ثمّ ١-٢، ثمّ ١-٣
    const cumulative = [pageItem(1, 1), pageItem(1, 2), pageItem(1, 3)];
    expect(measure(cumulative)).toBe(3);
    // وجديدُ كلِّ لقاءٍ ثلاثٌ كذلك — من طريقٍ آخر
    expect(measure([
      { ...pageItem(1, 1), newFromPage: 1, newToPage: 1 },
      { ...pageItem(1, 2), newFromPage: 2, newToPage: 2 },
      { ...pageItem(1, 3), newFromPage: 3, newToPage: 3 }
    ], { newOnly: true })).toBe(3);
  });

  it('والنصفُ والصفحةُ في مقياسٍ واحدٍ يتداخلان', () => {
    // من راجع الصفحةَ كلَّها ثمّ راجع أعلاها فقد راجع صفحةً واحدة
    expect(measure([pageItem(10, 10), halfItem(10, 0)])).toBe(1);
    // ونصفٌ خارجَها يزيد نصفاً
    expect(measure([pageItem(10, 10), halfItem(11, 0)])).toBe(1.5);
  });

  it('والمتلاصقانِ مدىً واحد، والمنفصلانِ مدَيان', () => {
    expect(measure([pageItem(1, 2), pageItem(3, 4)])).toBe(4);
    expect(measure([pageItem(1, 2), pageItem(5, 6)])).toBe(4);
    // ونصفٌ يلي نصفاً عبر حدّ الصفحة: أسفلُ ٣٤٢ ثمّ أعلى ٣٤٣
    expect(measure([halfItem(342, 1), halfItem(343, 0)])).toBe(1);
  });

  it('ولا يُبالى بترتيب الورود', () => {
    const spread = [pageItem(9, 10), pageItem(1, 3), pageItem(2, 5)];
    expect(measure(spread)).toBe(7);
    expect(measure([...spread].reverse())).toBe(7);
  });

  /**
   * **والمقياسان لا يُدمَجان.** الآياتُ لا تُردّ إلى الأنصاف إلّا بكسرٍ
   * يُفسد الدمج، فمن قُسّمت له خطّتان على المادّة نفسِها بمكيالين
   * تُعَدّ له مرّتين — وهو مذكورٌ في `pagesOfSpans` صراحةً كي لا يُقرأ
   * يوماً عيباً مستوراً.
   */
  it('والآياتُ تُقاس بكسر صفحتها', () => {
    const fatiha = {
      fromAyah: 1, toAyah: 7, fromPage: 1, toPage: 1, pages: 1, units: 7
    };
    expect(measure([fatiha])).toBe(1);
    // ونصفُها نصفُ صفحةٍ تقريباً — لا صفحةً تامّةً كما كان الطرحُ يقول
    expect(measure([{ ...fatiha, toAyah: 4, pages: 0.57, units: 4 }]))
      .toBeLessThan(0.7);
  });

  /**
   * وشاهدٌ من المولِّد نفسِه لا من لقاءاتٍ مصنوعةٍ بيدي: ثلاثُ صفحاتٍ
   * بنصفٍ في اللقاء تبقى ثلاثاً وإن كان مجموعُ `pages` عشراً ونصفاً.
   */
  it('وجدولُ المولِّد يُقاس بمادّته', () => {
    const r = generateSchedule({
      unit: 'page', from: 342, to: 344, pagesPerMeeting: 0.5, testsPerPart: 0
    });
    const heap = r.items.reduce((sum, i) => sum + Number(i.pages), 0);
    expect(heap).toBeGreaterThan(3);
    expect(measure(r.items.filter((i) => i.type === 'new'))).toBe(3);
  });
});
