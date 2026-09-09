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
      // ولا فرقَ بين `null` و`undefined` هنا: كلاهما «لا وسمَ»، والحكمُ
      // في الوصف لا في شكل الحقل
      expect(item.fromHalf == null).toBe(true);
      expect(item.toHalf == null).toBe(true);
      expect(rangeOf(item)).toBe(`الصفحة ${item.fromPage}`);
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

/**
 * **ولا يجتمع على لقاءٍ وسمان.**
 *
 * المكاييلُ الثلاثة تتبادل على الجدول الواحد: `unitKind` يُشتقّ في كلّ
 * إعادة توليدٍ من الكمية وعدد اللقاءات، فخطةٌ بالأنصاف تعود صفحاتٍ إن
 * قلّت لقاءاتُها وتعود أنصافاً إن كثرت. وكان كلُّ واسمٍ يكتب وسمَه ولا
 * يمحو وسمَ غيره، فيبقى على اللقاء وسمُ مكيالٍ لم يعد له.
 *
 * والوصفُ يُقرأ من الوسم لا من `unitKind` — في الخادم وفي الهاتف سواءً —
 * فيُقال «الصفحات ٣٤٢ (الأسفل)-٣٤٥» لمدىً صار صفحاتٍ كاملة.
 */
describe('تبادلُ المكاييل على الجدول', () => {
  // والمكيالُ يُشتقّ لا يُكتب: `regenerate` يمحو `unitKind` حين تكفي
  // الصفحات ويكتبه حين تفيض اللقاءات — فهكذا يُصاغ الطرفان هنا
  const half = { firstPage: 342, lastPage: 346, meetings: 8, unitKind: 'half' };
  const page = { firstPage: 342, lastPage: 346, meetings: 3 };

  it('من الأنصاف إلى الصفحات: يُمحى وسمُ النصف', () => {
    const r = buildMeetings(half);
    expect(r.items[0].fromHalf).toBe(0);

    // ثمّ تقلّ اللقاءاتُ عن الصفحات فيعود المكيالُ صفحةً
    redistribute(r.items, page);
    for (const item of r.items) {
      expect(item.fromHalf == null).toBe(true);
      expect(item.toHalf == null).toBe(true);
      // ولا يبقى في الوصف أثرُ نصف
      expect(rangeOf(item)).not.toContain('نصف');
      expect(rangeOf(item)).not.toContain('الأعلى');
      expect(rangeOf(item)).not.toContain('الأسفل');
    }
  });

  it('ومن الصفحات إلى الأنصاف: يُوسَم ما لم يكن موسوماً', () => {
    const r = buildMeetings(page);
    for (const item of r.items) expect(item.fromHalf == null).toBe(true);

    // ثمّ تكثر اللقاءاتُ فتُقسَم الصفحةُ نصفين
    const many = { ...half, meetings: r.items.length };
    redistribute(r.items, many);
    for (const item of r.items) {
      expect(item.fromHalf == null).toBe(false);
      expect(item.toHalf == null).toBe(false);
    }
  });

  /**
   * **والمنفَّذُ بمكيالٍ قديم يبقى على مكياله ويُحسَب بما فيه.**
   *
   * فالمنفَّذُ لا يُمسّ، والجدولُ من حوله يتحوّل: لقاءُ صفحةٍ نُفِّذ ثمّ
   * صار الجدولُ أنصافاً — فيبقى صفحةً بلا وسمِ نصف، ويُعَدّ في المغطّى
   * صفحةً لا نصفاً، ويُطرَح من الوعاء بقدره.
   *
   * **وأمانةً**: هذا الاختبار يشهد على ما يُقرأ، لا على `unitsOf` بعينه.
   * فقد أعدتُ `unitsOf` إلى ما كانت عليه (تقرأ `units` المحفوظ) وجرّبتُ
   * ثلاثَ صياغات — منها وعاءُ مراجعةٍ دائرٌ تتكرّر فيه الصفحة، وهو
   * الموضعُ الذي يُفترض أن ينزاح فيه `startOrd` — فما اختلف الجوابُ في
   * واحدةٍ منها: `covered` يُبنى على `coverOf` (مدى اللقاء نفسِه) لا
   * على `unitsOf`، وأثرُ الأخير محصورٌ في ترجيح أقرب ظهورٍ لصفحةٍ
   * مكرّرة. فقراءةُ `pages` بدل `units` تحصينٌ يرفع اعتماداً على حقلٍ
   * يتبدّل مكيالُه، لا إصلاحُ عطبٍ ظاهر — ولم أدّعِ له اختباراً.
   */
  it('والمنفَّذُ بالصفحات يُقرأ صحيحاً بعد التحوّل إلى الأنصاف', () => {
    const r = buildMeetings(page);
    // لقاءُ صفحةٍ نُفِّذ، فحُفظ فيه `units` بمكيال الصفحات
    r.items[0].status = 'done';
    const donePages = Number(r.items[0].pages);
    expect(Number(r.items[0].units)).toBe(donePages);

    const many = { ...half, meetings: r.items.length };
    const out = redistribute(r.items, many);

    // والمغطّى صفحةٌ لا نصف: ما نُفِّذ يُقاس بما فيه لا بعدده
    expect(out.covered).toBe(341 + donePages);
    // وما بقي: خمسُ صفحاتٍ من ٣٤٢ إلى ٣٤٦ ناقصَ المنفَّذ
    expect(out.pagesLeft).toBe(5 - donePages);
    // والمنفَّذُ لا يُمسّ فيبقى بلا وسمِ نصف
    expect(r.items[0].fromHalf == null).toBe(true);
  });

  // والآيةُ كذلك: لا تجتمع مع النصف على لقاءٍ واحد
  it('ولا يجتمع وسمُ الآية ووسمُ النصف', () => {
    const ayah = { firstPage: 342, lastPage: 346, meetings: 40, unitKind: 'ayah' };
    const r = buildMeetings(ayah);
    expect(r.items[0].fromAyah).toBeTruthy();

    redistribute(r.items, half);
    for (const item of r.items) {
      expect(item.fromAyah == null).toBe(true);
      expect(item.toAyah == null).toBe(true);
    }

    redistribute(r.items, ayah);
    for (const item of r.items) expect(item.fromHalf == null).toBe(true);
  });
});

