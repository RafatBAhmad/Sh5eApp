const fs = require('fs');
const path = require('path');
const { detectMadd } = require('../src/utils/maddDetect');
const { measureMadd, calibrate, letterCount } = require('../src/utils/maddTiming');

/**
 * كشفُ المدود — **بعلامة المدّ المكتوبة لا بالاستنباط.**
 *
 * ونصُّ المصحف المرفق هو الحَكَم: الاختبارُ يقرؤه من الأصل ولا يكتب
 * كلماتٍ مشكولةً بيده، فالشدّةُ والكسرةُ تُكتبان بترتيبين متطابقَين في
 * العين مختلفَين في البايت.
 */
const quran = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '..', '..', 'mobile', 'assets', 'quran.json'),
    'utf8'
  )
);

const offsets = (() => {
  const out = [];
  let at = 0;
  quran.surahs.forEach((s) => {
    out.push(at);
    at += s.ayahs;
  });
  return out;
})();

/** نصُّ آيةٍ بالرسم العثماني، مفصولةً عنها البسملة */
function uthmani(surah, ayah) {
  let text = quran.uthmani[offsets[surah - 1] + ayah - 1];
  if (ayah === 1 && surah !== 1 && surah !== 9) {
    const words = text.split(' ');
    if (words.length > quran.basmalaWords) {
      text = words.slice(quran.basmalaWords).join(' ');
    }
  }
  return text;
}

const of = (surah, ayah) => detectMadd(uthmani(surah, ayah).split(' '));

/**
 * نصٌّ مجرّدٌ من الحركات ومن رسمِ الوصل والمدّ.
 *
 * وبه تُقارَن الكلماتُ لا بالبايت: «ضَّ» تُكتَب شدّةً فكسرةً وكسرةً
 * فشدّةً، متطابقتَين في العين مختلفتَين في البايت، فمن قارن الحرفَ
 * المشكولَ بيده وقع في اختبارٍ يفشل بلا علّة.
 */
const bare = (text) =>
  text
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627');

