const {
  monthOrd, fromOrd, isValidMonth, daysInMonth,
  dueCutoff, monthsBetween, monthState, todayOf
} = require('../src/utils/feePeriod');

/**
 * **حسابُ شهور الرسوم** — خالصاً بلا قاعدةٍ ولا ساعةِ خادم.
 *
 * رسومُ الدار شهرية، ومن مضى يومُ استحقاقِ شهرِه ولم يُتِمَّ دفعَه فهو
 * متأخّر. وثلاثةُ مواضعَ يَزِلّ فيها الحساب: الشهرُ ليس ثلاثين يوماً،
 * ويومُ الاستحقاقِ قد لا يقع في الشهر، والمدفوعُ بعضاً ليس مدفوعاً.
 */

describe('عدُّ الشهور', () => {
  it('الشهرُ رقمٌ واحدٌ يُقارَن ويُطرَح', () => {
    expect(monthOrd(2026, 1) + 1).toBe(monthOrd(2026, 2));
    // وكانون الأوّل يليه كانون الثاني من السنة التي بعدها
    expect(monthOrd(2026, 12) + 1).toBe(monthOrd(2027, 1));
  });

  it('والعكسُ يردّ ما أُخذ', () => {
    for (const [y, m] of [[2026, 1], [2026, 12], [2030, 7]]) {
      expect(fromOrd(monthOrd(y, m))).toEqual({ year: y, month: m });
    }
  });

  it('وشهرٌ لا يصحّ يُردّ', () => {
    expect(isValidMonth(2026, 0)).toBe(false);
    expect(isValidMonth(2026, 13)).toBe(false);
    expect(isValidMonth(1999, 5)).toBe(false);
    expect(isValidMonth(2026, 1.5)).toBe(false);
    expect(isValidMonth('كلام', 5)).toBe(false);
    expect(isValidMonth(2026, 5)).toBe(true);
  });
});

describe('أيامُ الشهر — وشباطُ الكبيس', () => {
  it('تُعَدّ على وجهها', () => {
    expect(daysInMonth(2026, 1)).toBe(31);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 2)).toBe(28);
    // ٢٠٢٨ كبيسة
    expect(daysInMonth(2028, 2)).toBe(29);
  });
});

