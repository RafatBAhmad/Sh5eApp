jest.mock('../src/models/PlanProgress', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/Group', () => ({ find: jest.fn(), findById: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const PlanProgress = require('../src/models/PlanProgress');
const { updateItem } = require('../src/controllers/planProgressController');

/**
 * **ما حفظه الطالبُ فعلاً — وقد يكون أقلَّ من مقرَّره.**
 *
 * شكا شيخٌ أنّ طالبَه قُرِّرت له صفحةٌ فحفظ نصفَها، فلم يجد باباً
 * يقوله: الحقلان «من صفحة» و«إلى صفحة» صحيحان لا كسرَ فيهما. فإمّا أن
 * يُتمَّه على صفحةٍ كاملةٍ — **فيضيع النقصُ وتسبق الخطةُ صاحبَها**،
 * وهي الشكوى الأولى بعينها — أو يَدَعه معلَّقاً.
 *
 * وحسابُ إعادة التوزيع كان جاهزاً، والناقصُ بابُ الإدخال وحدَه.
 */
const TERM = {
  mode: 'quantity', firstPage: 1, lastPage: 4, pages: 4, direction: 'asc'
};

/** لقاءٌ مقرَّرُه صفحةٌ واحدة */
const meeting = (index, page) => ({
  index,
  type: 'new',
  fromPage: page,
  toPage: page,
  pages: 1,
  units: 1,
  newFromPage: page,
  newToPage: page,
  fromHalf: null,
  toHalf: null,
  newFromHalf: null,
  newToHalf: null,
  status: 'pending',
  score: null,
  note: '',
  toObject() {
    return { ...this };
  }
});

/** جدولُ أربعةِ لقاءاتٍ على أربع صفحات */
const schedule = (config = TERM) => {
  const items = [1, 2, 3, 4].map((i) => meeting(i, i));
  return {
    _id: 'p1',
    institute: 'i1',
    config: { ...config },
    items,
    markModified: jest.fn(),
    save: jest.fn(() => Promise.resolve()),
    pace: () => null
  };
};

const call = async (progress, index, body) => {
  PlanProgress.findOne.mockReturnValue(Promise.resolve(progress));
  let status = 200;
  let out = null;
  const res = {
    status(c) { status = c; return this; },
    json(p) { out = p; return this; }
  };
  await updateItem({
    params: { id: 'p1', index: String(index) },
    body,
    user: { institute: 'i1', _id: 'u1', role: 'admin' }
  }, res);
  return { status, body: out };
};

const at = (p, i) => p.items.find((x) => x.index === i);

describe('تسجيلُ ما نُفِّذ من المقرَّر', () => {
  beforeEach(() => jest.clearAllMocks());

  /**
   * **وهذا هو المطلوب**: يُقبَل النصف، ويُرحَّل الباقي إلى ما بعده —
   * **ولا يُعاد على الطالب ما حفظ**: اللقاءُ الذي يليه يبدأ من أسفل
   * الصفحة لا من أعلاها.
   */
  test('**فنصفُ صفحةٍ يُقبَل، ويُرحَّل نصفُها إلى اللقاء الذي يليه**', async () => {
    const p = schedule();
    const { status } = await call(p, 1, { donePages: 0.5, score: 100 });

    expect(status).toBe(200);

    const one = at(p, 1);
    expect(one.pages).toBe(0.5);
    expect(one.status).toBe('done');
    expect(one.score).toBe(100);
    // وقف عند أعلى الصفحة الأولى
    expect([one.fromPage, one.fromHalf]).toEqual([1, 0]);
    expect([one.toPage, one.toHalf]).toEqual([1, 0]);

    // **واللقاءُ الثاني يبدأ من أسفلها** — فلا يُعيد ما حفظ
    const two = at(p, 2);
    expect([two.fromPage, two.fromHalf]).toEqual([1, 1]);
    expect(two.pages).toBe(1.5);

    expect(p.save).toHaveBeenCalled();
  });

  /**
   * **ومكيالُ الجدول يصير نصفاً ويبقى.**
   *
   * فلو بقي صفحةً لَقُرئ النصفُ صفراً في حساب التغطية — فأُعيدت على
   * الطالب صفحةٌ حفظ نصفَها، ولا يُرى ذلك خطأً.
   */
  test('**ويصير مكيالُ الجدول نصفاً، وسماً لا اشتقاقاً**', async () => {
    const p = schedule();
    await call(p, 1, { donePages: 0.5 });

    expect(p.config.unitKind).toBe('half');
    expect(p.config.halfStep).toBe(true);
    // و`config` حقلٌ حرّ في mongoose، فلا يُحفَظ ما لم يُعلَّم
    expect(p.markModified).toHaveBeenCalledWith('config');
  });

  test('وصفحةٌ كاملةٌ لا تُبدّل المكيال', async () => {
    const p = schedule();
    await call(p, 1, { donePages: 1 });

    expect(at(p, 1).pages).toBe(1);
    expect([at(p, 1).toPage, at(p, 1).toHalf]).toEqual([1, 1]);
    expect(p.config.halfStep).toBeUndefined();
    expect(p.config.unitKind).toBeUndefined();
  });

  /**
   * **وصفرٌ مقبول**: حضر ولم يُسمِّع شيئاً، فتعود مادّتُه كلُّها —
   * وهو غيرُ الغياب، إذ حضر
   */
  test('وصفرٌ يُقبَل، فتعود مادّتُه كلُّها', async () => {
    const p = schedule();
    const { status } = await call(p, 1, { donePages: 0 });

    expect(status).toBe(200);
    expect(at(p, 1).pages).toBe(0);
    expect(at(p, 1).status).toBe('done');
    // ومادّتُه عادت: اللقاءُ الثاني يبدأ من الصفحة الأولى
    expect(at(p, 2).fromPage).toBe(1);
  });

  describe('وما لا يُقبَل', () => {
    test('**فما ليس نصفاً ولا صفحةً يُرَدّ**', async () => {
      for (const bad of [0.3, 0.75, 1.1, 'نصف', NaN, -1]) {
        const p = schedule();
        const { status, body } = await call(p, 1, { donePages: bad });
        expect(status).toBe(400);
        expect(body.message).toContain('أنصافاً');
        expect(p.save).not.toHaveBeenCalled();
      }
    });

    /**
     * **وأكثرُ من المقرَّر بابُه تحريرُ المدى** — وهو قائم. وهذا
     * الحقلُ لِما نُفِّذ **من** مقرَّره، فلو قَبِل الزيادةَ لَكان حقلين
     * في حقل
     */
    test('وأكثرُ من المقرَّر يُرَدّ ويُقال بابُه', async () => {
      const p = schedule();
      const { status, body } = await call(p, 1, { donePages: 2 });
      expect(status).toBe(400);
      expect(body.message).toContain('حرِّر المدى');
    });
  });

  /**
   * **ومن وقف في منتصف صفحةٍ ثمّ سمّع، بدأ من حيث وقف.**
   *
   * فاللقاءُ الثاني صار يبدأ من أسفل الصفحة الأولى. فإن حفظ منه نصفاً
   * وقف عند أعلى الصفحة الثانية — لا عند أسفل الأولى ولا عند الثانية
   * كاملةً.
   */
  test('**والنصفُ يُحسَب من موضع وقوفه لا من أوّل الصفحة**', async () => {
    const p = schedule();
    await call(p, 1, { donePages: 0.5 });
    // اللقاءُ الثاني: من أسفل ١ إلى أسفل ٢ (صفحةٌ ونصف)
    expect([at(p, 2).fromPage, at(p, 2).fromHalf]).toEqual([1, 1]);

    await call(p, 2, { donePages: 0.5 });
    const two = at(p, 2);
    expect(two.pages).toBe(0.5);
    // حفظ أسفلَ الأولى وحدَه
    expect([two.fromPage, two.fromHalf]).toEqual([1, 1]);
    expect([two.toPage, two.toHalf]).toEqual([1, 1]);
    // واللقاءُ الثالث يبدأ من أعلى الثانية
    expect([at(p, 3).fromPage, at(p, 3).fromHalf]).toEqual([2, 0]);
  });
});

const { regenerate } = require('../src/controllers/planProgressController');

/**
 * **والوسمُ يبقى بعد كلّ تعديل** — وهذا موضعُ العطب لو سقط.
 *
 * فـ`regenerate` تُعيد اشتقاقَ المكيال من الكمية وعدد اللقاءات، وذلك
 * حكمٌ في القسمة ابتداءً لا يعلم أنّ طالباً وقف في منتصف صفحة. فلولا
 * الوسمُ لَعاد الجدولُ صفحاتٍ في أوّل تعديلٍ بعده — **فقُرئ نصفُ
 * الطالب صفراً وأُعيدت عليه صفحةٌ حفظ نصفَها**، ولا يُرى ذلك خطأً.
 */
describe('وثباتُ المكيال بعد التعديل', () => {
  const callRegen = async (progress, body) => {
    PlanProgress.findOne.mockReturnValue(Promise.resolve(progress));
    let status = 200;
    let out = null;
    const res = {
      status(c) { status = c; return this; },
      json(p) { out = p; return this; }
    };
    await regenerate({
      params: { id: 'p1' },
      body,
      user: { institute: 'i1', _id: 'u1', role: 'admin' }
    }, res);
    return { status, body: out };
  };

  test('**فجدولٌ سُجّل فيه نصفٌ لا يعود مكيالُه صفحة**', async () => {
    const p = schedule();
    await call(p, 1, { donePages: 0.5 });
    expect(p.config.unitKind).toBe('half');

    // تعديلٌ لا يمسّ النصفَ بشيء — رفعُ عدد اللقاءات
    const { status } = await callRegen(p, { meetings: 5 });

    expect(status).toBe(200);
    expect(p.config.unitKind).toBe('half');
    expect(p.config.halfStep).toBe(true);
    // ويبقى ما حُفظ على حاله: نصفُ الصفحة الأولى
    expect(at(p, 1).pages).toBe(0.5);
    expect([at(p, 2).fromPage, at(p, 2).fromHalf]).toEqual([1, 1]);
  });

  test('وجدولٌ لم يُسجَّل فيه نصفٌ يبقى على اشتقاقه', async () => {
    const p = schedule();
    await call(p, 1, { donePages: 1 });
    await callRegen(p, { meetings: 5 });

    expect(p.config.halfStep).toBeUndefined();
    expect(p.config.unitKind).toBeUndefined();
  });
});

/**
 * **وتحريرُ المدى بالأنصاف** — فمقرَّرٌ يبدأ من أسفل صفحةٍ أو ينتهي
 * عند أعلاها أمرٌ قائمٌ في الجداول المقسومة أنصافاً، وكان التحريرُ
 * يمحو الأنصافَ ويُعيد الصفحةَ كاملةً — فيُرفَع المقرَّرُ على صاحبه
 * بنصفٍ لم يُرِده الشيخ.
 */
describe('تحريرُ المدى بالأنصاف', () => {
  test('**فيُكتَب المقرَّرُ نصفاً، ويُقرأ نصفاً**', async () => {
    const p = schedule();
    const { status } = await call(p, 1, {
      fromPage: 1, toPage: 1, fromHalf: 0, toHalf: 0
    });

    expect(status).toBe(200);
    const one = at(p, 1);
    expect(one.pages).toBe(0.5);
    expect([one.fromHalf, one.toHalf]).toEqual([0, 0]);
    expect(p.config.unitKind).toBe('half');
  });

  test('ومدىً بنصفين كاملين صفحةٌ تامّة، فلا يُبدَّل المكيال', async () => {
    const p = schedule();
    await call(p, 1, { fromPage: 1, toPage: 1, fromHalf: 0, toHalf: 1 });

    expect(at(p, 1).pages).toBe(1);
    expect(p.config.halfStep).toBeUndefined();
  });

  /**
   * **والعلامةُ تُقبَل مع المدى في طلبٍ واحد** — ولولا ذلك لَأُسقِطت
   * صامتةً: الشيخُ يُحرِّر المقرَّرَ ويضع العلامةَ معاً
   */
  test('**والعلامةُ لا تُسقَط إن أُرسلت مع المدى**', async () => {
    const p = schedule();
    await call(p, 1, {
      fromPage: 1, toPage: 1, fromHalf: 0, toHalf: 0, score: 95, note: 'جيّد'
    });

    expect(at(p, 1).score).toBe(95);
    expect(at(p, 1).status).toBe('done');
    expect(at(p, 1).note).toBe('جيّد');
    expect(at(p, 1).pages).toBe(0.5);
  });

  test('وموضعٌ ليس أعلى ولا أسفل يُرَدّ', async () => {
    const p = schedule();
    const { status, body } = await call(p, 1, {
      fromPage: 1, toPage: 1, fromHalf: 5, toHalf: 0
    });
    expect(status).toBe(400);
    expect(body.message).toContain('أعلى الصفحة');
  });

  test('ونهايةٌ قبل البداية بالأنصاف تُرَدّ', async () => {
    const p = schedule();
    const { status } = await call(p, 1, {
      fromPage: 1, toPage: 1, fromHalf: 1, toHalf: 0
    });
    expect(status).toBe(400);
  });
});
