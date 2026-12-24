const adhan = require('adhan');

/**
 * حسابُ مواقيت الصلاة — ليعرف المنبّهُ متى العصرُ بنفسه.
 *
 * ولمَ لم تُحسب من قبل؟ لأنّ المنبّه كان يأخذ الساعة بيد صاحبه، وكُتب
 * في النموذج أنّ المواقيت «بابٌ مستقلّ إن أُريد لاحقاً». وقد أُريد:
 * العصرُ يتقدّم ويتأخّر كلَّ يوم، فمن كتب ساعته بيده كتبها خطأً بعد
 * أسبوعين.
 *
 * **والحسابُ في الخادم لا في التطبيق**، وهذا ليس اختياراً للراحة:
 * الدورةُ التي تُطلق المنبّهات تجري في الخادم كلَّ دقيقة، فلو حُسب
 * الوقتُ في التطبيق لَلزم أن يُرسله كلَّ ليلة — ومن أغلق هاتفه ليلةً
 * فاته الفجر.
 *
 * **ولا يُحسب بمعادلةٍ من عندنا.** المستعمَل `adhan` (رخصة MIT، من
 * Batoul Apps) وهو المحرّك نفسه الذي تقوم عليه تطبيقاتُ المواقيت
 * المعروفة. وخطأُ دقيقةٍ في الفجر ليس خطأً هيّناً، فلا موضعَ هنا
 * لمعادلةٍ تُكتب باليد وتُراجَع بالظنّ.
 */

/** الصلواتُ التي لها وقتٌ محسوب — و`custom` ليست منها فلا تُحسب */
const COMPUTABLE = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

/**
 * طرائقُ الحساب المعروضة.
 *
 * والطريقةُ ليست تفصيلاً تقنيّاً: زاويةُ الفجر تفرّق بين الطرائق
 * بعشرين دقيقةً وأكثر في البلد الواحد. فتُعرض على صاحبه باسم الجهة
 * التي يعرفها لا بالزاوية — «دائرة الإفتاء» لا «١٨ درجة».
 */
const METHODS = {
  jordan: {
    label: 'دائرة الإفتاء الأردنية (الأردن وفلسطين)',
    // ١٨/١٨ — وهي المعتمدةُ في الأردن وفلسطين، ولا اسمَ لها في المكتبة
    build: () => new adhan.CalculationParameters('Other', 18, 18)
  },
  mwl: {
    label: 'رابطة العالم الإسلامي',
    build: () => adhan.CalculationMethod.MuslimWorldLeague()
  },
  egypt: {
    label: 'الهيئة المصرية العامة للمساحة',
    build: () => adhan.CalculationMethod.Egyptian()
  },
  ummAlQura: {
    label: 'أم القرى (مكة المكرمة)',
    build: () => adhan.CalculationMethod.UmmAlQura()
  },
  karachi: {
    label: 'جامعة العلوم الإسلامية بكراتشي',
    build: () => adhan.CalculationMethod.Karachi()
  },
  dubai: {
    label: 'الإمارات',
    build: () => adhan.CalculationMethod.Dubai()
  },
  kuwait: {
    label: 'الكويت',
    build: () => adhan.CalculationMethod.Kuwait()
  },
  qatar: {
    label: 'قطر',
    build: () => adhan.CalculationMethod.Qatar()
  },
  turkey: {
    label: 'تركيا (رئاسة الشؤون الدينية)',
    build: () => adhan.CalculationMethod.Turkey()
  },
  northAmerica: {
    label: 'أمريكا الشمالية (ISNA)',
    build: () => adhan.CalculationMethod.NorthAmerica()
  },
  moonsighting: {
    label: 'المرصد العالمي (أوروبا وأمريكا)',
    build: () => adhan.CalculationMethod.MoonsightingCommittee()
  },
  tehran: {
    label: 'طهران',
    build: () => adhan.CalculationMethod.Tehran()
  }
};

const METHOD_KEYS = Object.keys(METHODS);