describe('يومُ الاستحقاق', () => {
  it('حدُّه أوّلُ اليوم الذي بعده — فما دام يومُه قائماً فليس متأخّراً', () => {
    const cut = dueCutoff(2026, 3, 5);
    expect(cut.toISOString()).toBe('2026-03-06T00:00:00.000Z');
  });

  it('**ويُقصَر على آخر الشهر فيما لا يبلغه**', () => {
    // دارٌ استحقاقُها في الثلاثين، وشباطُ لا ثلاثين فيه.
    // ولو انزلق التاريخُ إلى آذار لَما صار شباطُ متأخّراً
    // **حتى ينقضي الذي بعده**
    const cut = dueCutoff(2026, 2, 30);
    expect(cut.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(cut.getTime()).toBeLessThan(dueCutoff(2026, 3, 1).getTime());
  });

  it('ويومٌ فاسدٌ يُقرأ الأوّلَ لا صفراً', () => {
    expect(dueCutoff(2026, 3, 0).toISOString()).toBe('2026-03-02T00:00:00.000Z');
    expect(dueCutoff(2026, 3, 'كلام').toISOString())
      .toBe('2026-03-02T00:00:00.000Z');
  });
});

describe('شهورُ المدى', () => {
  it('من شهرِ البداية إلى شهرِ النهاية شاملةً', () => {
    const out = monthsBetween('2026-01-15', '2026-04-02');
    expect(out).toEqual([
      { year: 2026, month: 1 }, { year: 2026, month: 2 },
      { year: 2026, month: 3 }, { year: 2026, month: 4 }
    ]);
  });

  it('وشهرٌ واحدٌ حين يقعان فيه', () => {
    expect(monthsBetween('2026-03-01', '2026-03-28'))
      .toEqual([{ year: 2026, month: 3 }]);
  });

  it('ومدىً مقلوبٌ يُردّ فارغاً', () => {
    expect(monthsBetween('2026-05-01', '2026-02-01')).toEqual([]);
  });

  it('وتاريخٌ فاسدٌ يُردّ فارغاً', () => {
    expect(monthsBetween('كلام', '2026-02-01')).toEqual([]);
  });

  it('**ونهايةٌ لا تُعقَل تُقصَر على خمس سنوات**', () => {
    // سهوُ إصبعٍ في حقل تاريخ كان يُولّد مئةَ ألفِ شهرٍ تُحسَب لكلّ طالب
    const out = monthsBetween('2026-01-01', '9999-12-31');
    expect(out.length).toBe(60);
  });
});

describe('حالُ الشهر', () => {
  const cutoff = dueCutoff(2026, 3, 5);
  const before = new Date('2026-03-03T10:00:00Z');
  const after = new Date('2026-03-20T10:00:00Z');

  it('المعفى حالُه «معفى» لا «مدفوع»', () => {
    // وخلطُهما يرفع المحصَّلَ بما لم يُقبَض
    const s = monthState({ due: 0, paid: 0, cutoff, now: after });
    expect(s.state).toBe('exempt');
    expect(s.remaining).toBe(0);
  });

  it('ومن أتمَّ رسمَه مدفوع', () => {
    expect(monthState({ due: 100, paid: 100, cutoff, now: after }).state)
      .toBe('paid');
  });

  it('ومن زاد مدفوعٌ ولا يُردّ باقياً سالباً', () => {
    const s = monthState({ due: 100, paid: 150, cutoff, now: after });
    expect(s.state).toBe('paid');
    expect(s.remaining).toBe(0);
  });

  it('ومن لم يدفع ويومُه باقٍ: مستحقٌّ لا متأخّر', () => {
    const s = monthState({ due: 100, paid: 0, cutoff, now: before });
    expect(s.state).toBe('due');
    expect(s.remaining).toBe(100);
  });

  it('ومن دفع بعضَه ويومُه باقٍ: جزئيّ', () => {
    const s = monthState({ due: 100, paid: 40, cutoff, now: before });
    expect(s.state).toBe('partial');
    expect(s.remaining).toBe(60);
  });

  it('**ومن مضى يومُه ولم يُتِمّ: متأخّر — ولو دفع بعضَه**', () => {
    // ولو قيل «جزئيّ» لَسقط من قائمة من يُذكَّر
    const s = monthState({ due: 100, paid: 40, cutoff, now: after });
    expect(s.state).toBe('late');
    expect(s.remaining).toBe(60);
  });

  it('ومن أتمَّه قبل أن يمضي يومُه فليس متأخّراً وإن مضى', () => {
    expect(monthState({ due: 100, paid: 100, cutoff, now: after }).state)
      .toBe('paid');
  });

  it('وفي يوم الاستحقاق نفسِه ليس متأخّراً', () => {
    const onDay = new Date('2026-03-05T23:00:00Z');
    expect(monthState({ due: 100, paid: 0, cutoff, now: onDay }).state)
      .toBe('due');
  });

  it('والباقي يُقرَّب إلى منزلتين — فلا «٥٩٫٩٩٩٩٩٩٩»', () => {
    const s = monthState({ due: 100.1, paid: 40.2, cutoff, now: before });
    expect(s.remaining).toBe(59.9);
  });
});

describe('يومُ الدار', () => {
  it('يُبنى منتصفَ ليلٍ بـUTC ليستويَ مع حدِّ الاستحقاق', () => {
    expect(todayOf('2026-03-20').toISOString()).toBe('2026-03-20T00:00:00.000Z');
  });

  it('**وتاريخٌ لا يُقرأ لا يُتَّهم به أحد**', () => {
    // فالمجهولُ يُقرأ «لم يمضِ»: لا يُعَدّ متأخّراً لتعذُّرِ قراءة تاريخ
    const bad = todayOf('كلام');
    expect(Number.isNaN(bad.getTime())).toBe(true);
    const s = monthState({
      due: 100, paid: 0, cutoff: dueCutoff(2026, 3, 5), now: bad
    });
    expect(s.state).toBe('due');
  });

  it('وصيغةٌ ناقصةٌ تُردّ كذلك', () => {
    for (const bad of ['2026-3-5', '', null, '2026/03/05']) {
      expect(Number.isNaN(todayOf(bad).getTime())).toBe(true);
    }
  });
});