/**
 * **والسرعةُ اللازمة تُقاس بمكيال اللقاء لا بطرح طرفيه.**
 *
 * `pace()` كانت تحسب ما بقي بطرح الطرفين `إلى − من + ١`، وهو صادقٌ في
 * القسمة بالصفحات وحدَها. فلقاءُ نصفٍ طرفاه صفحةٌ واحدة فيُحسَب صفحةً
 * كاملة — ضِعفَ ما فيه.
 *
 * وليس رقماً يُقرأ ويُنسى: عليه تُبنى «السرعةُ اللازمة»، وبها يُوسَم
 * الطالبُ متأخّراً في شاشة الجدول. فمن هو على قدر خطته تماماً — نصفُ
 * صفحةٍ في اللقاء — كان يُقال له إنّ اللازم صفحةٌ فيُوسَم متأخّراً أبداً،
 * ولا يبلغ خطتَه ولو أتمّها.
 */
describe('السرعةُ اللازمة بالأنصاف', () => {
  const paceOf = (items) => new PlanProgress({
    student: new mongoose.Types.ObjectId(),
    institute: new mongoose.Types.ObjectId(),
    track: 'memorize',
    items
  }).pace();

  it('ستّةُ أنصافٍ ثلاثُ صفحاتٍ لا ستّ', () => {
    const r = buildMeetings({
      firstPage: 342, lastPage: 344, meetings: 6, unitKind: 'half'
    });
    const p = paceOf(r.items);
    expect(p.pagesLeft).toBe(3);
    // ومن خطتُه نصفٌ في اللقاء فاللازمُ نصف — فلا يُوسَم متأخّراً
    expect(p.requiredPerMeeting).toBe(0.5);
  });

  it('وصفحةٌ ونصفٌ في اللقاء تُقرأ صفحةً ونصفاً', () => {
    const r = buildMeetings({
      firstPage: 342, lastPage: 347, meetings: 4, unitKind: 'half'
    });
    const p = paceOf(r.items);
    expect(p.pagesLeft).toBe(6);
    expect(p.requiredPerMeeting).toBe(1.5);
  });

  // ولا يُكسَر ما كان: القسمةُ بالصفحات على حسابها الأوّل
  it('والقسمةُ بالصفحات لا يتغيّر حسابُها', () => {
    const r = buildMeetings({ firstPage: 342, lastPage: 344, meetings: 3 });
    const p = paceOf(r.items);
    expect(p.pagesLeft).toBe(3);
    expect(p.requiredPerMeeting).toBe(1);
  });

  /**
   * **واللقاءُ الفارغ لا يُعَدّ صفحةً ولا نصفاً.**
   *
   * يقع حين تفيض اللقاءاتُ عن المادّة، ويُوسَم بموضعه كي لا يلتبس بما
   * بعده — فطرفاه صفحةٌ واحدةٌ ونصفٌ واحد، وهو بعينه ترميزُ لقاءٍ له
   * نصفٌ حقيقيّ. فلا يفترقان بالطرفين، إنّما بأنّ الفارغ لا شيءَ فيه.
   *
   * وكان يُحسَب له نصفُ صفحة، فيُقال للطالب إنّ عليه أكثرَ ممّا عليه
   * وهو مُتِمٌّ خطتَه مبكراً — وهي العلّةُ التي وُضع هذا الحسابُ لرفعها.
   */
  it('واللقاءُ الفارغ لا يُعَدّ نصفاً', () => {
    // ثمانيةُ لقاءاتٍ على ثلاث صفحات: ستّةُ أنصافٍ ولقاءان فارغان
    const r = buildMeetings({
      firstPage: 342, lastPage: 344, meetings: 8, unitKind: 'half'
    });
    const empty = r.items.filter((i) => !(Number(i.pages) > 0));
    expect(empty.length).toBe(2);
    // والفارغُ موسومٌ بنصفٍ كالمملوء — فلا يُفرَّق بينهما بالطرفين
    for (const item of empty) expect(item.fromHalf == null).toBe(false);

    expect(paceOf(r.items).pagesLeft).toBe(3);
  });

  /**
   * وهي أقدمُ من الأنصاف: القسمةُ بالصفحات كانت تعدّ للفارغ **صفحةً
   * كاملة**، فثلاثُ صفحاتٍ على ستّة لقاءاتٍ تُقرأ ستَّ صفحات — ضِعفَ ما
   * على الطالب وهو مُتِمٌّ خطته.
   */
  it('ولا صفحةً كاملةً في القسمة بالصفحات', () => {
    const r = buildMeetings({ firstPage: 342, lastPage: 344, meetings: 6 });
    expect(r.items.filter((i) => !(Number(i.pages) > 0)).length).toBe(3);
    expect(paceOf(r.items).pagesLeft).toBe(3);
  });

  /**
   * **و`pages` لا يُؤخَذ في الجدول المدَويّ**: هو فيه مجموعٌ متراكم —
   * يُسمّع اللقاءُ ما قبله معه — لا نصيبُ اللقاء وحدَه. فلو جُمع لَبلغ
   * عشرَ صفحاتٍ ونصفاً في ثلاث صفحات.
   */
  it('والجدولُ المدَويّ يُقاس بجديده لا بمتراكمه', () => {
    const r = generateSchedule({
      unit: 'page', from: 342, to: 344, pagesPerMeeting: 0.5, testsPerPart: 0
    });
    const heap = r.items.reduce((sum, i) => sum + Number(i.pages), 0);
    expect(heap).toBeGreaterThan(3);
    expect(paceOf(r.items).pagesLeft).toBe(3);
  });

  /**
   * **والقسمةُ بالآيات كذلك — وهي أقدمُ من الأنصاف.**
   *
   * لقاءُ ستِّ آياتٍ في صفحةٍ طرفاه صفحةٌ واحدة، فكان يُحسَب صفحةً
   * تامّة: أربعون لقاءً على ثلاث صفحاتٍ تُقرأ أربعين صفحة — ثلاثةَ عشرَ
   * ضِعفاً. فيُوسَم الطالبُ متأخّراً وهو على قدر خطته.
   *
   * وكسرُ الصفحة محفوظٌ في `pages` (ما تساويه آياتُه)، فيُؤخَذ منه —
   * ويبقى فيه كسرٌ من التقريب (`pagesOfAyahs` تُقرّب كلَّ لقاءٍ إلى
   * منزلتين) فلا يُطلَب منه أن يستوي على الصحيح.
   */
  it('والقسمةُ بالآيات تُقاس بكسر الصفحة لا بطرح طرفيها', () => {
    const r = buildMeetings({
      firstPage: 342, lastPage: 344, pages: 3, meetings: 40, unitKind: 'ayah'
    });
    const p = paceOf(r.items);
    // ثلاثُ صفحاتٍ لا أربعون — وما زاد فمن تقريب الكسور
    expect(p.pagesLeft).toBeGreaterThan(2.9);
    expect(p.pagesLeft).toBeLessThan(3.2);
    // واللازمُ في اللقاء كسرٌ صغير لا صفحةٌ كاملة
    expect(p.requiredPerMeeting).toBeLessThan(0.2);
  });

  // والمنفَّذُ يخرج من الحساب: ما بقي هو المقصود
  it('وما نُفِّذ لا يُعَدّ فيما بقي', () => {
    const r = buildMeetings({
      firstPage: 342, lastPage: 344, meetings: 6, unitKind: 'half'
    });
    r.items[0].status = 'done';
    r.items[1].status = 'done';
    expect(paceOf(r.items).pagesLeft).toBe(2);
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
