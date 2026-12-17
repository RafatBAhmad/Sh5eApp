/**
 * تصنيفُ البنك الدولي للدخل — **شرطٌ في رخصة نموذج التجويد لا ترفٌ.**
 *
 * رخصةُ «معلّم القرآن» (QML 1.0 §2.3(b)) تُلزم من أخذ أجراً على الوصول
 * أن يكون المجّانُ **تلقائياً، بلا طلبٍ من المستخدم ولا تحقّقٍ من
 * حاله**، لسكّان الاقتصادات التي يصنّفها البنك الدولي «منخفضة الدخل» أو
 * «متوسطة الدخل الدنيا»، **بالتصنيف النافذ يومَ الوصول**.
 *
 * **ولذلك لا تُكتَب القائمةُ في الشيفرة وحدها.** «يومَ الوصول» تعني أنّ
 * قائمةً مكتوبةً تصير مخالفةً في أوّل تموزٍ يُعيد فيه البنكُ التصنيف:
 * بلدٌ هبط ولا يأخذ المجّان. فتُقرأ من البنك نفسِه وتُحفَظ في الذاكرة
 * يوماً، وتُكتَب هنا نسخةٌ مؤرَّخةٌ تُستعمل إن تعذّرت القراءة.
 *
 * **والإخفاقُ يُفتَح لا يُغلَق**: من تعذّر عليه معرفةُ بلد المستخدم أو
 * قراءةُ التصنيف أعطاه المجّان. ومنعُ مستحقٍّ مخالفةٌ للرخصة، وإعطاءُ
 * غيرِ مستحقٍّ كرمٌ لا مخالفة.
 */

const logger = require('../utils/logger');

/** مصدرُ التصنيف — عامٌّ بلا مفتاح */
const SOURCE = 'https://api.worldbank.org/v2/country?format=json&per_page=400';

/** رمزا التصنيفين اللذين يُعطيان المجّان */
const FREE_TIERS = new Set(['LIC', 'LMC']);

/**
 * نسخةٌ مؤرَّخة، قُرئت من البنك الدولي في ١٧ ديسمبر ٢٠٢٦ (٧٢ اقتصاداً).
 *
 * وهي احتياطٌ لا أصل: تُستعمل إن تعذّرت القراءة الحيّة، وتَقدُم كلَّ
 * عامٍ فتُراجَع عند تحديث التصنيف (أوّل تموز عادةً).
 */
const SNAPSHOT = new Set([
  'AF', 'AO', 'BD', 'BF', 'BI', 'BJ', 'BO', 'BT', 'CD', 'CF', 'CG', 'CI',
  'CM', 'DJ', 'EG', 'ER', 'ET', 'GH', 'GM', 'GN', 'GW', 'HN', 'HT', 'IN',
  'KE', 'KG', 'KH', 'KI', 'KM', 'KP', 'LA', 'LB', 'LR', 'LS', 'MA', 'MG',
  'ML', 'MM', 'MR', 'MW', 'MZ', 'NA', 'NE', 'NG', 'NI', 'NP', 'PG', 'PK',
  'PS', 'RW', 'SB', 'SD', 'SL', 'SN', 'SO', 'SS', 'ST', 'SY', 'SZ', 'TD',
  'TG', 'TJ', 'TL', 'TN', 'TZ', 'UG', 'UZ', 'VE', 'VU', 'YE', 'ZM', 'ZW'
]);

const SNAPSHOT_DATE = '2026-12-17';

/** تُقرأ مرّةً في اليوم: التصنيفُ يتغيّر مرّةً في العام */
const TTL_MS = 24 * 60 * 60 * 1000;

const TIMEOUT_MS = 10 * 1000;

let cache = null;
let cachedAt = 0;
let inFlight = null;

/** رموزُ الاقتصادات المجّانية من البنك الدولي — أو `null` إن تعذّرت */
async function fetchTiers() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(SOURCE, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    const rows = Array.isArray(body) && Array.isArray(body[1]) ? body[1] : [];
    const codes = new Set();
    rows.forEach((row) => {
      const code = String(row?.iso2Code || '').trim().toUpperCase();
      const tier = String(row?.incomeLevel?.id || '').trim().toUpperCase();
      if (code.length === 2 && FREE_TIERS.has(tier)) codes.add(code);
    });
    // ردٌّ بلا اقتصادٍ واحدٍ ليس تصنيفاً: شكلُ الردّ تغيّر أو جاء ناقصاً،
    // فتُستعمل النسخةُ المؤرَّخة ولا يُبنى على فراغ
    if (codes.size === 0) throw new Error('قائمةٌ فارغة');
    return codes;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * قائمةُ الاقتصادات المجّانية، حيّةً إن أمكن ومؤرَّخةً إن تعذّر.
 *
 * ولا تُقرأ مرّتين معاً: الطلباتُ المتزامنة تنتظر قراءةً واحدة.
 */
async function freeRegions() {
  // وفي الاختبارات النسخةُ المؤرَّخة وحدَها: شبكةٌ تُنادى في كل طلبٍ
  // تُبطئ الاختبارَ وتجعل نتيجتَه رهنَ خادمٍ بعيد
  if (process.env.NODE_ENV === 'test') return SNAPSHOT;

  const fresh = cache && Date.now() - cachedAt < TTL_MS;
  if (fresh) return cache;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const codes = await fetchTiers();
      cache = codes;
      cachedAt = Date.now();
      return codes;
    } catch (error) {
      logger.warn('World Bank income classification unavailable', {
        error: error.message,
        fallback: SNAPSHOT_DATE
      });
      // ولا تُحفَظ النسخةُ المؤرَّخة في المخزن: تُعاد المحاولةُ في
      // الطلب التالي، فلا تبقى قائمةٌ قديمةً يوماً كاملاً لعطلٍ لحظة
      return SNAPSHOT;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/**
 * أيستحقُّ صاحبُ هذا البلد المجّانَ تلقائياً؟
 *
 * و`null` أو ما لا يُفهَم يُعطى المجّان: الرخصةُ تقول إن تعذّر تحديدُ
 * الموضع فالسبيلُ الثاني (الإقرار الذاتي) واجبٌ عرضُه — ونحن نُعطيه
 * ابتداءً، فهو أحوطُ وأقلُّ سؤالاً للناس.
 */
async function isFreeRegion(regionCode) {
  const code = String(regionCode || '').trim().toUpperCase();
  if (code.length !== 2) return true;
  const codes = await freeRegions();
  return codes.has(code);
}

module.exports = {
  isFreeRegion,
  freeRegions,
  SNAPSHOT,
  SNAPSHOT_DATE,
  FREE_TIERS,
  SOURCE
};
