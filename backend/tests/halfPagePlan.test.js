const mongoose = require('mongoose');
const {
  buildMeetings,
  redistribute,
  halfSequence,
  halfId,
  pageOfHalf,
  halfIndexOf
} = require('../src/utils/planDistribution');
const { generateSchedule } = require('../src/utils/planSchedule');
const PlanProgress = require('../src/models/PlanProgress');
const { fullLabel, rangeOf } = require('../src/utils/planLabel');

/**
 * **نصفُ صفحةٍ في اللقاء** — أقلُّ ما يُطلَب من طالب.
 *
 * وكانت أقلُّ خطةٍ صفحةً كاملة، فلا يجد الشيخُ ما يُعطيه المبتدئ. فصار
 * المكيالُ نصفاً: نصفٌ، ثمّ صفحة، ثمّ صفحةٌ ونصف — والصفحةُ تنقسم
 * بأسطرها هي لا بخمسةَ عشرَ مفروضة (انظر `pageLines`).
 */
describe('مُعرِّف نصف الصفحة', () => {
  it('أعلى الصفحة زوجٌ وأسفلُها فرد', () => {
    expect(halfId(342, 0)).toBe(684);
    expect(halfId(342, 1)).toBe(685);
    expect(pageOfHalf(684)).toBe(342);
    expect(pageOfHalf(685)).toBe(342);
    expect(halfIndexOf(684)).toBe(0);
    expect(halfIndexOf(685)).toBe(1);
  });

  /**
   * وعليه يقوم شرطُ الاتّصال الذي يمنع اللقاءَ أن يعبر بين جزأين: هو
   * `+1` لا غير، فيلزم أن يكون نصفا الصفحة متتاليين، وأن يلي أسفلَ
   * صفحةٍ أعلى التي بعدها.
   */
  it('والأنصافُ متّصلةٌ داخل الصفحة وبين الصفحات', () => {
    const seq = halfSequence([342, 343, 344]);
    expect(seq).toEqual([684, 685, 686, 687, 688, 689]);
    for (let i = 1; i < seq.length; i += 1) {
      expect(seq[i]).toBe(seq[i - 1] + 1);
    }
  });

  // والقفزةُ تبقى قفزة: صفحتان متباعدتان لا يصلهما نصف
  it('ولا تتّصل صفحتان متباعدتان', () => {
    const seq = halfSequence([342, 400]);
    expect(seq[2]).not.toBe(seq[1] + 1);
  });
});

describe('توزيع الأنصاف', () => {
  const halves = (items) =>
    items.map((i) => `${i.fromPage}[${i.fromHalf}]→${i.toPage}[${i.toHalf}]`);

  it('نصفٌ لكلّ لقاء: ستّةُ لقاءاتٍ على ثلاث صفحات', () => {
    const r = buildMeetings({
      firstPage: 342, lastPage: 344, meetings: 6, unitKind: 'half'
    });
    expect(r.totalPages).toBe(3);
    expect(r.totalUnits).toBe(6);
    expect(halves(r.items)).toEqual([
      '342[0]→342[0]', '342[1]→342[1]',
      '343[0]→343[0]', '343[1]→343[1]',
      '344[0]→344[0]', '344[1]→344[1]'
    ]);
    for (const item of r.items) expect(item.pages).toBe(0.5);
  });

  it('وصفحةٌ ونصفٌ لكلّ لقاء: أربعةٌ على ستّ صفحات', () => {
    const r = buildMeetings({
      firstPage: 342, lastPage: 347, meetings: 4, unitKind: 'half'
    });
    expect(r.totalPages).toBe(6);
    expect(halves(r.items)).toEqual([
      '342[0]→343[0]', '343[1]→344[1]',
      '345[0]→346[0]', '346[1]→347[1]'
    ]);
    for (const item of r.items) expect(item.pages).toBe(1.5);
  });

  it('وصفحةٌ كاملةٌ نصفان: ثلاثةٌ على ثلاث', () => {
    const r = buildMeetings({
      firstPage: 342, lastPage: 344, meetings: 3, unitKind: 'half'
    });
    expect(halves(r.items)).toEqual([
      '342[0]→342[1]', '343[0]→343[1]', '344[0]→344[1]'
    ]);
    for (const item of r.items) expect(item.pages).toBe(1);
  });

  // ولا يُكسَر ما كان: القسمةُ بالصفحات تبقى كما هي بلا وسمِ أنصاف
  it('والقسمةُ بالصفحات لا تُوسَم بأنصاف', () => {
    const r = buildMeetings({ firstPage: 342, lastPage: 344, meetings: 3 });
    for (const item of r.items) {
      expect(item.fromHalf).toBeUndefined();
      expect(item.pages).toBe(1);
    }
  });
});

describe('إعادةُ التوزيع بالأنصاف', () => {
  const cfg = {
    firstPage: 342, lastPage: 344, meetings: 6, unitKind: 'half'
  };

  it('ما بقي يُقاس بالصفحات لا بالأنصاف', () => {
    const r = buildMeetings(cfg);
    r.items[0].status = 'done';
    // ستّةُ أنصافٍ، غُطّي واحد، فبقي خمسةٌ = صفحتان ونصف
    expect(redistribute(r.items, cfg).pagesLeft).toBe(2.5);
  });

  it('والمنفَّذُ لا يُمسّ', () => {
    const r = buildMeetings(cfg);
    r.items[0].status = 'done';
    redistribute(r.items, cfg);
    expect(r.items[0].fromPage).toBe(342);
    expect(r.items[0].fromHalf).toBe(0);
    expect(r.items[0].toHalf).toBe(0);
  });

  /**
   * والغيابُ لا يُسقط المادّة: يُعاد ما فات على ما بقي من لقاءات — وهي
   * قاعدةُ الدار نفسُها، تعمل بالأنصاف كما عملت بالصفحات.
   */
  it('ولقاءان لثلاث صفحات يأخذ كلٌّ صفحةً ونصفاً', () => {
    const two = { ...cfg, meetings: 2 };
    const r = buildMeetings(two);
    expect(r.items.map((i) => i.pages)).toEqual([1.5, 1.5]);
  });

  it('ولا يُغيَّر شيءٌ إن لم يتعثّر شيء', () => {
    const r = buildMeetings(cfg);
    expect(redistribute(r.items, cfg).changed).toBe(0);
  });
});

