/**
 * ساعةُ الدار لا ساعةُ الخادم.
 *
 * الدارُ تكتب مواعيدها بساعتها: «الأحد ٦:٠٠ م» — ستٌّ بتوقيت الرياض أو
 * دمشق، لا بتوقيت الحاسوب الذي يعمل عليه الخادم. والخوادمُ المستضافة
 * تعمل على UTC في الغالب، فمن قرأ ساعتَه ظنّ الثالثةَ عصراً سادسةً
 * مساءً — **وأخطأ بمقدار فرق التوقيت في كل موعد**.
 *
 * وهذا ما كان: تذكيرُ الحلقة يُرسَل بعد الموعد بثلاث ساعات في دارٍ على
 * UTC+3، فيصل الطالبَ الساعةَ الثامنةَ مساءً يقول له «تبدأ حلقتك بعد
 * ساعة (18:00)» — وقد انقضت.
 *
 * والحقلُ موجودٌ في نموذج الدار منذ اليوم الأول (`settings.timezone`،
 * وافتراضُه `Asia/Riyadh`) ولم يكن أحدٌ يقرؤه.
 *
 * ولا حزمةَ خارجية: `Intl` في Node يحمل جداول المناطق كلَّها.
 *
 * **ولا يُستدعى من هذا الملفّ نموذجٌ أبداً.** فالنماذجُ تقرأ منه، فلو
 * قرأ منها لَدار الاستدعاءُ على نفسه — ودورانُ الاستدعاء في CommonJS
 * لا يرمي خطأً: يُسلِّم كائناً نصفَ مبنيٍّ، فيُقرأ `undefined` موضعَ
 * رقمٍ أو قائمةٍ **بلا بيان**. وعليه فحصٌ في `meetingDates.test.js`.
 */

// والمُسجِّلُ أداةٌ لا نموذج، فلا دورانَ في استدعائه
const logger = require('./logger');

/**
 * **منطقةُ الدار حين لا تُكتَب في إعداداتها.**
 *
 * وموضعُها ههنا لا في النموذج ولا في المناول: هذا الملفُّ يملك شأنَ
 * المناطق، ومنه يأخذ النموذجُ افتراضَ حقله والمناولُ ما يرجع إليه عند
 * التعذُّر. ولو كُتبت في موضعين ثمّ بُدِّل أحدُهما لَقرأت الدارُ يومَها
 * بمنطقةٍ ونُسبت مواعيدُها إلى أخرى — **ولا يُرى ذلك خطأً**: مواعيدُ
 * تامّةُ الصورة مُزاحةٌ بفرق التوقيت.
 */
const DEFAULT_TZ = 'Asia/Riyadh';

/** الأيامُ بترتيب `Date.getDay` — الأحدُ أوّلها */
const DAYS = [
  'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'
];

const SHORT = {
  Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6
};

/** ما تحقّق من المناطق — لا يُبنى المُنسِّق في كل دورة لكل دار */
const cache = new Map();

const formatterFor = (timeZone) => {
  if (cache.has(timeZone)) return cache.get(timeZone);
  let fmt = null;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    /**
     * **منطقةٌ لا يعرفها النظام تُعامَل معاملةَ UTC ولا تُسقِط الدورة
     * — ولكنّها تُقال.**
     *
     * فسقوطُ الدورة أسوأُ: تذكيراتُ الدار كلِّها تتوقّف لأنّ حرفاً
     * زائداً كُتب في إعداداتها. **لكنّ الصمتَ عليها هو العطبُ الأوّل
     * عائداً**: دارٌ في `Asia/Hebron` تُكتَب `Asia/Hebrn` فتُقرأ
     * ساعتُها UTC، فيُرسَل تذكيرُها بفرق التوقيت — وهو عينُ ما كُتب
     * هذا الملفُّ لإصلاحه. ولا يُرى في شيء: مواعيدُ تامّةُ الصورة
     * مُزاحَة.
     *
     * **ويُقال مرّةً لا في كلّ دورة**: `cache` تحفظ `null` فلا يُعاد
     * البناءُ — ولو قيل في كلّ نداءٍ لَغرق السجلُّ فلم يُقرأ.
     */
    logger.warn('Unknown IANA timezone, falling back to UTC:', { timeZone });
    fmt = null;
  }
  cache.set(timeZone, fmt);
  return fmt;
};

/**
 * الوقتُ في منطقة الدار.
 *
 * @param {Date} date اللحظة
 * @param {string} timeZone منطقةٌ بصيغة IANA («Asia/Riyadh»)
 * @returns {{dayName:string, dayIndex:number, minutes:number, ymd:string}}
 *   `minutes` دقائقُ اليوم منذ منتصف ليل الدار، و`ymd` تاريخُها التقويمي.
 */
function zonedNow(date = new Date(), timeZone = 'UTC') {
  const fmt = formatterFor(timeZone);
  if (!fmt) {
    const idx = date.getUTCDay();
    return {
      dayName: DAYS[idx],
      dayIndex: idx,
      minutes: date.getUTCHours() * 60 + date.getUTCMinutes(),
      ymd: date.toISOString().slice(0, 10)
    };
  }

  const parts = {};
  for (const p of fmt.formatToParts(date)) parts[p.type] = p.value;

  // «٢٤» تقع عند منتصف الليل في بعض النسخ — والمقصود صفر
  const hour = Number(parts.hour) % 24;
  const minute = Number(parts.minute);
  const idx = SHORT[parts.weekday] ?? date.getUTCDay();

  return {
    dayName: DAYS[idx],
    dayIndex: idx,
    minutes: hour * 60 + minute,
    ymd: `${parts.year}-${parts.month}-${parts.day}`
  };
}

/**
 * منتصفُ ليل اليوم التقويمي للدار، مكتوباً منتصفَ ليل UTC.
 *
 * فالتواريخ في المستودع تقويميةٌ محضة (يومٌ بلا ساعة): يومُ الإلغاء،
 * ويومُ الجلسة. وتُكتب منتصفَ ليل UTC اصطلاحاً. والمقصودُ يومُ الدار
 * لا يومُ الخادم — ومن خلط بينهما بحث عن إلغاءِ يومٍ في يومٍ آخر،
 * **فأرسل تذكيراً للقاءٍ أُلغي.**
 *
 * @param {number} [shiftDays] بالإزاحة يُؤخَذ الغدُ أو الأمس
 */
function zonedDayStart(date = new Date(), timeZone = 'UTC', shiftDays = 0) {
  const { ymd } = zonedNow(date, timeZone);
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + shiftDays));
}

module.exports = {
  zonedNow,
  zonedDayStart,
  DAYS,
  DEFAULT_TZ
};