describe('كشف المدود في الرسم العثماني', () => {
  it('المدُّ الطبيعيُّ لا يُعَدّ — ولا علامةَ له', () => {
    // «مَٰلِكِ يَوْمِ ٱلدِّينِ»: ألفٌ خنجريةٌ بلا علامةِ مدّ
    expect(of(1, 4)).toHaveLength(0);
  });

  it('المدُّ اللازم ستُّ حركات — «ٱلضَّآلِّينَ»', () => {
    const found = of(1, 7);
    expect(found).toHaveLength(1);
    expect(found[0].kind).toBe('lazim');
    expect(found[0].harakat).toBe(6);
    expect(bare(found[0].word)).toBe('الضالين');
  });

  it('المدُّ لهمزٍ بعده أربعُ حركات — «جَآءَهُم»', () => {
    const found = of(2, 89).filter((m) => m.word.startsWith('جَ'));
    expect(found.length).toBeGreaterThan(0);
    found.forEach((m) => {
      expect(m.kind).toBe('hamza');
      expect(m.harakat).toBe(4);
    });
  });

  /**
   * **والمتّصلُ والمنفصلُ بابٌ واحدٌ عمداً.** الرسمُ يَصِل المنادى
   * («يَٰٓأَيُّهَا») فيصير في كلمةٍ واحدةٍ وهو منفصلٌ حكماً، فالتسميةُ
   * تغلط والمقدارُ لا يغلط — وكلاهما أربعٌ في رواية حفصٍ من الشاطبية.
   */
  it('المنادى الموصولُ في الرسم يُقاس أربعاً كذلك', () => {
    const found = of(2, 21);
    expect(found[0].kind).toBe('hamza');
    expect(found[0].harakat).toBe(4);
    expect(found[0].index).toBe(0);
  });

  it('حروفُ فواتح السور ستٌّ — «الٓمٓ»', () => {
    const found = of(2, 1);
    expect(found).toHaveLength(2);
    found.forEach((m) => {
      expect(m.kind).toBe('letters');
      expect(m.harakat).toBe(6);
    });
  });

  /**
   * العينُ في «كٓهيعٓصٓ» تُمَدّ أربعاً وستّاً، كلاهما مقروءٌ به. فلا
   * يُحكَم عليها — ومن حكم بأحد الوجهين حسب على القارئ بالوجه الآخر
   * خطأً وهو مصيب.
   */
  it('ما له وجهان لا يُحكَم عليه', () => {
    const found = of(19, 1);
    const soft = found.filter((m) => m.kind === 'soft');
    expect(soft.length).toBe(1);
    expect(soft[0].judged).toBe(false);
    expect(soft[0].harakat).toBeNull();
    // وسائرُ حروفها تُمَدّ ستّاً
    expect(found.filter((m) => m.kind === 'letters').length).toBeGreaterThan(0);
  });

  /**
   * القياسُ على المصحف كلِّه: ٥٣٧٦ علامةَ مدّ، ولا تبقى واحدةٌ بلا
   * تصنيف. وهذا هو ما يُجيز الاعتمادَ على العلامة بدل الاستنباط.
   */
  it('كلُّ علامةِ مدٍّ في المصحف تُصنَّف', () => {
    const counts = { hamza: 0, lazim: 0, letters: 0, soft: 0 };
    quran.uthmani.forEach((ayah) => {
      detectMadd(ayah.split(' ')).forEach((m) => {
        counts[m.kind] += 1;
      });
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    expect(total).toBe(5376);
    expect(counts.hamza).toBe(5172);
    expect(counts.lazim).toBe(102);
    expect(counts.letters).toBe(42);
    // الباقي آخرُ آيةٍ أو حرفُ عينٍ — ولا يُحكَم عليه
    expect(counts.soft).toBe(60);
  });

  it('مدٌّ في آخر المقطع لا يُحكَم عليه — فالوقفُ يُغيّر مقدارَه', () => {
    // «لِتَشْقَىٰٓ» آخرُ طه ٢، ومدُّها منفصلٌ بما في الآية بعدها
    const alone = of(20, 2);
    expect(alone[alone.length - 1].judged).toBe(false);

    // فإذا وُصلت بما بعدها عُرف أنه همز
    const joined = detectMadd(
      `${uthmani(20, 2)} ${uthmani(20, 3)}`.split(' ')
    );
    const last = joined.filter((m) => m.word.endsWith('ٓ'));
    expect(last[last.length - 1].kind).toBe('hamza');
  });
});

describe('قياس المدّ على التوقيتات', () => {
  const madd = (index, harakat) => ({
    index,
    word: 'جَآءَ',
    harakat,
    judged: true,
    label: 'مدٌّ لهمزٍ بعده'
  });

  /** تلاوةٌ منتظمة: ١٠٠ مليّ ثانية للحرف */
  const steady = (count, ms = 300, letters = 'قلم') =>
    Array.from({ length: count }, (_, i) => ({
      index: i,
      word: letters,
      ms
    }));

  it('عدُّ الحروف لا يعدّ الحركات ولا الألفَ الصامتة', () => {
    expect(letterCount('جَآءَ')).toBe(3);
    expect(letterCount('قَالُوٓا۟')).toBe(4);
  });

  it('زمنُ الحرف وسيطٌ لا متوسّط — فالوقفةُ الواحدة لا تُفسده', () => {
    const words = steady(10);
    words[0].ms = 5000; // وقفةُ نَفَس
    const tempo = calibrate(words, new Set());
    expect(tempo.beat).toBe(100);
  });

  /**
   * **ولا حكمَ على معايرةٍ ضعيفة.** وسيطُ خمسِ كلماتٍ ليس إيقاعاً،
   * وأن يُقال للطالب «قصّرتَ» وهو لم يُقصّر أسوأُ من ألّا يُقال شيء.
   */
  it('تلاوةٌ قصيرةٌ لا تكفي للمعايرة فلا يُحكَم', () => {
    const out = measureMadd(steady(4), [madd(0, 4)]);
    expect(out.calibrated).toBe(false);
    expect(out.findings).toHaveLength(0);
    expect(out.skipped).toBe(1);
  });

  it('مدٌّ أُعطيَ مقدارَه لا يُنبَّه عليه', () => {
    const words = steady(12);
    // ثلاثةُ حروفٍ وحركتان زائدتان = أربعةُ أزمنةِ حرف
    words[5] = { index: 5, word: 'جَآءَ', ms: 400 };
    const out = measureMadd(words, [madd(5, 4)]);
    expect(out.calibrated).toBe(true);
    expect(out.beat).toBe(100);
    expect(out.findings).toHaveLength(0);
  });

  it('مدٌّ قُصِّر يُنبَّه عليه بالحركات لا بالمليّ ثانية', () => {
    const words = steady(12);
    words[5] = { index: 5, word: 'جَآءَ', ms: 300 };
    const out = measureMadd(words, [madd(5, 4)]);
    expect(out.findings).toHaveLength(1);
    expect(out.findings[0].shortByHarakat).toBe(2);
    expect(out.findings[0].harakat).toBe(4);
  });

  /**
   * الإيقاعُ من الطالب نفسِه: من تلا على الضعف فمدُّه على الضعف،
   * ولا يُحسَب عليه إشباعُه تقصيراً ولا تمهّلُه إشباعاً.
   */
  it('المتمهّلُ والمسرعُ يُقاسان بإيقاعهما', () => {
    const slow = steady(12, 600);
    slow[5] = { index: 5, word: 'جَآءَ', ms: 800 };
    expect(measureMadd(slow, [madd(5, 4)]).findings).toHaveLength(0);

    const fast = steady(12, 150);
    fast[5] = { index: 5, word: 'جَآءَ', ms: 200 };
    expect(measureMadd(fast, [madd(5, 4)]).findings).toHaveLength(0);

    // والمسرعُ يُنبَّه إن قصّر بإيقاعه هو
    fast[5].ms = 150;
    expect(measureMadd(fast, [madd(5, 4)]).findings).toHaveLength(1);
  });

  it('كلمةٌ لم تُنطَق لا تُحسَب هنا — المقابلةُ تتكفّل بها', () => {
    const words = steady(12);
    const out = measureMadd(words, [madd(99, 6)]);
    expect(out.findings).toHaveLength(0);
    expect(out.skipped).toBe(1);
  });

  it('ما له وجهان لا يدخل القياس', () => {
    const words = steady(12);
    words[5] = { index: 5, word: 'جَآءَ', ms: 100 };
    const out = measureMadd(words, [
      { index: 5, word: 'عٓ', harakat: null, judged: false, label: 'مدٌّ بوجهين' }
    ]);
    expect(out.findings).toHaveLength(0);
    expect(out.skipped).toBe(0);
  });
});
