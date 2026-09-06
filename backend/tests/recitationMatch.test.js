const {
  matchRecitation,
  normalizeWord,
  sameWord,
  levenshtein,
  RecitationTooLong,
  MAX_WORDS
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

/**
 * حدودُ الحساب.
 *
 * وهذه ليست اختباراتِ صحّةٍ بل اختباراتُ بقاء: مسافةُ التحرير كلفتُها
 * حاصلُ ضربِ الطولين، فنصٌّ واحدٌ خبيثٌ يُوقف الخادمَ كلَّه لأن Node
 * خيطٌ واحد. والذي يحميه حدٌّ لا حُسنُ ظنٍّ بالمُرسِل.
 */
describe('حدودُ ما يُقابَل', () => {
  it('كلمةٌ طويلةٌ بلا فراغاتٍ لا تُشغل الخادم', () => {
    // ثمانيةُ آلاف حرفٍ في الطرفين، لا فراغ بينها: تصير «كلمةً» واحدة،
    // فتُقاس بينهما مسافةٌ في أربعةٍ وستّين مليون خانة إن لم يُحَدّ الطول
    const a = 'ا'.repeat(8000);
    const b = `${'ا'.repeat(7999)}ب`;

    const started = Date.now();
    const r = matchRecitation(a, b);
    const took = Date.now() - started;

    expect(r.total).toBe(1);
    expect(took).toBeLessThan(200);
  });

  it('ونصٌّ يتجاوز حدَّ الكلمات يُردّ ولا يُقتطَع', () => {
    // الاقتطاعُ يُري الطالبَ كلماتٍ «متروكة» لم يتركها
    const many = 'قل '.repeat(MAX_WORDS + 10);
    expect(() => matchRecitation(many, 'قل')).toThrow(RecitationTooLong);
    expect(() => matchRecitation('قل', many)).toThrow(RecitationTooLong);
  });

  it('وما دون الحدّ يمرّ ولا يُردّ', () => {
    const words = 'قل '.repeat(MAX_WORDS - 1);
    const r = matchRecitation(words, words);
    expect(r.score).toBe(100);
  });

  /**
   * وهذا هو الحدُّ الذي يُهمّ حقاً.
   *
   * الحارسُ الأوّل يمنع الانفجار — كلمةٌ واحدةٌ بثمانية آلاف حرف — ولا
   * يمنع البطء. وأسوأُ حالٍ **مشروعة** هي نصّان في حدّ الطول أكثرُ
   * كلماتهما مختلف: عندها تسقط كلُّ خانةٍ في الجدول إلى مقارنةٍ ضبابية،
   * وذاك أغلى ما في الحساب. وبألفٍ وخمسمئة كلمةً كانت تستغرق ثانيتين
   * ونصفاً يقف فيهما الخادمُ كلُّه.
   */
  it('وأسوأُ حالٍ مشروعةٍ تُحسَب في جزءٍ من الثانية', () => {
    const LETTERS = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    /**
     * تسعةَ عشرَ حرفاً — **وهو الأسوأ لا السبعة**.
     *
     * قِستُ أوّلاً بسبعة فخرج تسعون ومئة، ثم قِستُ الطولَ نفسَه فإذا
     * الحدّان يلتقيان هنا: أربعمئة كلمةٍ × عشرون حرفاً = ثمانية آلاف،
     * وهو حدُّ المسار بعينه. فما دونه تُقيّده الكلماتُ وما فوقه تُقيّده
     * الأحرف، وعنده يبلغان حدَّيهما معاً — أربعُ مئةِ جزءٍ من الألف
     * وثلاثةٌ وثلاثون، أي ضِعفا ما قِستُه أوّلاً.
     */
    const text = () => Array.from({ length: MAX_WORDS }, () =>
      Array.from({ length: 19 }, () =>
        LETTERS[Math.floor(rnd() * LETTERS.length)]).join('')).join(' ');

    const started = Date.now();
    const r = matchRecitation(text(), text());
    const took = Date.now() - started;

    expect(r.total).toBe(MAX_WORDS);
    // ونصُّ الحدّ لا يتجاوز ثمانيةَ آلاف حرفٍ فيُقبَل في المسار أصلاً
    expect(r.total * 20).toBeLessThanOrEqual(8000);
    // سعةٌ واسعة على أبطأ آلة CI — والمقيسُ محلّياً أربعُ مئةٍ وثلاثٌ وثلاثون
    expect(took).toBeLessThan(3000);
  });
});

/**
 * الهمزات.
 *
 * والتعرّفُ على الصوت يخلطها كلَّها أو يُسقطها: «جاءت» تعود «جات»،
 * و«سيّئة» تعود «سيه». ولو لم تُوحَّد لَحُسبت أخطاءً لم تقع — وأسوأُ
 * ما في المصحّح أن يقول للمُصيب أخطأت.
 */
describe('توحيدُ الهمزات', () => {
  it('ؤ وئ تُوحَّدان بالواو والياء', () => {
    expect(normalizeWord('مؤمنون')).toBe(normalizeWord('مومنون'));
    expect(normalizeWord('خائفين')).toBe(normalizeWord('خايفين'));
  });

  it('والهمزةُ المفردة تُسقَط', () => {
    expect(normalizeWord('جاءت')).toBe(normalizeWord('جات'));
    expect(normalizeWord('السماء')).toBe(normalizeWord('السما'));
  });

  it('فلا تُحسَب خطأً في التلاوة', () => {
    const r = matchRecitation('وَجَاءَتْ سَكْرَةُ الْمَوْتِ', 'وجات سكرة الموت');
    expect(r.score).toBe(100);
    expect(r.wrong).toHaveLength(0);
  });

  it('ولا تُقارَب كلمتان مختلفتان بحجّة الهمزة', () => {
    // «بئر» و«بحر»: الهمزةُ لا تجعلهما واحدة
    expect(matchRecitation('بئر', 'بحر').wrong).toHaveLength(1);
  });
});
