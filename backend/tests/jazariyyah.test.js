const { jazariyyah } = require('../src/data/jazariyyah');

const AR = '٠١٢٣٤٥٦٧٨٩';
const toInt = (s) => Number([...s].map((c) => AR.indexOf(c)).join(''));

/**
 * متنُ الجزرية كما أرسله صاحبُ التطبيق — يُحرَس بالحساب لا بالنظر.
 *
 * فالمتنُ يُحفَظ عن ظهر قلب، وسقوطُ شطرٍ منه أو تكرارُ بيتٍ ليس خطأً
 * مطبعياً يُدرَك عند القراءة: يحفظه الطالبُ خطأً ثم لا يُقوّمه إلّا شيخ.
 * فتُعدّ الأبياتُ وتُقاس أرقامُها ويُشترَط لكلٍّ شطران — والتعديلُ الذي
 * يكسر واحدةً من هذه يسقط هنا قبل أن يبلغ أحداً.
 */
describe('متن الجزرية', () => {
  const verses = jazariyyah.flatMap((s) => s.text.split('\n\n'));

  it('سبعةَ عشرَ فصلاً — فصلٌ لكل صفحة', () => {
    expect(jazariyyah).toHaveLength(17);
    expect(jazariyyah[0].title).toBe('المقدمة');
    expect(jazariyyah[jazariyyah.length - 1].title).toBe('الخاتمة');
  });

  it('وأبياتُها متّصلةٌ من الأوّل إلى التاسع بعد المئة', () => {
    const nums = verses.map((v) => {
      const m = /^([٠-٩]+)- /.exec(v);
      expect(m).not.toBeNull();
      return toInt(m[1]);
    });
    expect(nums).toHaveLength(109);
    // لا سقطَ ولا تكرار ولا اختلالَ ترتيب
    expect(nums).toEqual(Array.from({ length: 109 }, (_, i) => i + 1));
  });

  it('وكلُّ بيتٍ شطران لا أكثرَ ولا أقلّ', () => {
    for (const v of verses) {
      const parts = v.split('\n');
      expect(parts).toHaveLength(2);
      for (const p of parts) expect(p.trim().length).toBeGreaterThan(10);
    }
  });

  it('وكلُّ فصلٍ مُسنَدٌ إلى ناظمه وموضعِه من المتن', () => {
    for (const s of jazariyyah) {
      expect(s.category).toBe('jazariyyah');
      expect(s.title.trim()).not.toBe('');
      expect(s.source).toMatch(/^الجزرية لابن الجزري — (الأبيات|البيت) /);
      // حدودُ المخطَّط: النصّ ٤٠٠٠ والعنوان ١٦٠ والإسناد ٢٠٠
      expect(s.text.length).toBeLessThanOrEqual(4000);
      expect(s.title.length).toBeLessThanOrEqual(160);
      expect(s.source.length).toBeLessThanOrEqual(200);
      expect(s.key).toMatch(/^[a-z0-9_-]{2,60}$/);
    }
  });

  it('ومفاتيحُها فريدةٌ وترتيبُها صاعد', () => {
    const keys = jazariyyah.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    const orders = jazariyyah.map((s) => s.order);
    expect([...orders].sort((a, b) => a - b)).toEqual(orders);
  });

  /**
   * وفصولُها تتفاوت — وهذا وجهُ القسمة بالفصل لا بعددٍ مصنوع: «التحذيرات»
   * بيتان و«المقطوع والموصول» خمسةَ عشرَ، ولو سُوّي بينها لَقُطع الكلامُ
   * في وسطه.
   */
  it('وتتفاوت في طولها فلا تُسوَّى بعددٍ مصنوع', () => {
    const lengths = jazariyyah.map((s) => s.text.split('\n\n').length);
    expect(Math.min(...lengths)).toBe(2);
    expect(Math.max(...lengths)).toBe(15);
    expect(lengths.reduce((a, b) => a + b, 0)).toBe(109);
  });
});

/**
 * **وشكلُ المتن يُحرَس أيضاً — فهو منه لا زينةٌ عليه.**
 *
 * كان النصُّ قبل نسخةِ المحقِّق ناقصَ الشكل مضطربَه، وفيه تطويلاتٌ
 * حُشيت للتسوية، وفيه ما يُقرأ خطأً: «عَلَى الْذِي» مكانَ «عَلَى
 * الَّذِي». والطالبُ يحفظ ما يرى، فإن رأى خطأً حفظه ثمّ لم يُقوّمه
 * إلّا شيخ.
 *
 * وهذه العللُ لا يُدركها عدُّ الأبيات ولا قياسُ الشطور، فتُحرَس بعينها.
 */
describe('شكلُ المتن', () => {
  const text = jazariyyah.map((s) => s.text).join('\n');

  /**
   * **والتطويلُ (U+0640) ضربان: مقصودٌ ومحشوّ.**
   *
   * فالمحشوُّ يُمدّ به الحرفُ لتستوي السطور، فيُدخِل في الكلمة ما ليس
   * منها ويُفسد البحثَ عنها والنطقَ الآليَّ بها: «هَـذِهِ»، «إِلَـهَ».
   *
   * والمقصودُ من النسخة نفسِها، وهو ثلاثةٌ لا رابعَ لها:
   * - كرسيُّ الألفِ الخنجريّة (U+0670): «هَـٰذِهِ»، «الْإِلَـٰهُ»،
   * - وما وُصل بمُمَثَّلٍ بعد نقطتين: «بِـ: هَا»، «كَـ: حُبٍّ»،
   * - وحروفٌ مُفرَدةٌ تُعدّ: «مِنَ: الْـ، وَيَـ، وَهَـ»، وقافيةٌ
   *   مقطوعةٌ على آخر الشطر: «وَلَا الضْـ».
   *
   * فالحارسُ يُجيز هذه الأربعَ ويَردّ ما سواها — لا يُجيز التطويلَ
   * مطلقاً ولا يمنعه مطلقاً.
   */
  test('**فلا تطويلَ يُحشى للتسوية**', () => {
    const حشو = [];
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] !== 'ـ') continue;
      const بعده = text[i + 1];
      // الألفُ الخنجريّة، أو نقطتا التمثيل، أو فاصلةُ العدّ، أو آخرُ الشطر
      if (بعده === 'ٰ' || بعده === ':' || بعده === '،' || بعده === '\n' || بعده === undefined) continue;
      حشو.push(text.slice(Math.max(0, i - 8), i + 8));
    }
    expect(حشو).toEqual([]);
  });

  test('**ولا «الْذِي» مكانَ «الَّذِي»**', () => {
    expect(text).not.toMatch(/الْذِي/);
    // وهو موجودٌ على وجهه
    expect(text).toMatch(/الَّذِي/);
  });

  test('ولا فراغٌ مضاعفٌ ولا فراغٌ في آخر شطر', () => {
    expect(text).not.toMatch(/ {2}/);
    for (const line of text.split('\n')) {
      expect(line).toBe(line.trim());
    }
  });

  /**
   * ومِلاكُ الأمر: أن يبقى النصُّ مشكولاً. فبيتٌ يخلو من الحركات
   * جميعاً دليلُ نصٍّ أُقحم من غير النسخة المحقَّقة.
   */
  test('**وكلُّ بيتٍ مشكولٌ لا يخلو من الحركات**', () => {
    const harakat = /[ً-ْٰ]/;
    const verses = jazariyyah.flatMap((s) => s.text.split('\n\n'));
    for (const v of verses) {
      for (const shatr of v.split('\n')) {
        expect(harakat.test(shatr)).toBe(true);
      }
    }
  });
});
