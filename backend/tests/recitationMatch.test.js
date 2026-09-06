const {
  matchRecitation,
  normalizeWord,
  sameWord,
  levenshtein
} = require('../src/utils/recitationMatch');

/**
 * مطابقةُ التلاوة بالنصّ.
 *
 * حسابٌ خالصٌ لا يمسّ قاعدةَ بيانات ولا شبكة، فيُختبَر وحده كاملاً —
 * وهذا هو سببُ إخراجه من يد النموذج اللغوي: ما يُختبَر يُوثَق به،
 * وجوابُه واحدٌ في كل مرّة.
 */

// نصٌّ معروفٌ يُقاس عليه — الفاتحة
const FATIHA = 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ';

describe('التطبيع', () => {
  it('يُسقط التشكيل — التعرّفُ على الصوت لا يُخرجه', () => {
    expect(normalizeWord('الْحَمْدُ')).toBe('الحمد');
    expect(normalizeWord('رَبِّ')).toBe('رب');
  });

  it('ويوحّد الهمزات والألفات', () => {
    expect(normalizeWord('أَنْعَمْتَ')).toBe(normalizeWord('انعمت'));
    expect(normalizeWord('آمَنُوا')).toBe(normalizeWord('امنوا'));
    expect(normalizeWord('إِيَّاكَ')).toBe(normalizeWord('اياك'));
  });

  it('ويوحّد التاء المربوطة والياء المقصورة', () => {
    expect(normalizeWord('الصلاة')).toBe(normalizeWord('الصلاه'));
    expect(normalizeWord('الَّذِى')).toBe(normalizeWord('الذي'));
  });
});

describe('تقارب الكلمات', () => {
  it('الطويلةُ يُغتفَر فيها حرف', () => {
    expect(sameWord('العالمين', 'العلمين')).toBe(true);
  });

  it('والقصيرةُ لا يُغتفَر فيها شيء — «من» و«عن» كلمتان', () => {
    expect(sameWord('من', 'عن')).toBe(false);
    expect(sameWord('لهم', 'لكم')).toBe(false);
  });

  it('والمسافةُ تُقطَع عند سقفها فلا تُحسب بلا فائدة', () => {
    expect(levenshtein('الحمد', 'مختلفتماما', 2)).toBeGreaterThan(2);
    expect(levenshtein('الحمد', 'الحمد')).toBe(0);
  });
});

describe('المطابقة', () => {
  it('تلاوةٌ صحيحة: مئةٌ بلا خطأ', () => {
    const r = matchRecitation(FATIHA, FATIHA);
    expect(r.score).toBe(100);
    expect(r.correct).toBe(4);
    expect(r.missed).toHaveLength(0);
    expect(r.extra).toHaveLength(0);
    expect(r.wrong).toHaveLength(0);
  });

  it('وتُقبل بلا تشكيلٍ كما يُخرجها التعرّفُ على الصوت', () => {
    const r = matchRecitation(FATIHA, 'الحمد لله رب العالمين');
    expect(r.score).toBe(100);
  });

  it('كلمةٌ متروكة تُعرَف بعينها', () => {
    const r = matchRecitation(FATIHA, 'الحمد لله العالمين');

    expect(r.missed).toHaveLength(1);
    expect(r.missed[0].expected).toBe('رَبِّ');
    expect(r.missed[0].index).toBe(2);
    expect(r.correct).toBe(3);
    expect(r.score).toBe(75);
  });

  it('وكلمةٌ مزيدة تُعرَف بعينها', () => {
    const r = matchRecitation(FATIHA, 'الحمد لله رب رب العالمين');

    expect(r.extra).toHaveLength(1);
    expect(r.extra[0].actual).toBe('رب');
    expect(r.correct).toBe(4);
    // الزيادةُ تُخصَم: من زاد في كتاب الله كمن نقص
    expect(r.score).toBe(75);
  });

  it('وكلمةٌ أُبدلت بغيرها تُعرَف بالكلمتين معاً', () => {
    const r = matchRecitation(FATIHA, 'الحمد لله ملك العالمين');

    expect(r.wrong).toHaveLength(1);
    expect(r.wrong[0].expected).toBe('رَبِّ');
    expect(r.wrong[0].actual).toBe('ملك');
    expect(r.missed).toHaveLength(0);
    expect(r.extra).toHaveLength(0);
  });

  it('وتقفُ على موضع الخطأ لا على عدده', () => {
    const r = matchRecitation(
      'إياك نعبد وإياك نستعين',
      'إياك نعبد نستعين'
    );
    expect(r.missed).toHaveLength(1);
    expect(r.missed[0].expected).toBe('وإياك');
    expect(r.missed[0].index).toBe(2);
  });

  it('وصمتٌ تامّ لا يُعطي شيئاً', () => {
    const r = matchRecitation(FATIHA, '');
    expect(r.score).toBe(0);
    expect(r.missed).toHaveLength(4);
    expect(r.correct).toBe(0);
  });

  it('وكلامٌ لا يمتّ للنصّ لا يُعطي شيئاً', () => {
    const r = matchRecitation(FATIHA, 'واحد اثنان ثلاثة اربعة');
    expect(r.score).toBe(0);
  });

  it('ولا تنزل العلامةُ تحت الصفر مهما زاد', () => {
    const r = matchRecitation(
      'الحمد لله',
      'الحمد لله زيادة زيادة زيادة زيادة زيادة'
    );
    expect(r.score).toBe(0);
  });

  it('ومطلوبٌ فارغ لا يُسقط الحساب', () => {
    const r = matchRecitation('', 'أيُّ كلام');
    expect(r.total).toBe(0);
    expect(r.score).toBe(0);
  });

  it('والجوابُ واحدٌ في كل مرّة — لا يختلف كما يختلف النموذج', () => {
    const first = matchRecitation(FATIHA, 'الحمد لله العالمين');
    const second = matchRecitation(FATIHA, 'الحمد لله العالمين');
    expect(first).toEqual(second);
  });

  it('والفرقُ المفصَّل يُغطّي النصَّ كلَّه فيُعرَض ملوَّناً', () => {
    const r = matchRecitation(FATIHA, 'الحمد لله ملك العالمين');
    const covered = r.diff.filter((x) => x.type !== 'extra').length;
    expect(covered).toBe(r.total);
    expect(r.diff.map((x) => x.type))
      .toEqual(['ok', 'ok', 'wrong', 'ok']);
  });
});

describe('نصٌّ أطول', () => {
  const AYAH = 'وَمَا خَلَقْتُ الْجِنَّ وَالْإِنْسَ إِلَّا لِيَعْبُدُونِ';

  it('يُطابَق كاملاً بلا تشكيل', () => {
    const r = matchRecitation(AYAH, 'وما خلقت الجن والإنس إلا ليعبدون');
    expect(r.score).toBe(100);
  });

  it('وخطأٌ واحدٌ في وسطه لا يُفسد ما حوله', () => {
    const r = matchRecitation(AYAH, 'وما خلقت الجن والناس إلا ليعبدون');
    expect(r.wrong).toHaveLength(1);
    expect(r.wrong[0].actual).toBe('والناس');
    expect(r.correct).toBe(5);
  });
});
