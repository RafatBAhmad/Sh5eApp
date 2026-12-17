#!/usr/bin/env node
/**
 * توليدُ أصل المصحف المرفق بالتطبيق من نصّ تنزيل المحفوظ في الخادم.
 *
 * **ولمَ نصّان لا نصّ واحد؟** لأنّ أحدهما يُعرَض والآخر يُقابَل، ولا
 * يصلح أحدهما مكان الآخر:
 *
 *   - **العثماني** هو ما يراه الطالب: رسمُ مصحف المدينة.
 *   - **الإملائي** هو ما يُقابَل بتلاوته. فمطبّعُ المقابلة يُسقط
 *     التشكيل، والألفُ الخنجرية (ـٰ) تشكيلٌ تسقط معه: «ٱلصِّرَٰطَ»
 *     تصير «الصرط»، والطالبُ يقول «الصراط» — فيُحسَب عليه خطأٌ لم يقع.
 *     وهي في ١٢٪ من كلمات المصحف، وتُفرِّق ٦١٪ من الآيات.
 *
 * والبسملةُ مُقحَمةٌ في أوّل كلِّ سورة إلا التوبة — هكذا يُصدرها تنزيل،
 * وتُترك كما هي: النصُّ يُنقل حرفياً بشرط ترخيصه، والتطبيقُ يفصلها عند
 * العرض والمقابلة لا في الملفّ.
 *
 *   node scripts/build-quran-asset.js
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dataDir = path.join(root, 'backend', 'src', 'data', 'quran');
const outPath = path.join(root, 'mobile', 'assets', 'quran.json');

// eslint-disable-next-line import/no-dynamic-require
const { SURAHS } = require(path.join(root, 'backend', 'src', 'utils', 'surahs.js'));
// eslint-disable-next-line import/no-dynamic-require
const { SURAH_AYAHS } = require(path.join(root, 'backend', 'src', 'utils', 'ayahs.js'));

/** أسطرُ النصّ: `سورة|آية|نصّ`، وما بدأ بـ`#` فكتلةُ الترخيص */
function readText(file) {
  const raw = fs.readFileSync(path.join(dataDir, file), 'utf8');
  const ayahs = [];
  const notice = [];
  for (const line of raw.split('\n')) {
    if (line.startsWith('#')) {
      notice.push(line.replace(/^#\s?/, '').trimEnd());
      continue;
    }
    const match = /^(\d+)\|(\d+)\|(.*)$/.exec(line);
    if (match) ayahs.push({ surah: +match[1], ayah: +match[2], text: match[3].trim() });
  }
  return { ayahs, notice: notice.join('\n').trim() };
}

const uthmani = readText('quran-uthmani.txt');
const simple = readText('quran-simple.txt');

/**
 * التحقّقُ قبل الكتابة — **والمصحفُ لا يُرفَق بالظنّ.**
 *
 * فكلُّ ما يُولَّد يُقابَل بجداول الخادم نفسها: عددُ السور، وعددُ آيات
 * كلِّ سورة، وتطابقُ ترقيم النصّين. وأيُّ اختلافٍ يوقف التوليد ولا
 * يُكتَب أصلٌ ناقص.
 */
function verify() {
  const errors = [];
  if (uthmani.ayahs.length !== simple.ayahs.length) {
    errors.push(`عدد الآيات مختلف: عثماني ${uthmani.ayahs.length}، إملائي ${simple.ayahs.length}`);
  }
  const expected = SURAH_AYAHS.reduce((a, b) => a + b, 0);
  if (uthmani.ayahs.length !== expected) {
    errors.push(`عدد الآيات ${uthmani.ayahs.length} ولا يطابق جدول الخادم ${expected}`);
  }
  if (SURAHS.length !== SURAH_AYAHS.length) {
    errors.push(`جدولا السور مختلفان: ${SURAHS.length} و${SURAH_AYAHS.length}`);
  }
  const counts = new Array(SURAH_AYAHS.length).fill(0);
  uthmani.ayahs.forEach((a, i) => {
    counts[a.surah - 1] += 1;
    const other = simple.ayahs[i];
    if (!other || other.surah !== a.surah || other.ayah !== a.ayah) {
      errors.push(`ترقيم النصّين افترق عند ${a.surah}:${a.ayah}`);
    }
  });
  counts.forEach((n, i) => {
    if (n !== SURAH_AYAHS[i]) {
      errors.push(`سورة ${i + 1}: ${n} آية في النصّ و${SURAH_AYAHS[i]} في جدول الخادم`);
    }
  });
  if (!uthmani.notice || !simple.notice) {
    errors.push('كتلةُ الترخيص مفقودة من أحد النصّين — ولا يُرفَق نصٌّ بلا ترخيصه');
  }
  // **والبسملةُ تُفصَل بالقياس لا بالتقدير.**
  //
  // وهي مُقحَمةٌ في أوّل كلِّ سورةٍ سوى التوبة، ويفصلها التطبيقُ بطول
  // بادئةٍ يحسبه هذا المولِّد — لا بقصٍّ عند أوّل أربع كلمات ولا بمطابقة
  // نصّ الفاتحة حرفياً. **وذلك لأنّ المطابقة الحرفية تنكسر**: في التين
  // والقدر تُكتب «بِّسْمِ» بشدّةٍ على الباء — إدغامُ ما قبلها، وتنزيل
  // يُثبته في نصّه. فتُقابَل الكلماتُ مجرّدةً من التشكيل.
  [['عثماني', uthmani], ['إملائي', simple]].forEach(([label, text]) => {
    const bare = (s) => s.replace(/[ؗ-ًؚ-ْٖ-ٰٟۖ-ۭ]/g, '');
    const basmalaWords = bare(text.ayahs[0].text).split(' ').length;
    text.ayahs.forEach((a) => {
      if (a.ayah !== 1 || a.surah === 1 || a.surah === 9) return;
      const head = a.text.split(' ').slice(0, basmalaWords).join(' ');
      if (bare(head) !== bare(text.ayahs[0].text)) {
        errors.push(`${label}: البسملة ليست بادئةً في ${a.surah}:1`);
      }
    });
  });
  if (errors.length) {
    process.stderr.write(`${errors.slice(0, 10).join('\n')}\n`);
    process.exit(1);
  }
}

verify();

const payload = {
  version: '1.1',
  generatedFrom: 'backend/src/data/quran/*.txt',
  // تُرفَق كتلةُ الترخيص في الأصل نفسه: شرطُ تنزيل أن تُنقَل مع كلّ
  // ملفٍّ يحمل النصَّ أو جزءاً منه
  license: uthmani.notice,
  // عددُ كلمات البسملة المُقحَمة في أوّل كلِّ سورةٍ سوى الفاتحة والتوبة
  // — بها يفصلها التطبيقُ عن الآية الأولى، وقد تُحقّق منها أعلاه
  basmalaWords: uthmani.ayahs[0].text.split(' ').length,
  surahs: SURAHS.map(([n, name, page]) => ({
    n,
    name,
    ayahs: SURAH_AYAHS[n - 1],
    page
  })),
  uthmani: uthmani.ayahs.map((a) => a.text),
  simple: simple.ayahs.map((a) => a.text)
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(payload)}\n`, 'utf8');

const size = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
process.stdout.write(
  `أصل المصحف: ${payload.surahs.length} سورة و${payload.uthmani.length} آية `
  + `(نصّ تنزيل ${payload.version}، ${size} ميغابايت) `
  + `→ ${path.relative(process.cwd(), outPath)}\n`
);
