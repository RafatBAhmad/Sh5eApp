const { createCorrector } = require('../src/utils/liveCorrector');

const FATIHA = 'بسم الله الرحمن الرحيم الحمد لله رب العالمين الرحمن الرحيم';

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

  test('ونصٌّ فارغٌ لا يكسر شيئاً', () => {
    const c = createCorrector('');
    expect(c.total).toBe(0);
    expect(c.feed('بسم الله ')).toEqual([]);
    expect(c.end()).toEqual([]);
  });
});
