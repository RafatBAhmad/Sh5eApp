const fs = require('fs');
const path = require('path');

const { SURAHS } = require('../src/utils/surahs');
const { SURAH_AYAHS, TOTAL_AYAHS } = require('../src/utils/ayahs');
const { tokenize } = require('../src/utils/recitationMatch');

/**
 * المصحفُ المرفق بالتطبيق — **يُقابَل في كلّ بناء.**
 *
 * ولمَ؟ لأنّ الأصل يُولَّد بأمرٍ يُشغَّل باليد (`scripts/build-quran-asset.js`)،
 * ومن عدّل النصّ ونسي أن يُعيد توليده شحن تطبيقاً نصُّه غيرُ نصّه.
 * ولا يُكتشف ذلك في مراجعةٍ: الملفّان كبيران ولا تُقرأ آياتُهما بالعين.
 */

const root = path.join(__dirname, '..', '..');
const dataDir = path.join(root, 'backend', 'src', 'data', 'quran');
const assetPath = path.join(root, 'mobile', 'assets', 'quran.json');

const readText = (file) => {
  const raw = fs.readFileSync(path.join(dataDir, file), 'utf8');
  const ayahs = [];
  const notice = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith('#')) {
      notice.push(line.replace(/^#\s?/, '').trimEnd());
      continue;
    }
    const m = /^(\d+)\|(\d+)\|(.*)$/.exec(line);
    if (m) ayahs.push({ surah: +m[1], ayah: +m[2], text: m[3].trim() });
  }
  return { ayahs, notice: notice.join('\n').trim() };
};

const uthmani = readText('quran-uthmani.txt');
const simple = readText('quran-simple.txt');
const asset = JSON.parse(fs.readFileSync(assetPath, 'utf8'));

describe('نصّ المصحف المحفوظ', () => {
  it('فيه ٦٢٣٦ آيةً في النصّين', () => {
    expect(uthmani.ayahs).toHaveLength(TOTAL_AYAHS);
    expect(simple.ayahs).toHaveLength(TOTAL_AYAHS);
  });

  it('عددُ آيات كلّ سورةٍ يطابق جدول الخادم', () => {
    const counts = new Array(SURAH_AYAHS.length).fill(0);
    uthmani.ayahs.forEach((a) => { counts[a.surah - 1] += 1; });
    expect(counts).toEqual(SURAH_AYAHS);
  });

  it('ترقيمُ النصّين واحد', () => {
    const mismatch = uthmani.ayahs.findIndex((a, i) => (
      simple.ayahs[i].surah !== a.surah || simple.ayahs[i].ayah !== a.ayah
    ));
    expect(mismatch).toBe(-1);
  });

  it('يحمل كتلةَ ترخيص تنزيل — وهي شرطُ استعماله', () => {
    [uthmani.notice, simple.notice].forEach((notice) => {
      expect(notice).toMatch(/Tanzil/);
      expect(notice).toMatch(/Creative Commons Attribution/);
    });
  });

  /**
   * **والنصّان يختلفان، وهذا هو المقصود منهما.**
   *
   * فلو تطابقا بعد التطبيع لَما كانت للإملائيّ فائدة، ولَدلّ ذلك على أنّ
   * أحدهما نُسخ مكان الآخر. والألفُ الخنجرية وحدها تُفرّق أكثر من نصف
   * الآيات.
   */
  it('يفترق النصّان بعد التطبيع في أكثر من نصف الآيات', () => {
    const key = (t) => tokenize(t).map((x) => x.key).join(' ');
    let diff = 0;
    uthmani.ayahs.forEach((a, i) => {
      if (key(a.text) !== key(simple.ayahs[i].text)) diff += 1;
    });
    expect(diff / TOTAL_AYAHS).toBeGreaterThan(0.5);
  });
});

describe('أصل المصحف المرفق بالتطبيق', () => {
  it('مُولَّدٌ من النصّ المحفوظ بعينه', () => {
    expect(asset.uthmani).toEqual(uthmani.ayahs.map((a) => a.text));
    expect(asset.simple).toEqual(simple.ayahs.map((a) => a.text));
  });

  it('يحمل أسماء السور وأعداد آياتها من جداول الخادم', () => {
    expect(asset.surahs).toEqual(SURAHS.map(([n, name, page]) => ({
      n, name, ayahs: SURAH_AYAHS[n - 1], page
    })));
  });

  it('يحمل كتلةَ الترخيص', () => {
    expect(asset.license).toMatch(/Creative Commons Attribution/);
  });

  /**
   * البسملةُ مُقحَمةٌ في أوّل كلِّ سورةٍ سوى الفاتحة والتوبة، ويفصلها
   * التطبيقُ بعدد الكلمات. فإن لم تكن بادئةً في سورةٍ واحدة قصّ التطبيقُ
   * من أوّل آيتها كلاماً ليس بسملة — ولا يُرى ذلك إلا بقراءة الشاشة.
   */
  it('البسملةُ بادئةٌ في كلّ سورةٍ سوى الفاتحة والتوبة', () => {
    const bare = (s) => s.replace(
      /[ؗ-ًؚ-ْٖ-ٰٟۖ-ۭ]/g, ''
    );
    const words = asset.basmalaWords;
    expect(words).toBe(4);

    [['uthmani', uthmani], ['simple', simple]].forEach(([, text]) => {
      const basmala = bare(text.ayahs[0].text);
      const offenders = text.ayahs
        .filter((a) => a.ayah === 1 && a.surah !== 1 && a.surah !== 9)
        .filter((a) => bare(a.text.split(' ').slice(0, words).join(' ')) !== basmala)
        .map((a) => `${a.surah}:1`);
      expect(offenders).toEqual([]);
    });
  });
});