/** مذهبُ حساب العصر — والفرقُ بينهما ساعةٌ تقريباً، فلا يُهمَل */
const MADHABS = ['shafi', 'hanafi'];

const MADHAB_LABELS = {
  shafi: 'الجمهور (الشافعي ومالك وأحمد)',
  hanafi: 'الحنفي'
};

/**
 * بناءُ معاملات الحساب — بطريقةٍ ومذهبٍ يُصحَّحان إن جاءا غريبين.
 *
 * ولا يُرمى خطأٌ على طريقةٍ مجهولة: منبّهٌ محفوظٌ من إصدارٍ قديم لا
 * يُترك بلا رنين لأن اسم طريقته تبدّل — يُردُّ إلى الافتراض ويرنّ.
 */
function buildParams({ method = 'jordan', madhab = 'shafi' } = {}) {
  const entry = METHODS[method] || METHODS.jordan;
  const params = entry.build();
  params.madhab = madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  return params;
}

/**
 * مواقيتُ يومٍ كاملٍ في موضعٍ — لحظاتٌ مطلقة (UTC) لا ساعاتُ حائط.
 *
 * و`localDate` يومُ صاحبه هو ("YYYY-MM-DD") لا يومُ الخادم: الخادمُ قد
 * يكون في قارّةٍ أخرى فيسبقه بيومٍ أو يتأخّر عنه.
 *
 * ويُبنى التاريخُ بـ`new Date(y, m, d, 12)` قصداً: المكتبةُ تقرأ أجزاءه
 * بتوقيت الخادم المحلّي، فالظهيرةُ تضمن أن يُقرأ اليومُ نفسُه مهما كان
 * توقيتُ الخادم أو انتقالُ التوقيت الصيفي عنده.
 */
function timesForDay({ latitude, longitude, localDate, method, madhab }) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(localDate || ''));
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  const coords = new adhan.Coordinates(Number(latitude), Number(longitude));
  const times = new adhan.PrayerTimes(coords, date, buildParams({ method, madhab }));

  const out = {};
  for (const prayer of COMPUTABLE) {
    const at = times[prayer];
    // في خطوط العرض العالية قد لا يكون للفجر وقتٌ أصلاً — فتأتي `Invalid`
    out[prayer] = at instanceof Date && !Number.isNaN(at.getTime()) ? at : null;
  }
  out.sunrise = times.sunrise instanceof Date && !Number.isNaN(times.sunrise.getTime())
    ? times.sunrise
    : null;
  return out;
}

/**
 * دقائقُ صلاةٍ من منتصف ليل صاحبه — وهي ما تقيس عليه الدورة.
 *
 * والإزاحةُ تُضاف هنا: «قبل الفجر بعشر دقائق» إزاحةٌ سالبة.
 *
 * @returns {number|null} 0..1439، أو null إن لم يكن للصلاة وقت
 */
function localMinutesOfPrayer({
  prayer,
  latitude,
  longitude,
  localDate,
  utcOffsetMinutes = 0,
  method,
  madhab,
  offsetMinutes = 0
}) {
  if (!COMPUTABLE.includes(prayer)) return null;
  const times = timesForDay({ latitude, longitude, localDate, method, madhab });
  if (!times || !times[prayer]) return null;

  const shifted = new Date(
    times[prayer].getTime()
    + (Number(utcOffsetMinutes) || 0) * 60000
    + (Number(offsetMinutes) || 0) * 60000
  );
  const minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();

  // إزاحةٌ قد تعبر منتصف الليل (عشاءٌ متأخّرٌ + ساعة) — فتُلفّ ولا تُرمى
  return ((minutes % 1440) + 1440) % 1440;
}

/** "HH:MM" من دقائق — للعرض على صاحبه */
function formatMinutes(minutes) {
  if (minutes == null) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

module.exports = {
  METHODS,
  METHOD_KEYS,
  MADHABS,
  MADHAB_LABELS,
  COMPUTABLE,
  buildParams,
  timesForDay,
  localMinutesOfPrayer,
  formatMinutes
};
