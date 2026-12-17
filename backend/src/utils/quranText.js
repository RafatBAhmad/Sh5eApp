/**
 * نصُّ المصحف في الخادم — **يُقرأ مرّةً ويبقى.**
 *
 * والأصلُ هنا هو الأصل: ملفّا تنزيل المحفوظان في `src/data/quran/`، لا
 * `mobile/assets/quran.json` المولَّدُ منهما. فالمولَّدُ أصلٌ للتطبيق
 * قد يُحذَف من المستودع يوماً ويُبنى في CI، والخادمُ لا يتعلّق بما
 * يُبنى لغيره.
 *
 * **والعثمانيُّ وحدَه ما يُقرأ من هنا.** فهو الذي فيه علامةُ المدّ
 * (ـٓ) التي يقوم عليها بابُ التجويد كلُّه، والإملائيُّ لا علامةَ فيه.
 * وما يُقابَل بتلاوة الطالب شأنٌ آخر يتكفّل به التطبيق.
 */

const fs = require('fs');
const path = require('path');
const { SURAH_AYAHS, SURAH_FIRST_AYAH } = require('./ayahs');

const DATA_DIR = path.join(__dirname, '..', 'data', 'quran');

/** كلماتُ البسملة المُقحَمة في أوّل كل سورة سوى التوبة */
const BASMALA_WORDS = 4;

let ayahs = null;

/**
 * أسطرُ تنزيل: `سورة|آية|نصّ`، وما بدأ بـ`#` فكتلةُ الترخيص.
 *
 * ويُحمَّل عند أوّل طلبٍ لا عند `require`: مَن لا يسمّع لا يُحمَّل في
 * ذاكرته ميغابايتٌ ونصف، وبدءُ الخادم لا يُثقَل بقراءةِ ملفٍّ قد لا
 * يُستعمل في عمره.
 */
function load() {
  if (ayahs) return ayahs;
  const raw = fs.readFileSync(path.join(DATA_DIR, 'quran-uthmani.txt'), 'utf8');
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const parts = line.split('|');
    if (parts.length < 3) continue;
    out.push(parts.slice(2).join('|').trim());
  }
  if (out.length !== 6236) {
    throw new Error(`نصُّ المصحف ناقص: ${out.length} آية لا ٦٢٣٦`);
  }
  ayahs = out;
  return ayahs;
}

/**
 * نصُّ آيةٍ بالرسم العثماني، مفصولةً عنها البسملةُ المُقحَمة.
 *
 * والفصلُ بعددِ الكلمات لا بمطابقةِ نصّ الفاتحة: التينُ والقدرُ
 * تُكتبان «بِّسْمِ» بشدّةٍ إدغاماً، فمن قابل الحروفَ ظنّ أن لا بسملةَ
 * فيهما فأبقاها في النصّ المطلوب تلاوتُه.
 */
function ayahText(surah, ayah) {
  const all = load();
  const s = Number(surah);
  const a = Number(ayah);
  if (!(s >= 1 && s <= 114)) throw new Error('رقم السورة خارج المصحف');
  if (!(a >= 1 && a <= SURAH_AYAHS[s - 1])) throw new Error('رقم الآية خارج السورة');

  let text = all[SURAH_FIRST_AYAH[s - 1] + a - 2];
  if (a === 1 && s !== 1 && s !== 9) {
    const words = text.split(/\s+/);
    if (words.length > BASMALA_WORDS) {
      text = words.slice(BASMALA_WORDS).join(' ');
    }
  }
  return text;
}

/**
 * كلماتُ مقطعٍ من المصحف بالرسم العثماني، متتابعةً بلا فواصلِ آيات.
 *
 * وبلا أرقامِ آياتٍ بينها عمداً: المقابلةُ والتوقيتُ يعملان على
 * الكلمات، ورقمٌ دسّ بينها صار كلمةً تُحسَب على الطالب أنه لم يتلُها.
 */
function uthmaniWords(surah, from, to) {
  const start = Math.min(Number(from), Number(to));
  const end = Math.max(Number(from), Number(to));
  const words = [];
  for (let a = start; a <= end; a += 1) {
    ayahText(surah, a).split(/\s+/).forEach((word) => {
      if (word) words.push(word);
    });
  }
  return words;
}

module.exports = {
  ayahText,
  uthmaniWords,
  BASMALA_WORDS
};
