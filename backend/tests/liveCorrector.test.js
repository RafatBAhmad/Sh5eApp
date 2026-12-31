const { createCorrector } = require('../src/utils/liveCorrector');

const FATIHA = 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم';
const FIVE = `${FATIHA} مالك يوم الدين إياك نعبد وإياك نستعين`;

describe('المُقرئ الذي يقاطع', () => {
  test('التلاوةُ الصحيحةُ لا يُقاطَع صاحبُها', () => {
    const c = createCorrector(FATIHA);
    const found = [...c.feed(`${FATIHA} `), ...c.end()];
    expect(found).toEqual([]);
    expect(c.position).toBe(c.total);
  });

  test('الكلمةُ المتروكةُ تُعرَف بما بعدها', () => {
    const c = createCorrector(FATIHA);
    // تُركت «الرحمن» الأولى
    const found = c.feed('بسم الله الرحيم ');
    expect(found).toHaveLength(1);
    expect(found[0].type).toBe('missed');
    expect(found[0].expected).toBe('الرحمن');
    expect(found[0].index).toBe(2);
  });

  test('ولا يُقاطَع على كلمةٍ لم تصل بعد', () => {
    const c = createCorrector(FATIHA);
    // وصل «بسم الله» ولم تصل «الرحمن»: لا شيءَ يُقال
    expect(c.feed('بسم الله ')).toEqual([]);
    expect(c.feed('الرحمن ')).toEqual([]);
  });

  test('والقطعةُ الناقصةُ تُحجَز حتى تتمّ', () => {
    const c = createCorrector(FATIHA);
    // «الرحم» ليست إبدالاً لـ«الرحمن»، وإنما نصفُ كلمةٍ وصل
    expect(c.feed('بسم الله الرحم')).toEqual([]);
    expect(c.feed('ن الرحيم ')).toEqual([]);
    expect(c.position).toBe(4);
  });

  test('الكلمةُ المُبدَلةُ تُعرَف بعد التي تليها', () => {
    const c = createCorrector('بسم الله الرحمن الرحيم');
    // قال «الكريم» مكان «الرحيم»، ثم لا شيءَ بعدها — فتُعرَف عند الإنهاء
    expect(c.feed('بسم الله الرحمن الكريم ')).toEqual([]);
    const found = c.end();
    expect(found).toHaveLength(1);
    expect(found[0].type).toBe('wrong');
    expect(found[0].expected).toBe('الرحيم');
    expect(found[0].said).toBe('الكريم');
  });

  test('والإبدالُ في وسط التلاوة يُقاطَع عليه حين يمضي', () => {
    const c = createCorrector(FATIHA);
    // قال «الكريم» مكان «الرحيم»، ثم مضى إلى «الحمد»
    expect(c.feed('بسم الله الرحمن الكريم ')).toEqual([]);
    const found = c.feed('الحمد ');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      type: 'wrong', index: 3, expected: 'الرحيم', said: 'الكريم'
    });
  });

  test('والزيادةُ لا يُقاطَع عليها', () => {
    const c = createCorrector(FATIHA);
    // استعاذةٌ قبل البسملة، والتفريغُ يكتبها
    const found = c.feed('أعوذ بالله بسم الله الرحمن الرحيم ');
    expect(found).toEqual([]);
    expect(c.position).toBe(4);
  });

  test('ولا يُقال الخطأُ مرّتين', () => {
    const c = createCorrector(FATIHA);
    const first = c.feed('بسم الله الرحيم ');
    expect(first).toHaveLength(1);
    expect(c.feed('الحمد لله ')).toEqual([]);
    expect(c.end()).toEqual([]);
  });

  test('ومن أنهى في وسط المقطع لا يُقاطَع على ما لم يبلغه', () => {
    const c = createCorrector(FATIHA);
    expect(c.feed('بسم الله الرحمن الرحيم ')).toEqual([]);
    expect(c.end()).toEqual([]);
  });

  test('ومن بدأ من موضعٍ بعيدٍ لا يُقاطَع البتّة', () => {
    const c = createCorrector(FATIHA);
    // قفزٌ فوق ستّ كلماتٍ: ليس تركاً وإنما بدايةٌ من موضعٍ آخر
    const found = c.feed('العالمين الرحمن الرحيم ');
    expect(found).toEqual([]);
  });

  // **وهذا ما جرى لرأفت**: اختار الفاتحة وتلا الإخلاص فلم يُقاطَع
  // البتّة، ورأى «٢٣٫٥» في آخر التلاوة. وصار يُقاطَع عند أوّل كلمةٍ
  // ليست من المقطع بعد أن بلغه.
  test('ومن تلا سورةً غيرَ التي اختار يُقاطَع عند أوّل كلمة', () => {
    const c = createCorrector(FIVE);
    const found = c.feed(
      'بسم الله الرحمن الرحيم قل هو الله أحد الله الصمد لم يلد ولم يولد '
    );
    expect(found[0]).toMatchObject({
      type: 'wrong', index: 4, expected: 'الحمد', said: 'قل'
    });
  });

  // **ولا شيءَ قبل أن يثبت أنه في المقطع.** يستعيذ ويبسمل ويتنحنح،
  // ويُقحم التفريغُ من عنده — ولو قُوطِع على ذلك لَقُوطِع كلُّ من
  // بدأ تلاوته كما تُبدأ.
  test('والاستعاذةُ قبل مقطعٍ لا بسملةَ فيه لا يُقاطَع عليها', () => {
    const c = createCorrector('الحمد لله رب العالمين الرحمن الرحيم');
    expect(c.feed('أعوذ بالله من الشيطان الرجيم الحمد لله رب العالمين '))
      .toEqual([]);
  });

  test('ولا يُقال التيهُ مرّتين وهو متّصل', () => {
    const c = createCorrector(FIVE);
    const first = c.feed('قل هو الله أحد الله الصمد لم يلد ولم يولد ');
    expect(first.filter((f) => f.type === 'elsewhere')).toHaveLength(0);
    // ولكنّه لا يمضي صامتاً: يُقاطَع على ما تُرك وما أُبدل
    expect(first).not.toEqual([]);
  });

  // **وطلب رأفتُ أن يُقاطَع عند أوّل خطأ** (٣١ ديسمبر)، وكان الإبدالُ
  // لا يُقال إلّا إن أكّدته الكلمةُ التي تليه — فمن أخطأ كلمتين
  // متتاليتين لم يُقاطَع على واحدةٍ منهما.
  test('وخطآن متتاليان يُقاطَع على أوّلهما', () => {
    const c = createCorrector(FATIHA);
    // أصاب أربعاً ثم أخطأ كلمتين متتاليتين
    const found = c.feed('بسم الله الرحمن الرحيم والعصر إن رب العالمين ');
    expect(found[0]).toMatchObject({
      type: 'wrong', index: 4, expected: 'الحمد', said: 'والعصر'
    });
  });

  // ولولا هذا الحارسُ لَقاطعنا على شطرٍ من كلمةٍ أصابها: التفريغُ
  // الحيُّ يشطر الكلمةَ شطرين بينهما فراغ
  test('والكلمةُ التي شطرها التفريغُ تُضَمّ ولا يُقاطَع عليها', () => {
    const c = createCorrector(FATIHA);
    expect(c.feed('بسم الله الرح من الرحيم الحمد ')).toEqual([]);
  });

  // **وهذا ما جرى لرأفت في ٢٦ ديسمبر**: اختار الفاتحةَ ١–٥، وتلا
  // البسملةَ ثم مضى إلى الكوثر فالمسد — فلم يُقاطَع حتى أنهى. والسببُ
  // أنّ إصاباتِ البسملة الأربعَ كانت تبقى في نافذة الثماني فتُبقي
  // الكثافةَ فوق الحدّ. والمقاطعةُ بعد سورتين ليست مقاطعة.
  test('ومن تلا البسملةَ ثم مضى إلى سورةٍ أخرى يُقاطَع قبل أن يُتمّها', () => {
    const c = createCorrector(FIVE);
    const words = 'بسم الله الرحمن الرحيم الكوثر فصلي لربك وانحر إن شانئك'
      .split(' ');
    let at = -1;
    words.forEach((word, i) => {
      const found = c.feed(`${word} `);
      if (at < 0 && found.length > 0) at = i;
    });
    expect(at).toBeGreaterThanOrEqual(0);
    // **عند أوّل كلمةٍ ليست من المقطع** — وهي «الكوثر»، خامسةُ ما تلا.
    // ويُؤخَّر القولُ كلمةً واحدةً لأنّ الكلمةَ لا تتمّ إلّا بفراغٍ
    // بعدها (انظر `tail`).
    expect(at).toBeLessThanOrEqual(5);
  });

  // **حدُّ الدور في التفريغ الحيّ**: نصُّ كلِّ دورٍ يصل وحدَه، فإن
  // لُصق بالذي قبله بلا فراغٍ اندمجت كلمتان في واحدة — «الرحيمالكوثر»
  // في تلاوة رأفت. والجسرُ يُلحق فراغاً عند انتهاء الدور
  // (`generationComplete`)، وهذا ما يفعله ذلك الفراغ هنا.
  test('والفراغُ عند حدِّ الدور يمنع التصاقَ الكلمتين', () => {
    const glued = createCorrector(FATIHA);
    // بلا فراغٍ: «الرحيم» و«الحمد» تصيران كلمةً لا وجودَ لها، فيُقاطَع
    // الطالبُ على كلمتين تلاهما كلتيهما
    glued.feed('بسم الله الرحمن الرحيم');
    const false_ = glued.feed('الحمد لله رب العالمين ');
    expect(false_.map((f) => f.expected)).toEqual(['الرحيم', 'الحمد']);

    const split = createCorrector(FATIHA);
    split.feed('بسم الله الرحمن الرحيم');
    // ما يُلحقه الجسرُ عند انتهاء الدور
    split.feed(' ');
    expect(split.feed('الحمد لله رب العالمين ')).toEqual([]);
    expect(split.position).toBe(8);
  });

  test('ونصٌّ فارغٌ لا يكسر شيئاً', () => {
    const c = createCorrector('');
    expect(c.total).toBe(0);
    expect(c.feed('بسم الله ')).toEqual([]);
    expect(c.end()).toEqual([]);
  });
});