describe('وصفُ مقرَّر النصف', () => {
  const first = (cfg) => buildMeetings(cfg).items;

  // «نصف صفحة ٣٤٢ — المؤمنون (الأعلى)» — وهي أوّلُ صفحةٍ في المؤمنين
  it('نصفٌ واحدٌ يُقال نصفاً باسم موضعه', () => {
    const items = first({
      firstPage: 342, lastPage: 344, meetings: 6, unitKind: 'half'
    });
    expect(rangeOf(items[0])).toBe('نصف صفحة 342 (الأعلى)');
    expect(rangeOf(items[1])).toBe('نصف صفحة 342 (الأسفل)');
    expect(fullLabel(items[0])).toBe('نصف صفحة 342 (الأعلى) — المؤمنون');
  });

  // والصفحةُ الكاملةُ لا تُقال نصفين وإن قُسّمت بهما
  it('والنصفان يجتمعان فيُقالان صفحة', () => {
    const items = first({
      firstPage: 342, lastPage: 344, meetings: 3, unitKind: 'half'
    });
    expect(rangeOf(items[0])).toBe('الصفحة 342');
  });

  it('والمدى الذي طرفُه نصفٌ يُسمّى طرفُه', () => {
    const items = first({
      firstPage: 342, lastPage: 347, meetings: 4, unitKind: 'half'
    });
    expect(rangeOf(items[0])).toBe('الصفحات 342-343 (الأعلى)');
    expect(rangeOf(items[1])).toBe('الصفحات 343 (الأسفل)-344');
  });

  it('ولا مقرَّرَ فلا وصف', () => {
    const items = first({
      firstPage: 342, lastPage: 342, meetings: 4, unitKind: 'half'
    });
    const empty = items.filter((i) => !(Number(i.pages) > 0));
    expect(empty.length).toBeGreaterThan(0);
    for (const item of empty) expect(rangeOf(item)).toBe('');
  });

  // ولا يُكسَر وصفُ ما قُسّم بالصفحات
  it('والقسمةُ بالصفحات تبقى على وصفها', () => {
    const items = first({ firstPage: 342, lastPage: 344, meetings: 3 });
    expect(rangeOf(items[0])).toBe('الصفحة 342');
    expect(fullLabel(items[0])).toBe('الصفحة 342 — المؤمنون');
  });
});

/**
 * **والأنصافُ تُحفَظ ولا تُمحى.**
 *
 * وهذا موضعٌ يسقط فيه العملُ كلُّه صامتاً: الجدولُ يُبنى بأنصافه صحيحاً،
 * ثمّ يُحفَظ فتُسقط Mongoose كلَّ حقلٍ ليس في الشكل بلا خطأٍ ولا تحذير.
 * فيُقرأ نصفا الصفحة الواحدة لقاءين متطابقين — «الصفحة ٣٤٢» مرّتين —
 * ويظنّهما الشيخُ تكراراً في جدوله.
 *
 * فيُشهَد هنا على الحفظ نفسِه لا على البناء: يُبنى الجدول، ويُوضَع في
 * النموذج، ويُقرأ منه — بلا قاعدة بيانات، فالمقصودُ الشكلُ لا التخزين.
 */
describe('حفظُ الأنصاف في النموذج', () => {
  const saved = (items) => new PlanProgress({
    student: new mongoose.Types.ObjectId(),
    institute: new mongoose.Types.ObjectId(),
    track: 'memorize',
    items
  }).toObject().items;

  it('جدولُ المدى يخرج بأنصافه كما دخل', () => {
    const built = generateSchedule({
      unit: 'page', from: 342, to: 344, pagesPerMeeting: 0.5, testsPerPart: 0
    });
    const items = saved(built.items);
    expect(items[0].newFromHalf).toBe(0);
    expect(items[0].newToHalf).toBe(0);
    expect(items[1].newFromHalf).toBe(1);
    expect(rangeOf(items[0])).toBe('نصف صفحة 342 (الأعلى)');
    // والنصفان لا يُقرآن لقاءين متطابقين
    expect(rangeOf(items[1])).not.toBe(rangeOf(items[0]));
  });

  it('والجدولُ الكمّيُّ مثلُه', () => {
    const built = buildMeetings({
      firstPage: 342, lastPage: 344, meetings: 6, unitKind: 'half'
    });
    const items = saved(built.items);
    expect(items.map((i) => `${i.fromPage}[${i.fromHalf}${i.toHalf}]`)).toEqual([
      '342[00]', '342[11]', '343[00]', '343[11]', '344[00]', '344[11]'
    ]);
    expect(rangeOf(items[5])).toBe('نصف صفحة 344 (الأسفل)');
  });

  // وما لم يُقسَم بأنصافٍ لا يُوسَم بها: `null` لا صفر
  it('والقسمةُ بالصفحات تبقى بلا وسم', () => {
    const built = buildMeetings({ firstPage: 342, lastPage: 344, meetings: 3 });
    const items = saved(built.items);
    for (const item of items) {
      expect(item.fromHalf).toBeNull();
      expect(rangeOf(item)).toBe(`الصفحة ${item.fromPage}`);
    }
  });
});
