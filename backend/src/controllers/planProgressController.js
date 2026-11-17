const mongoose = require('mongoose');
const StudyPlan = require('../models/StudyPlan');
const PlanProgress = require('../models/PlanProgress');
const Group = require('../models/Group');
const Institute = require('../models/Institute');
const User = require('../models/User');
const Recitation = require('../models/Recitation');
const logger = require('../utils/logger');
const { canViewStudent } = require('../utils/studentScope');
const { pageAyahs, pageOfAyah } = require('../utils/ayahs');

// وصفُ مقرَّر اللقاء — مشتركٌ مع كشف الحضور في `planLabel`، فلا يقول
// أحدُهما «الصفحة ٥٤٢ — المجادلة» ويقول الآخرُ «الصفحة ٥٤٢»
const { surahsOf: labelOf } = require('../utils/planLabel');
const { zonedNow, DEFAULT_TZ } = require('../utils/zonedTime');
const { halfSteps } = require('../utils/pageLines');
const { meetingDates, dayName } = require('../utils/meetingDates');
const {
  generateSchedule,
  pageSequence,
  cycleSequence,
  cycleVessel,
  memorizedSpan,
  partOfPage,
  partFirstPage,
  partLastPage,
  toPageRange,
  paceFor,
  UNIT_MAX
} = require('../utils/planSchedule');

/**
 * **أيامُ لقاءات الخطة — وأيامُ الحلقة إن لم تكن لها أيام.**
 *
 * فحلقةٌ دوامُها السبت قد يكون لأحد طلابها خطّةٌ فردية ثلاثاءَ
 * وخميساً. وكانت الأيامُ للحلقة وحدَها، فتُؤرَّخ بطاقاتُه بالسبوت وهو
 * لا يحضر فيها.
 *
 * **والخلوُّ يعني «أيامَ حلقتي» لا «لا أيامَ لي»**: فالخططُ القائمةُ
 * كلُّها بلا أيام.
 */
const meetingDaysOf = (plan, group) => {
  const own = Array.isArray(plan?.term?.days) ? plan.term.days : [];
  return own.length ? own : (group?.schedule || []);
};

/**
 * **جداولُ حلقاتِ هذه الجداول، كلُّ حلقةٍ بمعرّفها.**
 *
 * **ولا تُؤخَذ حلقةٌ واحدةٌ للجميع**: الطالبُ يكون في حلقتين، فلو
 * قُرئت أيامُ أوّلِ حلقةٍ لكلّ جداوله لَحُسب لقاءُ اليوم في الثانية
 * على تقويم الأولى — وهو درجُ الخطة بعينه، عائداً من بابٍ آخر. ولا
 * يُخطئ خطأً يُرى: رقمُ لقاءٍ صحيحُ الصورة في غير موضعه.
 *
 * @returns {Promise<Map<string, object>>} خالية إن لم تكن لها حلقات
 */
async function groupsOf(docs = []) {
  const ids = [...new Set(docs.map((d) => d.group).filter(Boolean).map(String))];
  if (ids.length === 0) return new Map();
  const groups = await Group.find({ _id: { $in: ids } })
    .select('schedule').lean();
  return new Map(groups.map((g) => [String(g._id), g]));
}

/**
 * تاريخُ اليوم بتقويم الدار (`YYYY-MM-DD`).
 *
 * **ولا يُقرأ من ساعة الخادم**: الخوادمُ المستضافةُ تعمل على UTC،
 * والدارُ في `Asia/Hebron` أو `Asia/Riyadh`. ولقاءُ المساء يقع في
 * اليوم التالي بتوقيت الخادم في بعض المناطق، فيُنسَب تسميعُ الثلاثاء
 * إلى الأربعاء — ويُكتب في لقاءٍ ليس لقاءَه.
 *
 * **وتعذُّرُ قراءةِ المنطقة يرجع إلى الافتراض لا إلى `null`.** فالرجوعُ
 * إلى `null` يُعيد «أوّلَ معلَّق» — وهو الدرجُ الدائم الذي يُصلحه هذا
 * كلُّه. والافتراضُ عينُ ما يُعمَل به حين لا تُكتَب المنطقةُ في
 * إعدادات الدار، فغايةُ خطئه يومٌ على حدٍّ لا تأخُّرٌ أبديّ.
 */
async function instituteToday(instituteId) {
  let tz = DEFAULT_TZ;
  try {
    const inst = await Institute.findById(instituteId)
      .select('settings.timezone').lean();
    tz = inst?.settings?.timezone || DEFAULT_TZ;
  } catch (error) {
    // ومعه معرّفُ الدار: الخطأُ بلا صاحبه لا يُتبَّع، والأثرُ أنّ
    // تلك الدارَ وحدَها تقرأ يومَها بمنطقةٍ ليست منطقتَها
    logger.error('Error reading institute timezone:', {
      institute: String(instituteId), error: error.message
    });
  }
  // و`zonedNow` تتدبّر المنطقةَ التي لا يعرفها النظام بنفسها
  return zonedNow(new Date(), tz).ymd;
}

/**
 * **رقمُ لقاء اليوم** — و`null` لما ليس يومَ لقاءٍ في هذا الجدول.
 *
 * وكان التسميعُ يُكتَب في **أوّل لقاءٍ معلَّق** أيّاً كان تاريخُه. فمن
 * انضمّ إلى الدار في منتصف الفصل وجد أمامه لقاءاتٍ مضت تواريخُها ولم
 * تُعقَد له، فيُسمّع في العشرين من الشهر ويُكتب تسميعُه في اللقاء
 * المؤرَّخ أوّلَه — **فتبقى خطّتُه متأخّرةً عنه بقدر ما فاته، أبداً**.
 *
 * وليست علّةَ المنضمِّ حديثاً وحدَه: كلُّ لقاءٍ غاب عنه ولم يُسجَّل
 * غيابُه يُزيح كلَّ ما بعده لقاءً إلى الوراء.
 *
 * فصار تسميعُ اليوم يُكتَب في **لقاء تاريخه**، وتبقى المواضي معلَّقةً
 * يستدركها الشيخُ أو يُسجّلها غياباً.
 *
 * **ويومٌ ليس من أيام الجدول يرجع إلى أوّل معلَّق** — وهو الصواب في
 * جلسة الاستدراك: من جمع لطالبه ما فاته في يومٍ غيرِ يومه فأوّلُ ما
 * فاته هو المقصود.
 *
 * **والمقايسةُ بين تقويمين، فليُعلَم أصلُها**: `meetingDates` تردُّ
 * تواريخَ منتصفِ ليلٍ بتوقيت UTC — تُسوّيها `utcDay` كذلك أيّاً كانت
 * ساعةُ `startDate` المحفوظة — فيُقرأ يومُها بـ`toISOString`. و`today`
 * يومُ الدار بمنطقتها. فهما يومان تقويميّان لا لحظتان، والمقايسةُ
 * بينهما صحيحة.
 *
 * **وما يُزيحها** هو أن تُحفَظ `startDate` بساعةٍ تُخرجها من يومها:
 * بدءٌ محفوظٌ `٢٠٢٦-١٠-٠١T٢١:٠٠Z` مقصودُه الثاني من تشرين في دارٍ على
 * UTC+3، وتقرؤه `utcDay` الأوّلَ. وذلك شأنُ ما يَكتب التاريخَ لا شأنُ
 * هذا — ومنتقي التاريخ في التطبيق يُرسل منتصفَ الليل.
 *
 * @param {string} today تاريخُ اليوم بتقويم الدار (`YYYY-MM-DD`)
 */
function todayMeetingIndex({ startDate, endDate, days, count, today } = {}) {
  // حارسٌ على ما لا يقع: `instituteToday` ترجع إلى منطقةٍ افتراضيةٍ ولا
  // تردُّ فارغاً، فلا يُنادى هذا إلّا من الفحص. وبلا تاريخِ يومٍ لا
  // يُطابِقه شيءٌ على كلّ حال
  if (!today) return null;
  const dates = meetingDates({ startDate, endDate, days, count });
  const at = dates.findIndex((d) => d.toISOString().slice(0, 10) === today);
  return at < 0 ? null : at + 1;
}

/**
 * **حدودُ الفصل وأيامُه لجدولٍ بعينه** — من الجدول، وإلّا من خطّته.
 *
 * ويُجمَع في موضعٍ واحد لأنّ `getMeetings` و`getNextItems` كانتا
 * تبنيانها بعينها كلٌّ على حدة، فمن بدّل القاعدةَ في إحداهما افترقتا:
 * شاشةٌ تُؤرِّخ اللقاءات وشاشةٌ تُملي مادّةَ اليوم، فتقول إحداهما
 * «اللقاء ٦» وتقول الأخرى مادّةَ الثالث.
 */
const termOf = (doc, group) => ({
  startDate: doc?.startDate || doc?.plan?.startDate || null,
  endDate: doc?.endDate || doc?.plan?.endDate || null,
  days: meetingDaysOf(doc?.plan, group)
});

/**
 * **اللقاءُ الذي يُعمَل عليه اليومَ من بين المعلَّقات.**
 *
 * وترتيبُه على ثلاثٍ، لا ثانيةَ لها إلّا بعد الأولى:
 *
 * ١. **لقاءُ اليوم** إن كان معلَّقاً — وهو المقصود.
 * ٢. فإن كان قد سُجّل: **أوّلُ معلَّقٍ بعده** إن وُجد.
 * ٣. وإلّا — وليس يومَ لقاءٍ أصلاً، أو سُجّل ولا معلَّقَ بعده —
 *    فأقدمُ معلَّق.
 *
 * **وعلّةُ الثانية**: من سجّل تسميعَ اليوم ثمّ عاد إلى الشاشة يجد
 * مادّةَ لقاءٍ مضى ولم يُستدرَك، وقد سُجِّل يومُه في موضعه.
 *
 * **وعلّةُ الثالثة أنّها ليست درجاً**: الدرجُ أن يُترَك ما أمامه
 * ويُرجَع إلى ما وراءه، وههنا لا «أمام». ولو رُدّ فارغاً لَاختفى
 * الجدولُ من الشاشة وفيه ما لم يُسمَّع.
 *
 * @param {Array<{index:number,status:string}>} items لقاءاتُ الجدول
 * @param {number|null} at رقمُ لقاء اليوم — و`null` لمن ليس يومُه
 */
function workingItem(items = [], at = null) {
  const open = (i) => !!i && i.status === 'pending';
  const todays = at ? items.find((i) => i.index === at) : null;
  if (open(todays)) return todays;
  // وسُجّل لقاءُ اليوم: فالذي يليه لا الذي قبله
  if (todays) {
    const after = items.find((i) => open(i) && i.index > at);
    if (after) return after;
  }
  return items.find(open) || null;
}

/**
 * **أوّلُ صفحةٍ وآخرُها لمدىً بوحدته** — صفحةً أو جزءاً أو سورة.
 *
 * ويُنادى ههنا في كلّ موضعٍ كان يفحص `unit === 'part'` بنفسه. فقد
 * كانت خمسةُ مواضعَ تُترجم الوحدةَ كلٌّ على حدة، فلمّا زيدت السورةُ
 * لم تبلغها — فكان رقمُ السورة يُقرأ صفحةً: «٦٧» تُقرأ الصفحةَ
 * السابعةَ والستّين وهي للملك الصفحةُ ٥٦٢. **ولا يُخطئ ذلك خطأً
 * يُرى**: جدولٌ يُبنى على موضعٍ غير موضعه، أو مدىً ينعكس فيُردّ فارغاً
 * بلا بيان.
 *
 * فمن زاد وحدةً سادسةً زادها في `toPageRange` وحدَها.
 */
const spanOf = (unit, from, to) => {
  const u = UNIT_MAX[unit] ? unit : 'page';
  const max = UNIT_MAX[u];
  // **ويُقيَّد الرقمُ في مدى وحدته ولا يُردّ فارغاً.**
  //
  // فلو رُدّ فارغٌ لاحتاج كلُّ نادٍ أن يتدبّر أمرَه، وقد تدبّره أوّلُ
  // من كتبه بأن قرأ الرقمَ صفحةً — فالجزءُ ٤٥ يصير الصفحةَ ٤٥،
  // والسورةُ ٢٠٠ تصير الصفحةَ ٢٠٠. وذلك عودةٌ إلى العطب نفسِه من
  // بابِ الاحتياط. والتقييدُ يُبقي الرقمَ في وحدته: الجزءُ ٤٥ آخرُ
  // جزء، والسورةُ ٢٠٠ آخرُ سورة.
  const at = (v, dflt) => {
    const n = Math.trunc(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(1, n)) : dflt;
  };
  const a = at(from, 1);
  const b = Math.max(a, at(to, a));
  return toPageRange({ unit: u, from: a, to: b });
};
// و`termSpan` وحده يكفي: يردّ عددَ الصفحات وآخرَها معاً ويعرف الاتجاه.
// وكان `lastPageFor` يُستعمل في إعادة التوليد فيحسب صاعداً دائماً.
const {
  buildMeetings,
  redistribute,
  termSpan,
  // كسرُ الصفحة الذي تساويه آياتٌ بعينها — فتبقى «بقي كذا صفحة»
  // صادقةً وإن سُجّل المنفَّذُ بالآيات
  pagesOfAyahs
} = require('../utils/planDistribution');
// موضعُ الطالب في النازل يُقاس بالحساب نفسِه الذي يستعمله مسارُ السرد
const { consecutiveFromLast } = require('../utils/sardPlan');

const TRACKS = ['memorize', 'review'];

/** الجدول كمّيٌّ (عددُ لقاءاته مُلزِم) لا مدَويّ */
const isQuantity = (cfg) => (cfg || {}).mode === 'quantity';

/**
 * **مكيالُ القسمة في الجدول الكمّيّ: الصفحةُ، أم نصفُها، أم الآية.**
 *
 * والقاعدةُ واحدةٌ لا ثِنتان: **لا يُفتَّت إلا حين تفيض اللقاءاتُ عن
 * الصفحات.** فمن له أربعون لقاءً وأربعون صفحةً لا حاجةَ به إلى تفتيتٍ،
 * وتفتيتُها حينئذٍ يُثقل البطاقة بأرقامٍ لا تُفيد. فإذا فاضت — عشرون
 * صفحةً على أربعين لقاءً — فنصفُ اللقاءات فارغ، وهذا موضعُ المكيال
 * الأصغر.
 *
 * وبين الصفحة والآية درجةٌ كانت ناقصة: **النصف**. فالشيخُ الذي فاضت
 * لقاءاتُه لم يكن أمامه إلا تفتيتُ الصفحة آياتٍ — وهو مكيالٌ لا يقوله
 * الشيخُ في الدرس ولا يراه الطالبُ في مصحفه بحدٍّ ظاهر. وأمّا النصفُ
 * فيراه: سبعةُ أسطرٍ ثمّ ستّة.
 *
 * وهو المطلوبُ نفسُه الذي صار في جدول المدى (`pagesPerMeeting`) نصفاً،
 * فلا يستقيم أن يُقبَل هناك ويُمنَع هنا — والجدولُ الكمّيُّ أحوجُ إليه:
 * هو الذي يقسم كميةً ثابتةً على عددٍ ثابت، فيقع الكسرُ فيه بلا قصد.
 */
const unitKindOf = (splitBy, meetings, pages) => {
  if (!(Number(meetings) > Number(pages))) return 'page';
  if (splitBy === 'ayah') return 'ayah';
  if (splitBy === 'half') return 'half';
  return 'page';
};

/** ما يُحفَظ من اختيار الشيخ — لا ما اشتُقّ منه */
const splitByOf = (v) => (['ayah', 'half'].includes(v) ? v : 'page');

/**
 * **رقمُ النصف في المصحف** — الصفحةُ ونصفُها في عددٍ واحد.
 *
 * وبه يُحسَب موضعُ وقوف الطالب: من بدأ أعلى الصفحة ٥ وحفظ نصفاً وقف
 * عند `٥×٢+٠`، ومن حفظ صفحةً وقف عند `٥×٢+١` — وهو أسفلُها. فالحسابُ
 * بالأنصاف يستوي فيه الكاملُ والنصفُ، ولا يُسأل عن أيّهما.
 */
const halfOrd = (page, half) => Number(page) * 2 + (Number(half) === 1 ? 1 : 0);
const pageOfOrd = (ord) => Math.floor(ord / 2);
const halfOfOrd = (ord) => ord % 2;

/**
 * **ونصفُ الصفحة مكيالٌ لِما نُفِّذ، لا لِما قُسِّم وحدَه.**
 *
 * فالمكيالُ كان يُشتقّ من الكمية وعددِ اللقاءات (`unitKindOf`): لا
 * يصير نصفاً إلّا إن فاضت اللقاءاتُ عن الصفحات. وذلك حكمٌ في **القسمة**
 * ابتداءً، وليس فيه جوابٌ لِمن سمّع نصفَ صفحةٍ من صفحةٍ قُرِّرت له.
 *
 * ولا يُحتسَب نصفٌ في جدولٍ مكيالُه الصفحة: التغطيةُ تُقاس بوحداتٍ
 * صحيحةٍ من التسلسل، فنصفُ صفحةٍ يُقرأ **صفراً** — فيُعاد على الطالب
 * ما حفظه كأنّه لم يحفظه.
 *
 * فمن سجّل له نصفٌ **صار مكيالُ جدوله النصف**، ويبقى: وذلك وسمٌ على
 * الإعداد (`halfStep`) لا اشتقاقٌ يُعاد — إذ `regenerate` تُعيد اشتقاق
 * المكيال بعد كلّ تعديل، فلولا الوسمُ لَعاد الجدولُ صفحاتٍ في أوّل
 * تعديلٍ بعده **فذهب نصفُ الطالب تحت يده**.
 */
const hasHalfStep = (cfg) => (cfg || {}).halfStep === true;

/**
 * **والآيةُ مكيالٌ لِما نُفِّذ كالنصف — وهي التي يفهمها الطالب.**
 *
 * شكا صاحبُ دارٍ أنّ «نصفَ صفحة» لا يُفهَم: الصفحةُ فيها عشرُ آياتٍ
 * وقد حفظ ثمانياً، فالنقصُ آيتان — **وقد تكونان سطراً وقد تكونان
 * نصفَ صفحةٍ أو أكثر**، فلا يُوصَف بالنصف ولا يستقيم. وإنّما يُقال:
 * «حفظ من الآية كذا إلى كذا»، ويُرحَّل الباقي.
 *
 * وكتبتُ في `unitKindOf` أنّ الآيةَ «مكيالٌ لا يراه الطالبُ في مصحفه
 * بحدٍّ ظاهر» — وهو صحيحٌ في **القسمة** ابتداءً، إذ يُفتَّت عليه
 * المقرَّرُ بلا سببٍ يراه. وليس بصحيحٍ في **التسجيل**: ههنا الشيخُ هو
 * الذي يقول الرقم، ورقمُ الآية مكتوبٌ في المصحف بين يدي الطالب.
 *
 * ووسمٌ ثابتٌ كأخيه `halfStep` وللعلّة نفسِها: `regenerate` تُعيد
 * اشتقاقَ المكيال بعد كلّ تعديل، فلولا الوسمُ لَعاد الجدولُ صفحاتٍ
 * فذهب موضعُ وقوف الطالب تحت يد شيخه.
 */
const hasAyahStep = (cfg) => (cfg || {}).ayahStep === true;

/**
 * أوّلُ آيةٍ في مقرَّر هذا اللقاء — أو `null` إن لم تُعرَف يقيناً.
 *
 * **ولا تُخمَّن**: مقرَّرٌ يبدأ من نصف صفحةٍ أسفلَ لا تُعرَف أوّلُ آيته،
 * إذ عندنا حدودُ الصفحات بالآيات ولا حدودَ للأنصاف. فيُردّ `null`
 * ويُقال لصاحبه بابُه، ولا يُقال له رقمٌ مكذوب.
 */
const startAyahOf = (item) => {
  const written = item.newFromAyah || item.fromAyah;
  if (written) return written;
  if ((item.newFromHalf ?? item.fromHalf) === 1) return null;
  const span = pageAyahs(item.newFromPage || item.fromPage);
  return span ? span.first : null;
};

/** آخرُ آيةٍ في مقرَّره — و`null` إن لم تُعرَف، كالتي قبلها */
const endAyahOf = (item) => {
  const written = item.newToAyah || item.toAyah;
  if (written) return written;
  if ((item.newToHalf ?? item.toHalf) === 0) return null;
  const span = pageAyahs(item.newToPage || item.toPage);
  return span ? span.last : null;
};

/**
 * إعادةُ توزيع ما بقي على ما بقي — بعد كل تغيّرٍ في حال لقاء.
 *
 * هذا هو ما طلبته الدار: من غاب في لقاء، أو سمّع أقلّ ممّا قُرّر عليه،
 * تُقسَم بقيّتُه على لقاءاته الباقية «لنحافظ على الخطة». ولا يُفعل ذلك
 * إلا في الجداول الكمّية: الجدول المدَويّ عددُ لقاءاته تابعٌ للمادّة لا
 * قائدٌ لها، فمن غاب فيه انزاح جدولُه ولم تُرفع كميّته.
 *
 * @returns {number} كم لقاءً تغيّر مداه
 */
function rebalance(progress) {
  const cfg = progress.config || {};
  if (!isQuantity(cfg)) return 0;
  /**
   * **ويُمرَّر الإعدادُ كلُّه لا حقولٌ منتقاة.**
   *
   * كان يُنتقى منه أربعةٌ — `firstPage` و`lastPage` و`pages` و`direction`
   * — فيسقط `sequence` و`unitKind`. وهما ليسا زينة:
   *
   *   بلا `sequence` يُشتقّ التسلسلُ من الطرفين، فجدولُ مراجعةٍ مُدارٍ
   *   على وعاءٍ يُبنى من جديد **تسلسلاً آخر غيرَ الذي أُسند**.
   *
   *   وبلا `unitKind` يُقسَم بالصفحات جدولٌ قُسّم بالآيات، فيُقرأ
   *   `pages` مكيالاً وهو كسرٌ، ويبقى `fromAyah` قديماً في لقاءٍ
   *   أُعيد وسمُه بصفحات.
   *
   * وتُستدعى هذه من `updateItem` (تسجيلُ غياب) ومن `regenerate` — أي
   * **عند أوّل تعديلٍ بعد الإسناد**. فانتقاءُ الحقول كان يُفسد الجدول
   * في أوّل غيابٍ يقع.
   */
  const { changed } = redistribute(progress.items, cfg);
  return changed;
}

/**
 * من يملك تعديل جدول طالب؟
 *
 * المدير والمشرف في كل الدار، والشيخ في حلقاته — وهو المقصود بقولهم
 * «للشيخ القدرة أن يعدّل الكمية»: من يجلس معه في اللقاء هو أعلم الناس
 * بما يطيقه، فلا يُحال على الإدارة في كل تعديل.
 */
const canEdit = async (user, progress) => {
  if (['super_admin', 'admin'].includes(user.role)) return true;
  if (user.role !== 'teacher') return false;
  const taught = await Group.find({
    institute: user.institute,
    teacher: user._id
  }).select('_id').lean();
  const ids = taught.map((g) => g._id.toString());
  if (progress.group && ids.includes(progress.group.toString())) return true;
  // الجدول قد يكون بلا حلقة (خطّة فردية) — فيُنظر إلى انتساب الطالب
  const student = await User.findById(progress.student).select('memberships groups');
  if (!student) return false;
  const enrolled = student.groupIdsFor
    ? student.groupIdsFor(user.institute)
    : [];
  return enrolled.some((g) => ids.includes(g.toString()));
};

/**
 * آخر صفحةٍ أتمّها الطالب — منها يبدأ جدوله إن اختِيرت البداية «من موضعه».
 *
 * سجلّ التسميع كان بالأجزاء وحدها قبل هذه الميزة، فنقرأ الاثنين: مدى
 * الصفحات إن وُجد (تسميعُ الجدول)، وإلا آخر جزءٍ أُتمّ نأخذ آخر صفحةٍ
 * فيه. وبلا هذا كان من له تاريخٌ في الدار يُستأنف جدولُه من أوّل
 * المصحف كأنه لم يحفظ شيئاً.
 */
const lastPageFor = async (institute, studentId) => {
  const [done, student] = await Promise.all([
    Recitation.find({
      institute,
      student: studentId,
      status: 'completed'
    }).select('pageTo parts result').lean(),
    User.findById(studentId).select('memberships groups')
  ]);

  let last = 0;
  /** الأجزاءُ التي أتمّها — منها يُعرَف اتجاهُه وموضعُه نازلاً */
  const parts = [];

  /**
   * **والمحفوظُ السابق يُعَدّ معه — وهذا ما كان ساقطاً.**
   *
   * أكثرُ من ينضمّ إلى الدار يحمل محفوظاً سبق التطبيق، تُسجّله الإدارةُ
   * في `priorMemorization` عند ضمّه. وكان هذا الحسابُ يقرأ سجلَّ
   * التسميع وحده، فيرى من حفظ جزأين **صفراً**، فلا يجد له موضعاً،
   * فيرجع إلى رقمٍ مكتوبٍ في الخطة لا صلةَ له به.
   *
   * وتقريرُ الطالب يجمعهما منذ اليوم الأول (`allMemorized`) — فكان
   * عدّادان لشيءٍ واحد يتخالفان: «أتمّ جزأين» في شاشة، و«٠ جزءاً
   * محفوظاً» في أخرى، والخطةُ تبني على الأدنى.
   */
  const prior = student?.membershipFor
    ? student.membershipFor(institute)?.priorMemorization?.parts || []
    : [];
  for (const n of prior.map(Number)) {
    if (Number.isInteger(n) && n >= 1 && n <= 30) {
      last = Math.max(last, partLastPage(n));
      parts.push(n);
    }
  }

  for (const r of done) {
    const p = Number(r.pageTo);
    if (Number.isInteger(p) && p >= 1 && p <= 604) last = Math.max(last, p);
    // الجزء لا يُعدّ محفوظاً إلا إن نجح فيه
    if (r.result?.passed === false) continue;
    for (const part of r.parts || []) {
      const n = Number(part?.partNumber);
      if (Number.isInteger(n) && n >= 1 && n <= 30) {
        last = Math.max(last, partLastPage(n));
        parts.push(n);
      }
    }
  }
  return { last: last > 0 ? last : null, parts };
};

/**
 * موضعُ الطالب التالي — **وهو غيرُ «آخر صفحةٍ + ١» عند النازل.**
 *
 * كان الحسابُ يأخذ أقصى صفحةٍ بلغها ثم يزيد واحداً. وذاك صحيحٌ لمن
 * يصعد من الأول. أمّا من حفظ الثلاثين والتاسع والعشرين فأقصى صفحةٍ
 * عنده **٦٠٤** — آخرُ المصحف — فلا «تالٍ» لها أصلاً، فتسقط الحسبةُ
 * ويرجع الجدولُ إلى رقمٍ مكتوبٍ في الخطة لا علاقةَ له بالطالب.
 *
 * والصوابُ نازلاً: أوّلُ صفحةٍ في الجزء الذي يلي أدنى ما أتمّه نزولاً.
 * فمن أتمّ ٣٠ و٢٩ فتاليه الجزءُ ٢٨، أي الصفحة ٥٤٢.
 *
 * @param {'asc'|'desc'} direction
 * @returns {number|null}
 */
const nextPageFrom = ({ last, parts }, direction) => {
  if (direction === 'desc') {
    // أطولُ متتابعٍ من الثلاثين نزولاً — الحسابُ نفسُه الذي يستعمله السرد
    const run = consecutiveFromLast(parts);
    if (run <= 0) return null;
    const nextPart = 30 - run;
    return nextPart >= 1 ? partFirstPage(nextPart) : null;
  }
  return last && last < 604 ? last + 1 : null;
};

/**
 * أول صفحةٍ في جدول طالبٍ بعينه.
 *
 * إمّا نقطةُ الخطة (فصلٌ يبدأ الجميع فيه معاً)، وإمّا ما بعد آخر ما
 * أتمّه هو (فمن دخل متأخّراً لا يُرمى في الوسط ولا يُعاد إلى ما حفظ).
 */
/**
 * محفوظُ الطالب مقروءاً مرّةً واحدة في الإسناد الواحد.
 *
 * ويُقرأ للمسارين معاً — **ولكنّهما لا يسألان عنه سؤالاً واحداً**:
 * الحفظُ يسأل «ما التالي؟» والمراجعةُ تسأل «ما الذي خلفي؟». وكنتُ
 * كتبتُ هنا أنّ سؤالهما واحد، فوُلّد للمسارين جدولٌ واحد: يُسمّع الطالبُ
 * الصفحةَ حفظاً ويُسمّعها مراجعةً في اللقاء نفسِه.
 */
const cachedLastPage = async (institute, studentId, cache) => {
  const key = String(studentId);
  if (cache && cache.has(key)) return cache.get(key);
  const found = await lastPageFor(institute, studentId);
  if (cache) cache.set(key, found);
  return found;
};

/**
 * **اتجاهُ الجدول: ما اختاره صاحبُ الخطة، لا ما يُستنبَط من محفوظ.**
 *
 * وكان يُستنبَط: من حفظ ٣٠ و٢٩ يُعَدّ نازلاً فتُقلَب خطّتُه ٥٢٢-٥٦١
 * إلى ٥٤٢→٥٦١ ثمّ ٥٢٢→٥٤١ — **شاء الشيخُ أم أبى**. وقال صاحبُ الدار:
 * «أحياناً حتى لو كان الطالبُ تنازليّاً يريد منه الشيخُ أن يحفظ جزء
 * ٢٧ ثمّ ٢٨ وليس العكس». فالمحفوظُ يُخبر عن حال الطالب، ولا يحكم على
 * ما يأمر به شيخُه.
 *
 * فصار النزولُ خانةً تُعلَّم في الاستمارة، و`auto` كالصاعد.
 *
 * **ويبقى الاستنباطُ حيث يصف الواقعَ لا حيث يفرض جدولاً**: في
 * التقارير (`reportController`) واحتسابِ الدروع (`shieldAward`) —
 * فثَمَّ يُقال «محفوظُ هذا نازل» خبراً عن حاله، وهو صدق.
 */
const directionFor = (cfg) => (cfg.direction === 'desc' ? 'desc' : 'asc');

/**
 * @param {string} [startFrom] البدايةُ المحسوبة — تُمرَّر صريحةً ولا
 *   تُنسَخ في `cfg`: هذا وثيقةُ Mongoose فرعية، و`{ ...cfg }` عليها
 *   يَنسخ حقولَها الداخلية (`$__` و`_doc`) لا حقولَ المخطَّط، فيسقط
 *   `from` و`unit` ويبدأ الجدولُ من الصفحة الأولى بلا خبر.
 */
const firstPageFor = async (
  plan, cfg, studentId, cache, direction, track, startFrom = cfg.startFrom
) => {
  if (startFrom === 'student') {
    const found = await cachedLastPage(plan.institute, studentId, cache);
    // المراجعةُ من أوّل محفوظه، والحفظُ من بعد آخره
    if (track === 'review') {
      const span = memorizedSpan(found.parts, direction);
      if (span) return span.firstPage;
    } else {
      const next = nextPageFrom(found, direction);
      if (next) return next;
    }
  }
  const from = Number(cfg.from);
  if (!Number.isFinite(from) || from < 1) return 1;
  return spanOf(cfg.unit, from).firstPage;
};

/**
 * **أَرجَعَ «من موضعه» إلى أوّل المصحف؟**
 *
 * الخطةُ تقول «يبدأ كلُّ طالبٍ من موضعه»، والموضعُ يُعرَف من محفوظٍ
 * مسجَّل: ما سجّلته الإدارةُ عند ضمّه، أو ما أتمّه في التطبيق. فإن خلا
 * الاثنان لم يكن له موضع — **ولا حقلَ بدايةٍ يُرجَع إليه**، لأنّ النموذج
 * يُخفيه حين تُختار البدايةُ من الموضع. فيبدأ من الصفحة الأولى.
 *
 * وهذا صوابٌ لمبتدئٍ حقّاً، **وخطأٌ صامتٌ لمن حفظ ولم يُسجَّل حفظُه** —
 * والنظامُ لا يفرّق بينهما، فلا يُرَدُّ الإسنادُ ولا يُسكَت عنه: يُسنَد
 * ويُخبَر صاحبُ الخطة، فالحكمُ له.
 */
const startedBlind = async (plan, studentId, cache, startFrom) => {
  if (startFrom !== 'student') return false;
  const found = await cachedLastPage(plan.institute, studentId, cache);
  return !(found.last > 0) && (found.parts || []).length === 0;
};

/** توليد اللقاءات من إعداداتٍ جاهزة — كمّيةً كانت أم مدَويّة */
const itemsFor = (cfg) => (isQuantity(cfg)
  ? buildMeetings(cfg)
  : generateSchedule(cfg));

/** بناء إعدادات التوليد لطالبٍ بعينه من إعدادات المسار */
const configFor = async (plan, track, studentId, cache) => {
  const cfg = (plan.tracks && plan.tracks[track]) || {};
  if (!cfg.enabled) return null;

  // النمط الكمّي: عددُ اللقاءات مُلزِم والكميةُ تُقسَم عليه. وهو نمط
  // الخطة الفصلية — الفصل يبدأ في يومٍ وينتهي في يوم، فلا يُمدّ الجدول
  // لأجل المادّة، بل تُوزَّع المادّة على الجدول.
  if (cfg.mode === 'quantity') {
    // مسارٌ مُفعَّلٌ بإعدادٍ ناقص ليس كمسارٍ مُطفأ: الأول خطأٌ يُخبَر به
    // صاحبُه، والثاني اختيار. وتسويتُهما بـnull كانت تُسقط الطالبَ من
    // الإسناد بلا سطرٍ في `created` ولا في `skipped` — فيظنّ الشيخ أنه
    // أسند وقد أسند لا شيء.
    const meetings = Math.trunc(
      Number(plan.term?.totalMeetings) || Number(cfg.meetings) || 0
    );
    if (meetings < 1) {
      return { invalid: 'لم يُحدَّد عدد لقاءات الفصل في الخطة' };
    }

    const found = await cachedLastPage(plan.institute, studentId, cache);
    const direction = directionFor(cfg);

    /**
     * **«كلُّ محفوظه» — كميةٌ تتبع الطالبَ ولا تُطارَد بالتعديل.**
     *
     * من حفظ عشرة أجزاء يُراجعها كلَّها موزَّعةً على لقاءات الفصل. فإن
     * صار له اثنا عشر في الفصل التالي راجع اثني عشر بلا أن يفتح الشيخُ
     * الخطةَ ويُبدّل رقماً. ويبقى العددُ الصريح لمن أراد أن يقصره على
     * ثلاثة أجزاءٍ بعينها.
     *
     * وهي للمراجعة وحدها: «كلُّ محفوظه» في الحفظ لا معنى لها — الحفظُ
     * فيما لم يحفظ.
     *
     * **وتلزمها بدايةُ محفوظه.** فالكميةُ هي محفوظُه نفسُه، فلا تُقاس من
     * نقطةٍ أخرى: من حفظ عشرة أجزاء نازلاً من الثلاثين، لو بدأت مراجعتُه
     * «من نقطة الخطة» (صفحة ١ مثلاً) لَسِيق إلى مئتَي صفحةٍ **لم يحفظ
     * منها حرفاً** — والقاعدةُ في هذا الملفّ نفسِه: لا يُراجَع ما لم
     * يُحفَظ. فتُلزَم البداية، ولا يُترك للاختيار ما يُناقض نفسَه.
     */
    const wantsMemorized = cfg.amountUnit === 'memorized' && track === 'review';
    const startFrom = wantsMemorized
      ? 'student'
      : (cfg.startFrom === 'student' ? 'student' : 'plan');

    const firstPage = await firstPageFor(
      plan, cfg, studentId, cache, direction, track, startFrom
    );

    let amountUnit = cfg.amountUnit === 'page' ? 'page' : 'part';
    let amount = Number(cfg.amount);

    const owned = memorizedSpan(found.parts, direction);
    if (wantsMemorized) {
      if (!owned) {
        return { invalid: 'لا محفوظَ لهذا الطالب بعدُ فتُقسَم مراجعتُه' };
      }
      amountUnit = 'page';
      amount = owned.pages;
    }

    const span = termSpan({ firstPage, amount, amountUnit, direction });
    if (!span) return { invalid: 'كمية الفصل غير محدَّدة أو غير صالحة' };

    /**
     * ولا يُراجَع ما لم يُحفَظ — ثم يُدار الوعاء أو يُوقَف عند آخره.
     *
     * فمن طُلبت منه مراجعةُ ثلاثة أجزاء وليس عنده إلا جزءان لا يُساق
     * إلى صفحاتٍ لم يرها. وإنّما:
     *
     *   تدور  — يُستأنف الوعاءُ من أوّله، وهو عُرف الدور: يُراجَع
     *           المحفوظُ دورةً بعد دورة، فلا يبقى آخرَ الفصل بلا مراجعة.
     *   تقف   — يُقصَر على ما حفظ ثم لا مقرَّر. وهذا لمن أراد أن يُلزم
     *           الطالبَ صفحاتٍ بعينها قصّر فيها: يُضبَط المدى بيده
     *           («من نقطة الخطة») فلا يُدار عليه ما لم يقصده.
     */
    let sequence = null;
    if (track === 'review' && startFrom === 'student') {
      if (owned && span.pages > owned.pages) {
        const vessel = pageSequence({
          firstPage: owned.firstPage,
          pages: owned.pages,
          direction
        });
        const seq = cfg.cycle === false
          ? vessel
          : cycleSequence(vessel, span.pages);
        sequence = seq;
        span.pages = seq.length;
        span.lastPage = seq[seq.length - 1];
      }
    }

    /**
     * وعددُ الصفحات يُحفَظ صراحةً لا يُستنتَج من `lastPage`.
     *
     * فالنازلُ لا يصفه طرفان: من يبدأ في ٥٤٢ وله أربعون صفحةً ينتهي في
     * ٥٤١ — وهي **قبل** بدايته. فلو حُسبت `lastPage - firstPage + 1`
     * لخرج عددٌ سالب. والتسلسلُ هو المرجع، وطولُه هو العدد.
     */
    const unitKind = unitKindOf(cfg.splitBy, meetings, span.pages);
    return {
      mode: 'quantity',
      firstPage,
      lastPage: span.lastPage,
      pages: span.pages,
      direction,
      meetings,
      amount,
      amountUnit,
      // ويُحفَظ الأصلُ كما اختاره الشيخ: «كلُّ محفوظه» تُحسَب من جديد
      // في كل إسناد، فلو كُتبت صفحاتٍ وحدها لجمدت على محفوظ اليوم
      ...(wantsMemorized ? { amountSource: 'memorized' } : {}),
      startFrom,
      // ومكيالُ القسمة — يُشتقّ ولا يُكتب إلا حيث ينفع (`unitKindOf`)
      ...(unitKind === 'page' ? {} : { unitKind }),
      // ويُحفَظ القصدُ لا أثرُه وحده: تُعدَّل الكميةُ أو عددُ اللقاءات
      // بعد الإسناد فيتبدّل الحكمُ («أتفيض اللقاءاتُ عن الصفحات؟»)،
      // ولا سبيلَ إلى إعادة اشتقاقه إن لم يُحفَظ ما أراده الشيخ
      splitBy: splitByOf(cfg.splitBy),
      // والدورانُ يُحفَظ مع الجدول لا في الخطة وحدها: تُعدَّل كميةُ الفصل
      // بعد الإسناد (`regenerate`)، فيُحتاج حينها أن يُعرَف أيُدار الوعاءُ
      // على الكمية الجديدة أم يُقصَر عليها — ولا تُقرأ الخطةُ هناك.
      cycle: cfg.cycle !== false,
      // ويُحفَظ التسلسلُ صريحاً حين تدور المراجعة: الصفحةُ تتكرّر فيه،
      // ولا يصفه `من` و`إلى`
      ...(sequence ? { sequence } : {})
    };
  }

  /**
   * **والاتجاهُ يُستنبَط للمدَويّ كما يُستنبَط للكمّيّ.**
   *
   * وكان يُستنبَط في الكمّيّ وحده، ولا يبلغ `generateSchedule` أصلاً
   * — فهي لا تقبله. فطالبٌ حفظ ٣٠ و٢٩ ومدى خطّته [٥٢٢‑٥٦١] كان يُساق
   * صاعداً من ٥٢٢، وهو **لا يحفظ هكذا**: يُكمل جزأه الثامن والعشرين
   * أوّلاً (٥٤٢→٥٦١) ثمّ ينزل إلى السابع والعشرين.
   */
  /**
   * **ولا يُسأل عن محفوظه إلّا حيث يُنتفَع بالجواب.**
   *
   * ويُنتفَع به في اثنتين: أن يُستنبَط منه الاتجاه، أو أن يُبدَأ من
   * موضعه. ولمّا صار الاتجاهُ خانةً تُعلَّم لم يبقَ إلّا الثانية،
   * فعاد الشرطُ إلى ما كان عليه قبل أن أُوسّعه: خطّةٌ تبدأ من نقطتها
   * لا تقرأ محفوظَ أحد.
   */
  const found = cfg.startFrom === 'student'
    ? await cachedLastPage(plan.institute, studentId, cache)
    : { last: null, parts: [] };
  const direction = directionFor(cfg);

  const out = {
    unit: cfg.unit || 'page',
    from: cfg.from,
    to: cfg.to,
    pagesPerMeeting: cfg.pagesPerMeeting || 1,
    testsPerPart: cfg.testsPerPart == null ? 4 : cfg.testsPerPart,
    meetings: cfg.meetings || null,
    direction,
    /**
     * **ويُحفَظ القصدُ هنا كما يُحفَظ في النمط الكمّي.**
     *
     * وكان يسقط من هذا الفرع وحده، فيُقرأ بعد الإسناد `undefined` —
     * فلا يُعرَف أنّ الخطة أرادت البدءَ من موضع الطالب. وأثرُه أنّ
     * التنبيهَ الذي قام هذا العملُ لأجله **لا يقع في الجدول المدَويّ
     * أصلاً**: يبدأ الطالبُ من أوّل المصحف صامتاً كما كان.
     */
    startFrom: cfg.startFrom === 'student' ? 'student' : 'plan'
  };

  // «من موضع كل طالب»: يُستأنف من موضعه هو، فمن دخل متأخراً لا يُرمى في
  // وسط الجدول ولا يُعاد إلى ما حفظه
  if (cfg.startFrom === 'student') {
    // والمراجعةُ من محفوظه لا ممّا هو فيه — كما في النمط الكمّي
    const owned = track === 'review'
      ? memorizedSpan(found.parts, direction)
      : null;
    const start = owned ? owned.firstPage : nextPageFrom(found, direction);
    if (start) {
      const planSpan = spanOf(cfg.unit, cfg.from, cfg.to);
      out.unit = 'page';
      out.from = start;

      /**
       * **وفي النازل لا يكون موضعُ الطالب بدايةَ المدى بل سقفَه.**
       *
       * فالمولِّد يزور الأجزاء من أعلاها إلى أدناها، ويصعد داخل كلِّ
       * جزء. فمن كان عند ٥٤٢ يُكمل جزأه إلى ٥٦١ ثمّ ينزل — فسقفُ مداه
       * آخرُ جزئه هو، وقاعُه ما وضعته الخطة.
       *
       * ولو تُرك موضعُه بدايةً لَبدأ المولّدُ من أعلى ما وضعته الخطة —
       * وقد يكون جزءاً حفظه أصلاً.
       */
      if (direction === 'desc') {
        out.to = partLastPage(partOfPage(start));
        if (planSpan) {
          /**
           * **ولا يتجاوز موضعُ الطالب ما وضعته الخطة.**
           *
           * فموضعُه يُقاس من محفوظه المسجَّل في الدار كلِّها، لا من
           * هذه الخطة. فطالبٌ حفظ الثلاثين وحدَه وخطّتُه في ٢٧-٢٨:
           * موضعُه التاسعُ والعشرون، وسقفُ جزئه ٥٨١ — **فيتّسع المدى
           * إلى جزءٍ لم تطلبه الخطةُ قطّ** ويُسمَّع صامتاً.
           *
           * والصاعدُ يَقيه هذا بأنّ `from > to` فيُردّ `null`، وكان
           * النازلُ يَتّسع بلا حارس — وهو شرٌّ من الردّ فارغاً.
           */
          /**
           * **ولا يُقصّ بسقفٍ لم تكتبه الخطة.**
           *
           * فـ`to` خالٍ مقبولٌ معناه «إلى آخر المصحف»، و`spanOf` تردُّ
           * لمدىً بلا سقفٍ **سقفَ قاعِه** (من الجزء ١ بلا سقف: ١-٢١).
           * فكان يُقصّ به بلا شرط، فيخرج لطالبٍ في الجزء ٢٨ جدولُ
           * ٢١ صفحةً من أوّل المصحف — وقد أُسقط سبعةٌ وعشرون جزءاً
           * صامتاً.
           */
          if (cfg.to != null) out.to = Math.min(out.to, planSpan.lastPage);

          /**
           * **ومن نزل دون قاع الخطة فقد أتمّ ما طلبته — فلا جدولَ له.**
           *
           * فطالبٌ حفظ ٣٠ و٢٩ و٢٨ و٢٧ وخطّتُه في ٢٧-٢٨: موضعُه
           * السادسُ والعشرون، وهو خارجَ الخطة من تحتها. وكان يُقصّ
           * سقفُه إلى ٥٢١ ثمّ يُقصّ قاعُه إليه، فيخرج **جدولُ صفحةٍ
           * واحدةٍ في الجزء السادس والعشرين** — جزءٍ لم تذكره الخطةُ
           * قطّ، ولا يُدرى من أين جاء.
           *
           * والصاعدُ يَرُدّ في نظيرها فارغاً بحارس `from > to`.
           */
          if (out.to < planSpan.firstPage) return null;
          out.from = planSpan.firstPage;
        }
      }
      // المدى الأعلى يبقى كما وضعته الخطة، ويُترجَم إلى صفحاتٍ بوحدته.
      //
      // **وكان يُترجَم للجزء وحدَه**، فبقي رقمُ السورة سورةً بإزاء
      // بدايةٍ صارت صفحة: طالبٌ عند ٤٠٠ ومدىً إلى «١١٤» فيقع
      // `from > to` فيُردّ `null` — **جدولٌ لا يُولَّد ولا يُقال لِمَ**.
      if (direction !== 'desc' && cfg.unit && cfg.unit !== 'page') {
        // **وتُترجَم دائماً لا عند الإمكان**: البدايةُ صارت صفحةً
        // أعلاه، فلو بقيت النهايةُ بوحدتها قِيسَ مدىً بمكيالَين.
        // وبلا نهايةٍ مكتوبة يبلغ المدى آخرَ المصحف — كما كان للجزء
        const whole = UNIT_MAX[cfg.unit] || 604;
        out.to = spanOf(cfg.unit, 1, Number(cfg.to) || whole).lastPage;
      }
      // ولا تتجاوز المراجعةُ آخرَ ما حفظ
      if (owned) {
        const seq = pageSequence({
          firstPage: owned.firstPage,
          pages: owned.pages,
          direction
        });
        const end = seq[seq.length - 1];
        if (Number.isInteger(end)) out.to = Math.max(out.from, end);

        /**
         * **وسقفُ الخطةِ يعلو سقفَ المحفوظ — وكان هذا السطرُ ينسخه.**
         *
         * فالمراجعةُ محدودةٌ بحدَّين لا بحدٍّ واحد: آخرِ ما حفظ الطالب،
         * وآخرِ ما طلبته الخطة. وهذا الموضعُ يكتب الأوّلَ فوق الثاني،
         * فيمضي الجدولُ إلى ما لم تطلبه الخطة.
         *
         * فطالبٌ حفظ الثلاثين والتاسعَ والعشرين ومراجعتُه في ٢٧-٢٨
         * (٥٢٢-٥٦١): يقف قيدُ النازل بسقفه عند ٥٦١، ثمّ يجيء هذا
         * فيرفعه إلى ٥٨١ — **فيدخل التاسعُ والعشرون ولم يُطلَب**. وهي
         * العلّةُ عينُها التي قام لها القيد، دخلت من باب المراجعة.
         *
         * ولا يُقيَّد إلّا حيث كتبت الخطةُ سقفاً: خطّةٌ بلا `to` تبلغ
         * آخرَ المصحف، ولو قِيست بـ`spanOf` لَانحدر سقفُها إلى قاعها.
         */
        if (planSpan && cfg.to != null) {
          out.to = Math.min(out.to, planSpan.lastPage);
        }
      }
      if (out.from > out.to) return null;
    }
  }
  return out;
};

/**
 * ويُفتحان للاختبار وحدهما: القصدُ المحفوظ وحكمُ «لا موضعَ له» حسابان
 * خالصان، وسَوقُهما عبر الإسناد كلِّه يقتضي قاعدةَ بيانات.
 */
/**
 * **كم صفحةً في اللقاء ليبلغ الطالبُ آخرَ المدى مع آخرِ لقاء؟**
 *
 * يُسأل عنه من الاستمارة كلّما تبدّل المدى أو الاختبارات أو لقاءاتُ
 * الفصل، فيُملأ الحقلُ تلقائياً — وللشيخ أن يختار غيرَه.
 *
 * **ويُحسَب هنا لا في الهاتف**: كتلُ الاختبارات تتبع حدودَ الأجزاء،
 * والأجزاءُ متفاوتة (الأوّل إحدى وعشرون صفحةً والسابع تسع عشرة).
 * وجدولُها في الخادم لا يُكرَّر في التطبيق — وهو الأصلُ نفسُه الذي
 * جرى عليه جدولُ السور.
 */
exports.suggestPace = async (req, res) => {
  try {
    const b = req.body || {};
    const got = paceFor({
      unit: b.unit,
      from: b.from,
      to: b.to,
      testsPerPart: b.testsPerPart == null ? 4 : Number(b.testsPerPart),
      meetings: b.meetings,
      // سلَّمُ الشاشة نفسُه — فلا يُقترَح ما لا يُعرَض له خيار. وكان
      // سقفاً وحدَه، والسلَّمُ متفاوتُ الدرجات فوق الخمسة (٦ و٨ و١٠
      // و١٥ و٢٠)، فكان يُردّ سبعةٌ أو أحدَ عشرَ ولا خيارَ لهما
      allowed: Array.isArray(b.allowed) ? b.allowed : undefined,
      maxPace: b.maxPace
    });
    if (!got) {
      /**
       * واللقاءاتُ مُتحقَّقٌ منها في الطريق (عددٌ صحيحٌ ١ فأكثر)، فلا
       * يبلغ هذا الموضعَ إلّا مدىً لا يصحّ — وأكثرُه مقلوب. فلا يُقال
       * للشيخ «حدّد اللقاءات» وقد حدّدها.
       */
      return res.status(400).json({
        success: false,
        message: 'المدى غير صحيح: ابدأ من الأدنى وانتهِ إلى الأعلى'
      });
    }
    // و`fits` صريحةٌ لا تُستنبَط: الشاشةُ تقولها للشيخ بلفظها
    res.json({
      success: true,
      data: { ...got, fits: got.meetingsNeeded <= Math.trunc(Number(b.meetings)) }
    });
  } catch (error) {
    logger.error('Error in suggestPace:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر حساب الكمية' });
  }
};

exports.__spanOf = spanOf;
exports.__configFor = configFor;
exports.__startedBlind = startedBlind;

// @desc    معاينة جدول قبل إسناده — لا تُكتب شيئاً
// @route   POST /api/plan-progress/preview
// @access  Private (super_admin, admin, teacher)
exports.previewSchedule = async (req, res) => {
  try {
    const b = req.body || {};

    // معاينة النمط الكمّي: كم يقع في كل لقاءٍ لو وُزّعت هذه الكمية على
    // هذا العدد من اللقاءات — يجرّبها الشيخ قبل أن يُلزم بها طلابه
    if (b.mode === 'quantity') {
      // نقطةُ البداية تُدخَل بالصفحة أو بالجزء — كما في الإسناد سواءً
      // بسواء. وبلا هذا التحويل كانت المعاينةُ تُري «يبدأ بالجزء ٢» من
      // الصفحة الثانية، ثم يبدأ الجدولُ الحقيقي من الثانية والعشرين:
      // معاينةٌ تُخالف ما تُعاين.
      const unit = ['part', 'surah'].includes(b.unit) ? b.unit : 'page';
      const direction = b.direction === 'desc' ? 'desc' : 'asc';

      /**
       * «من موضعه» لا نقطةَ بدايةٍ واحدةً لها — **وكانت المعاينةُ تكذب.**
       *
       * هذا المسار لا يعرف طالباً بعينه: يُعاين ما يقع في كل لقاء، لا
       * جدولَ فلانٍ. وكان يقرأ `from` المكتوب في الخطة على كل حال —
       * فمن اختار «من موضعه» رأى معاينةً مبنيّةً على رقمٍ **أخفيناه عنه
       * في الشاشة وأبقيناه في البيانات**، فلا هو يراه ولا يستطيع
       * تغييره، والجدولُ الحقيقيُّ يُبنى على غيره.
       *
       * فيُقال له صراحةً إنّ البدايةَ تختلف باختلاف الطلاب، وتُعرَض
       * الأحجامُ من الصفحة الأولى — فهي المقصودة: كم في كل لقاء.
       */
      const perStudent = b.startFrom === 'student';
      const raw = perStudent
        ? 1
        : Math.trunc(Number(b.firstPage) || Number(b.from) || 1);
      // **والمعاينةُ تُترجم كما يُترجم الإسناد**، وإلّا أرت مدىً غيرَ
      // الذي يقع — وهو ما يُحذَّر منه في هذا الموضع نفسِه
      const firstPage = perStudent ? 1 : spanOf(unit, raw).firstPage;
      /**
       * و«كلُّ محفوظه» لا عددَ لها في المعاينة — فلا طالبَ هنا يُقاس
       * محفوظُه. فتُعاين بجزأين: كميةٌ وسطى تُري الشكلَ، ويُقال صراحةً
       * إنّ الكمية تتبع محفوظَ كلِّ طالب.
       */
      const memorized = b.amountUnit === 'memorized';
      const span = termSpan({
        firstPage,
        amount: memorized ? 2 : b.amount,
        amountUnit: (b.amountUnit === 'page' && !memorized) ? 'page' : 'part',
        direction: perStudent ? 'asc' : direction
      });
      if (!span) {
        return res.status(400).json({
          success: false,
          message: 'حدّد كميةَ الفصل — صفحاتٍ أو أجزاءً (١ فأكثر)'
        });
      }
      const last = span.lastPage;
      const meetings = Number(b.meetings);
      // والمكيالُ كما في الإسناد سواءً: لا يُفتَّت إلا حين تفيض اللقاءات
      const unitKind = unitKindOf(b.splitBy, meetings, span.pages);
      const out = buildMeetings({
        firstPage,
        lastPage: last,
        pages: span.pages,
        direction: perStudent ? 'asc' : direction,
        meetings,
        unitKind
      });
      if (out.items.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'حدّد عدد لقاءات الفصل (١ فأكثر)'
        });
      }
      return res.status(200).json({
        success: true,
        data: {
          ...out,
          items: out.items.map((i) => ({ ...i, surahs: labelOf(i) })),
          firstPage,
          lastPage: last,
          unitKind,
          amountFollowsStudent: memorized,
          truncated: false
        }
      });
    }

    const result = generateSchedule({
      unit: ['part', 'surah'].includes(b.unit) ? b.unit : 'page',
      from: Number(b.from),
      to: Number(b.to),
      pagesPerMeeting: Number(b.pagesPerMeeting) || 1,
      testsPerPart: b.testsPerPart == null ? 4 : Number(b.testsPerPart),
      meetings: b.meetings ? Number(b.meetings) : null,
      // **والمعاينةُ تُري ما يقع**: لو سقط الاتجاهُ هنا لَأرت صاعداً
      // وأُسنِد نازلٌ — وهو ما يُحذَّر منه في هذا الموضع نفسِه
      direction: b.direction === 'desc' ? 'desc' : 'asc'
    });
    if (result.items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'راجع المدى والكمية — الكمية أنصافُ صفحاتٍ (نصفُ صفحةٍ فأكثر)'
      });
    }
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    logger.error('Error in previewSchedule:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في توليد الجدول' });
  }
};

/**
 * **توليدُ جداول خطّةٍ لطلابٍ بأعيانهم** — نواةُ الإسناد.
 *
 * وأُخرجت من مُعالِج الطلب لأنّ لها مستدعيين لا واحداً: زرُّ الإسناد في
 * شاشة الخطط، **وحفظُ الخطة الفردية** — فالفرديّةُ لطالبٍ بعينه، ومن
 * كتبها فقد أراد أن تُطبَّق عليه، فلا تُترَك بلا جدولٍ تنتظر خطوةً
 * ثانيةً لا بابَ لها في سجلّ الطالب أصلاً.
 *
 * @returns {Promise<{created: Array, skipped: Array, notices: Array}>}
 */
async function generateSchedules({ institute, plan, targets, groupId, by }) {
    const created = [];
    const skipped = [];
    /**
     * **ما وقع ويُخبَر به** — لا ما امتنع.
     *
     * فبين النجاح والامتناع منزلةٌ ثالثة: أُسند الجدولُ وتمّ، وفيه شيءٌ
     * لا يعلمه إلّا صاحبُ الخطة. وأوّلُها أن يُطلَب البدءُ «من موضعه»
     * فلا يُعرَف له موضع.
     */
    const notices = [];
    // وما أُخبر به عن طالبٍ لا يُعاد عنه في مسارٍ ثانٍ
    const noticed = new Set();
    // موضعُ الطالب لا يختلف بين المسارين، فيُقرأ مرّةً في الإسناد الواحد
    // بدل مرّتين لكل طالب
    const lastPageCache = new Map();
    for (const track of TRACKS) {
      for (const studentId of targets) {
        const cfg = await configFor(plan, track, studentId, lastPageCache);
        if (!cfg) continue;
        if (cfg.invalid) {
          skipped.push({ studentId, track, reason: cfg.invalid });
          continue;
        }
        const { items } = itemsFor(cfg);
        if (items.length === 0) {
          skipped.push({ studentId, track, reason: 'مدى غير صالح' });
          continue;
        }
        // إعادة الإسناد لا تدهس جدولاً جارياً: من له جدولٌ يُترك،
        // ولإعادة توليده مسارُه الخاص (regenerate) الذي يحفظ ما نُفّذ
        const exists = await PlanProgress.findOne({
          plan: plan._id, student: studentId, track
        }).select('_id').lean();
        if (exists) {
          skipped.push({ studentId, track, reason: 'له جدولٌ أصلاً' });
          continue;
        }
        try {
          const doc = await PlanProgress.create({
            institute: institute,
            plan: plan._id,
            student: studentId,
            track,
            group: groupId || plan.group || null,
            startDate: plan.startDate || null,
            endDate: plan.endDate || null,
            config: cfg,
            items,
            createdBy: by
          });
          created.push(doc._id);
          /**
           * ويُخبَر بما وقع على غير ما ظنّ صاحبُ الخطة — بعد أن يقع.
           *
           * **وبالطالب يُعَدّ لا بالمسار**: مَن لا موضعَ له لا موضعَ له
           * في الحفظ والمراجعة جميعاً، فكان يُدفَع له سطران فيُقرأ
           * «عشرون» لعشرة طلاب — رقمٌ يُفزع ولا يصدق.
           */
          const blindKey = `${studentId}:بدأ من الصفحة ١`;
          if (!noticed.has(blindKey) && await startedBlind(
            plan, studentId, lastPageCache, cfg.startFrom
          )) {
            noticed.add(blindKey);
            notices.push({
              studentId,
              reason: 'بدأ من الصفحة ١ — لا محفوظَ مسجَّلٌ له'
            });
          }
        } catch (error) {
          // الفحص أعلاه ليس ذرّياً مع الإنشاء: إسنادان متزامنان يجتازانه
          // معاً فيسقط أحدهما على الفهرس المانع للتكرار. وهو ليس خطأً
          // يُفشل الإسناد كلَّه — للطالب جدولُه، وذاك هو المقصود.
          if (error.code === 11000) {
            skipped.push({ studentId, track, reason: 'له جدولٌ أصلاً' });
            continue;
          }
          throw error;
        }
      }
    }
  return { created, skipped, notices };
}
exports.__generateSchedules = generateSchedules;


// @desc    إسناد جدول الخطة إلى طالب أو إلى طلاب حلقة
// @route   POST /api/plan-progress/assign
// @access  Private (super_admin, admin, teacher)
exports.assignPlan = async (req, res) => {
  try {
    const { planId, studentIds, groupId } = req.body;
    const plan = await StudyPlan.findOne({
      _id: planId,
      institute: req.user.institute
    });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'الخطة غير موجودة' });
    }

    // الشيخ يُسند لطلاب حلقاته وحدهم
    let targets = [];
    if (Array.isArray(studentIds) && studentIds.length) {
      targets = studentIds.map((s) => s.toString());
    } else if (groupId) {
      const group = await Group.findOne({
        _id: groupId,
        institute: req.user.institute
      }).select('_id teacher').lean();
      if (!group) {
        return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
      }
      // inGroupQuery لا استعلامٌ مكتوبٌ بيد: الانتساب مكتوبٌ في حقلين
      // (`group` القديم و`groups` الجديد) داخل عضوية الدار نفسها، وقراءتهما
      // خارج $elemMatch تُطابق عضويةَ دارٍ أخرى
      const inGroup = await User.find(
        User.inGroupQuery(req.user.institute, group._id, ['student'])
      ).select('_id').lean();
      targets = inGroup.map((u) => u._id.toString());
    }
    if (targets.length === 0) {
      return res.status(400).json({ success: false, message: 'حدد طالباً واحداً على الأقل' });
    }

    if (req.user.role === 'teacher') {
      const taught = await Group.find({
        institute: req.user.institute,
        teacher: req.user._id
      }).select('_id').lean();
      const ids = taught.map((g) => g._id.toString());
      const students = await User.find({ _id: { $in: targets } })
        .select('memberships groups');
      const outside = students.filter((s) => {
        const enrolled = s.groupIdsFor
          ? s.groupIdsFor(req.user.institute)
          : [];
        return !enrolled.some((g) => ids.includes(g.toString()));
      });
      if (outside.length) {
        return res.status(403).json({
          success: false,
          message: 'بعض من اخترتهم خارج حلقاتك'
        });
      }
    }

    const { created, skipped, notices } = await generateSchedules({
      institute: req.user.institute,
      plan,
      targets,
      groupId,
      by: req.user._id
    });

    if (created.length === 0 && skipped.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'لا مسار مُفعَّل في هذه الخطة — فعّل الحفظ أو المراجعة'
      });
    }

    res.status(201).json({
      success: true,
      message: `أُسند ${created.length} جدولاً`,
      data: { created: created.length, skipped, notices }
    });
  } catch (error) {
    logger.error('Error in assignPlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إسناد الخطة' });
  }
};

// @desc    جداول طالب (أو جداولي)
// @route   GET /api/plan-progress/student/:id
// @access  Private
exports.getStudentProgress = async (req, res) => {
  try {
    const studentId = req.params.id;
    // النطاق لا الدور: فحصُ الدور وحده يجعل كلَّ شيخٍ في الدار يقرأ
    // جدول كل طالب وعلاماته وملاحظاته — وهو ما تمنعه بقيّة الشاشات
    // بـcanViewStudent، فيلزم أن تُمنعه هذه أيضاً
    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرّح' });
    }

    // بلا lean: `pace` دالّةٌ على الوثيقة تُسقطها lean، وجلبُ المجموعة
    // مرتين ليُحسب ما تحسبه واحدة عبثٌ في طلبٍ يتكرّر مع كل تسميع
    const docs = await PlanProgress.find({
      institute: req.user.institute,
      student: studentId,
      isActive: true
    }).populate('plan', 'title period scope');

    res.status(200).json({
      success: true,
      data: docs.map((d) => ({ ...d.toObject(), pace: d.pace() }))
    });
  } catch (error) {
    logger.error('Error in getStudentProgress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الجدول' });
  }
};

/** ما يُعرَض من لقاءٍ داخل بطاقته */
const cardSide = (progress, item) => ({
  progressId: progress._id,
  index: item.index,
  type: item.type,
  fromPage: item.fromPage,
  toPage: item.toPage,
  newFromPage: item.newFromPage,
  newToPage: item.newToPage,
  pages: item.pages,
  part: item.part,
  /**
   * السورُ التي في مقرَّر اللقاء — «المجادلة» لا «الصفحة ٥٤٢» وحدها.
   *
   * ويُحسَب في الخادم لا في الهاتف: جدولُ السور مئةٌ وأربع عشرة، ولو
   * كُتب في الموضعين لَافترقا يوماً ولا يُدرى أيُّهما الصواب.
   */
  surahs: labelOf(item),
  // ومقرَّرُ الآيات يُرسَل صريحاً ليُعرَض ويُحرَّر
  fromAyah: item.fromAyah || null,
  toAyah: item.toAyah || null,
  /**
   * **كم آيةً في مقرَّر هذا اللقاء** — ليُسجَّل المنفَّذُ منها بالآية.
   *
   * ويُحسَب ههنا لا في التطبيق: جدولُ حدود الصفحات بالآيات في الخادم،
   * ولو نُقل إلى العميل لَصار جدولانِ يفترقان — ولو سُئل عنه في طلبٍ
   * ثانٍ لَانتظر الشيخُ وهو في الدرس.
   *
   * و`null` لمقرَّرٍ يبدأ أو ينتهي بنصف صفحة: لا تُعرَف آياتُه يقيناً،
   * فلا يُعرَض له بابُ الآيات أصلاً بدل أن يُفتَح ثمّ يُردّ.
   */
  assignedAyahs: (() => {
    const a = startAyahOf(item);
    const b = endAyahOf(item);
    if (!a || !b || b < a) return null;
    return b - a + 1;
  })(),
  /**
   * **وموضعُ النصف مثلُه** — وهذه بطاقةٌ تُنتقى حقولُها بيد، فما لم
   * يُكتب فيها لا يصل وإن كان في الوثيقة.
   *
   * وبها يقرأ الشيخُ مقرَّرَ اللقاء وهو يُسجّل الحضور — أقربُ شاشةٍ
   * إليه في الدرس. فبلا هذه الأربعة يقرأ «الصفحة ٣٤٢» لطالبٍ مقرَّرُه
   * نصفُها، ويقرؤها مرّتين متطابقتين في لقاءين.
   *
   * و`??` لا `||`: أعلى الصفحة **صفر**، فيُسقطه `||` إلى `null` فيصير
   * النصفُ الأوّلُ بلا وسمٍ والثاني موسوماً — وهو أسوأُ من إسقاطهما
   * جميعاً، إذ يُقرأ المدى حينئذٍ «الصفحات ٣٤٢-٣٤٢ (الأسفل)».
   */
  fromHalf: item.fromHalf ?? null,
  toHalf: item.toHalf ?? null,
  newFromHalf: item.newFromHalf ?? null,
  newToHalf: item.newToHalf ?? null,
  units: item.units == null ? null : item.units,
  testNumber: item.testNumber,
  status: item.status,
  score: item.score,
  doneAt: item.doneAt,
  edited: item.edited,
  note: item.note
});

// @desc    لقاءات الطالب مجموعةً — بطاقةٌ لكل لقاء فيها حفظُه ومراجعتُه
// @route   GET /api/plan-progress/meetings/:studentId
// @access  Private (الطالب لنفسه، وشيخه وأولياء أمره والإدارة)
//
// الجدولان مستقلّان في الحفظ (لكلّ مسارٍ وثيقتُه) ومجموعان في العرض:
// الطالب لا يحضر لقاءَ حفظٍ ولقاءَ مراجعةٍ، بل يحضر لقاءً واحداً فيه
// الاثنان. فيُجمعان هنا برقم اللقاء لا في الهاتف، لئلّا يختلف جمعُ
// شاشةٍ عن جمع أخرى.
exports.getMeetings = async (req, res) => {
  try {
    if (!(await canViewStudent(req, req.params.studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرّح' });
    }

    // **وتاريخُ اليوم يُسأل مع الجداول لا بعدها.** فلا يتوقّف أحدُهما
    // على الآخر، وكانا يُنتظَران واحداً بعد واحدٍ فيُجمَع زمنُهما على
    // شاشةٍ يفتحها الطالبُ في كلّ يوم
    const [docs, today] = await Promise.all([
      PlanProgress.find({
        institute: req.user.institute,
        student: req.params.studentId,
        isActive: true
      })
        // **ومرتَّبةً لأنّ أوّلَها هو المعتَبَر.** فالخطةُ وحدودُها
        // وحلقتُها تُقرأ من `docs[0]`، و`find` بلا ترتيبٍ لا تعِد
        // بشيء: فلو كان للطالب خطّتان لَتبدّلت الخطةُ المعروضةُ بين
        // طلبٍ وطلبٍ — فيقرأ الطالبُ فصلاً ثمّ يُحدِّث الشاشةَ فيقرأ
        // غيرَه، **ولا يُدرى أيُّهما الصواب**
        .sort({ createdAt: 1, _id: 1 })
        .populate('plan', 'title period scope term startDate endDate'),
      instituteToday(req.user.institute)
    ]);

    /**
     * **ولكلّ لقاءٍ يومُه وتاريخُه.**
     *
     * فاللقاءُ ليس رقماً مجرّداً: حلقةٌ دوامُها السبتَ والثلاثاءَ
     * والخميس، وفصلُها يبدأ في يومٍ معلوم — فاللقاءُ الأوّل أوّلُ يومٍ
     * من أيامها يقع في ذلك اليوم أو بعده، والثاني ما يليه. وكان
     * الطالبُ يقرأ «اللقاء ٧» ولا يدري متى هو، والشيخُ يعدّ على أصابعه
     * أيَّ لقاءٍ يُسجّل اليوم.
     *
     * ويُحسَب ولا يُخزَّن: لو خُزّن لَتجمّد عند تبديل أيام الدوام أو
     * تاريخِ البدء، فيبقى في الجدول تاريخٌ لا يوافق حلقتَه.
     *
     * ---
     *
     * **وجداولُ خطّةٍ واحدة: التي يُعرَض فصلُها.**
     *
     * فهذه الشاشةُ تعرض فصلاً واحداً تُدمَج فيه مساراتُه بأرقام
     * لقاءاته، وعنوانُه وحدودُه من أوّل الجداول. وكان الدمجُ يعمّ
     * **جداولَ الطالب كلَّها**، وقد تكون من خطّتين: خطةُ حلقته وخطّةٌ
     * فردية له.
     *
     * فيجتمع مسارانِ متشابهان من خطّتين في بطاقةٍ واحدة، **فيكتب
     * ثانيهما فوق أوّلهما**: تُعرَض الصفحةُ ٥٠٠ من الفردية تحت عنوان
     * «خطةِ الحلقة»، ومقرَّرُ الحلقة يُمحى من العرض. ولا يُرى ذلك
     * خطأً: بطاقةٌ تامّةٌ تحمل مقرَّرَ خطةٍ وعنوانَ أخرى.
     *
     * **ولا تُؤرَّخ لقاءاتُ خطّةٍ بتقويم غيرها**: الحدودُ والأيامُ من
     * أوّل الجداول، فلقاءاتُ الثانية تُعطى تواريخَ ليست لها.
     *
     * فتُقصَر على خطّةٍ واحدة — **والبطاقةُ واحدةٌ فلا تحمل تاريخين،
     * فحسابُ تاريخٍ لكلّ جدولٍ لا يُصلح هذا بل يُخفيه**. وما بقي من
     * خطط الطالب له صفٌّ بحدوده في `getNextItems`، فلا يضيع.
     */
    const planKey = (d) => String(d?.plan?._id ?? d?.plan ?? '');
    // **وآخرُ ما أُسند هو المعروض لا أوّلُه.** فالدمجُ كان يكتب
    // ثانيَ الجداول فوق أوّلها، فآخرُ ما أُسند هو الذي كان يُرى
    // فعلاً — فقصرُه على أوّلها قلبُ ما يعرفه صاحبُ الدار، لا إصلاح
    const ref = docs[docs.length - 1];
    const mine = docs.filter((d) => planKey(d) === planKey(ref));

    const groups = await groupsOf(mine);
    /**
     * **وحلقةُ الجدول الذي تُقرأ منه الخطةُ وحدودُها** (`docs[0]`)
     * وحدَها — **ولا يُلتمَس لها بديل**.
     *
     * فكان يُلتمَس أوّلُ جدولٍ لها حلقة، وذلك يستقيم لو كان الجدولان
     * لخطّةٍ واحدة. والجداولُ ههنا جداولُ الطالب كلُّها: حفظٌ ومراجعةٌ
     * لخطّةٍ، وقد تكون معها خطّةٌ أخرى في حلقةٍ أخرى. فإن كان `docs[0]`
     * لخطّةٍ بلا حلقة (خطةُ الدار) لَاستُعيرت لها أيامُ حلقةٍ لا تخصّها،
     * فتُؤرَّخ لقاءاتُها بأيامٍ ليست أيامَها. والخطةُ الواحدة مسارُها
     * وثانيه يحملان حلقتَها جميعاً، فلا بديلَ يُحتاج إليه.
     */
    const group = mine[0]?.group
      ? groups.get(String(mine[0].group)) || null
      : null;

    const byIndex = new Map();
    for (const doc of mine) {
      const track = doc.track === 'review' ? 'review' : 'memorize';
      for (const item of doc.items) {
        if (!byIndex.has(item.index)) {
          byIndex.set(item.index, { index: item.index });
        }
        byIndex.get(item.index)[track] = cardSide(doc, item);
      }
    }

    const meetings = [...byIndex.values()].sort((a, b) => a.index - b.index);
    for (const m of meetings) {
      const sides = [m.memorize, m.review].filter(Boolean);
      const done = sides.filter((s) => s.status === 'done').length;
      const absent = sides.filter((s) => s.status === 'absent').length;
      // «سمّع الحفظ ولم يسمّع المراجعة» حالٌ قائمةٌ بنفسها لا تُخلط
      // بالغياب ولا بالإتمام: بطاقةٌ نصفُها منجَز
      if (absent === sides.length) m.status = 'absent';
      else if (done === sides.length) m.status = 'done';
      else if (done > 0 || absent > 0) m.status = 'partial';
      else m.status = 'pending';

      const scores = sides
        .map((s) => s.score)
        .filter((s) => typeof s === 'number');
      m.score = scores.length
        ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100
        : null;
    }

    const plan = mine[0]?.plan || null;
    const { startDate, endDate, days } = termOf(mine[0], group);
    // ويُطلَب من التواريخ ما يبلغ **أعلى رقم**، لا عددَ اللقاءات: هما
    // سواءٌ ما دامت الأرقامُ متّصلةً من واحد، فإن انخرمت يوماً قصُرت
    // المصفوفةُ عن آخرها فبقي بلا تاريخ
    // **وبلا لقاءاتٍ لا تُحسَب تواريخ.** فـ`meetingDates` بلا عددٍ
    // تُعطي ما يسعه الفصلُ كلَّه — وهو المقصود في `meetingsFitting` —
    // فلو مرّ عليها صفرٌ ههنا لبُني تقويمُ فصلٍ كاملٍ لا يُطابَق به شيء
    const lastIndex = meetings.reduce((n, m) => Math.max(n, m.index || 0), 0);
    const dates = lastIndex > 0
      ? meetingDates({ startDate, endDate, days, count: lastIndex })
      : [];
    // **ويُطابَق التاريخُ برقم اللقاء لا بموضعه في المصفوفة.** وهما
    // سواءٌ ما دامت الأرقامُ متّصلةً من واحد، فإن انخرمت يوماً أُعطي
    // اللقاءُ تاريخَ غيره بلا خطأٍ يُرى — والخطأُ الصامتُ في المواعيد
    // يُحضِر الطالبَ في غير يومه
    meetings.forEach((m) => {
      const at = dates[m.index - 1] || null;
      m.plannedDate = at ? at.toISOString() : null;
      m.plannedDay = at ? dayName(at) : '';
      /**
       * **ولقاءٌ بلا تاريخٍ يُقال سببُه.**
       *
       * فخلوُّ التاريخ وجهان: جدولٌ لا تُحسَب تواريخُه أصلاً (لا أيامَ
       * ولا بدء)، ولقاءٌ زائدٌ على ما يسعه الفصل. والثاني هو الذي شكا
       * منه صاحبُ الدار: عددٌ يُورَّث من خطة الحلقة لا تسعه مدّةُ
       * الفصل، فتبقى لقاءاتٌ بلا موضعٍ من التقويم.
       *
       * ولولا هذا الوسمُ لَاستوى البابان في العرض: فراغٌ لا يُدرى
       * أعطبٌ هو أم زيادةٌ على الفصل.
       *
       * **وقطعُ التواريخ وجهان، وأحدُهما لا يبلغ ههنا.**
       *
       * فـ`dates` تُقصَر بنهاية الفصل، وتُقصَر كذلك بـ`MAX_MEETINGS`.
       * ولو بلغ الثاني لَقيل «بعد نهاية الفصل» لِلقاءٍ هو بعد **حدّ
       * الحفظ** لا بعد الفصل. **ولا يبلغ**: حدُّ التواريخ هو حدُّ
       * `term.totalMeetings` في النموذج نفسُه (كلاهما `MAX_MEETINGS`
       * من مصدرٍ واحد)، فلا تُولَّد لقاءاتٌ تزيد عليه فتُقطَع به.
       * فمن رفع أحدهما دون الآخر يوماً فليُفرِّق الوسمَين.
       */
      m.beyondTerm = !at && dates.length > 0 && m.index > dates.length;
    });

    /**
     * **والإشارةُ على لقاء اليوم، لا على أوّل ما لم يُنفَّذ.**
     *
     * فمن فاته لقاءٌ ولم يُسجَّل غيابُه بقيت الإشارةُ عليه أبداً، ويقرأ
     * الشيخُ «اللقاء ٣» وهو يُسجّل السابع. وهي الإشارةُ نفسُها التي
     * تُملي مادّةَ اليوم في شاشة التسميع، فلا تفترقان.
     *
     * ويومٌ ليس من أيام الجدول يرجع إلى أقدم معلَّق — وهو الصواب في
     * جلسة الاستدراك. ومن سُجّل لقاءُ يومه فالإشارةُ على الذي يليه لا
     * على أقدم ما فاته: انظر `workingItem`.
     */
    const todayIndex = todayMeetingIndex({
      startDate, endDate, days, count: lastIndex, today
    });
    const next = workingItem(meetings, todayIndex);
    if (next) next.isNext = true;

    res.status(200).json({
      success: true,
      data: {
        meetings,
        nextIndex: next ? next.index : null,
        summary: {
          total: meetings.length,
          done: meetings.filter((m) => m.status === 'done').length,
          partial: meetings.filter((m) => m.status === 'partial').length,
          absent: meetings.filter((m) => m.status === 'absent').length,
          pending: meetings.filter((m) => m.status === 'pending').length
        },
        tracks: mine.map((d) => ({
          progressId: d._id,
          track: d.track,
          config: d.config || {},
          pace: d.pace()
        })),
        // وحدودُه من `termOf` كما حُسبت التواريخُ بها — ولا تُعاد
        // قراءتُها ههنا: موضعان يقرآن حقلَين بعينهما يفترقان يوماً
        term: {
          title: plan?.title || '',
          startDate,
          endDate,
          totalMeetings: plan?.term?.totalMeetings ?? null
        }
      }
    });
  } catch (error) {
    logger.error('Error in getMeetings:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب اللقاءات' });
  }
};

// @desc    لقاء اليوم لطالب — ما يُعرَض على الشيخ في شاشة التسميع
// @route   GET /api/plan-progress/next/:studentId
// @access  Private (super_admin, admin, teacher)
exports.getNextItems = async (req, res) => {
  try {
    // المسار مقصورٌ على الأدوار في الموجّه، والنطاق يُفحص هنا: شيخُ
    // حلقةٍ لا يرى مادّة طلاب غيره ولا سرعتهم
    if (!(await canViewStudent(req, req.params.studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرّح' });
    }
    // وتاريخُ اليوم مع الجداول لا بعدها — ولا يتوقّف أحدُهما على الآخر
    const [docs, today] = await Promise.all([
      PlanProgress.find({
        institute: req.user.institute,
        student: req.params.studentId,
        isActive: true
      })
        // ومرتَّبةً ليثبُت ترتيبُ الصفوف في الجواب بين طلبٍ وطلب
        .sort({ createdAt: 1, _id: 1 })
        .populate('plan', 'title term startDate endDate'),
      instituteToday(req.user.institute)
    ]);

    // أيامُ الجدول — ولكلِّ جدولٍ حلقتُه لا حلقةُ أوّلِه: `groupsOf`
    const groups = await groupsOf(docs);

    const out = docs
      .map((d) => {
        /**
         * **مادّةُ اليوم من لقاء تاريخه لا من أوّل معلَّق.**
         *
         * فمن انضمّ في منتصف الفصل وجد أمامه لقاءاتٍ مضت ولم تُعقَد
         * له، فكان تسميعُه يُكتَب في أوّلها — فتبقى خطّتُه متأخّرةً
         * عنه بقدر ما فاته أبداً، وهو يُسمّع صفحةً بكلّ لقاء.
         *
         * ويومٌ ليس من أيام الجدول يرجع إلى أقدم معلَّق: وهو الصواب في
         * جلسة الاستدراك. ومن سُجّل لقاءُ يومه فالذي يليه لا أقدمُ
         * ما فاته: انظر `workingItem`.
         */
        // **وجدولٌ بلا لقاءاتٍ لا يُحسَب له تقويم.** فـ`meetingDates`
        // بلا عددٍ تُعطي ما يسعه الفصلُ كلَّه — وهو المقصود في
        // `meetingsFitting` — فلو مرّ عليها صفرٌ ههنا لبُنيت تواريخُ
        // فصلٍ كاملٍ لِجدولٍ لا شيءَ فيه يُشار إليه
        const lastIndex = d.items.reduce(
          (n, i) => Math.max(n, i.index || 0), 0
        );
        if (lastIndex === 0) return null;

        const at = todayMeetingIndex({
          ...termOf(d, groups.get(String(d.group))),
          count: lastIndex,
          today
        });
        const item = workingItem(d.items, at);
        if (!item) return null;
        // ومعه لقاءُ المرّة القادمة: «واجب الحلقة القادمة يُعبَّأ تلقائياً»
        // — يُقرأ منه ما يُملى على الطالب قبل أن ينصرف
        const following = d.items.find(
          (i) => i.status === 'pending' && i.index > item.index
        );
        // والسورُ مع الصفحة هنا أيضاً: هذه هي التي تُملي على الشيخ
        // مادّةَ اليوم في شاشة الحضور، فيقرأ «ص٥٤٢ المجادلة»
        const named = (i) => (i
          ? {
              ...i.toObject(),
              surahs: labelOf(i)
            }
          : null);
        return {
          progressId: d._id,
          track: d.track,
          planTitle: d.plan?.title || '',
          item: named(item),
          next: named(following),
          pace: d.pace()
        };
      })
      .filter(Boolean);

    res.status(200).json({ success: true, data: out });
  } catch (error) {
    logger.error('Error in getNextItems:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب لقاء اليوم' });
  }
};

// @desc    تعديل لقاء: مداه أو حاله أو علامته
// @route   PATCH /api/plan-progress/:id/items/:index
// @access  Private (super_admin, admin, teacher لحلقاته)
//
// هذا هو باب التعديل الذي شدّدت عليه الدار: الشيخ يرفع الكمية أو
// يخفضها، ويسجّل الغياب، ويضع العلامة — كلٌّ على حدة.
exports.updateItem = async (req, res) => {
  try {
    const progress = await PlanProgress.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!progress) {
      return res.status(404).json({ success: false, message: 'الجدول غير موجود' });
    }
    if (!(await canEdit(req.user, progress))) {
      return res.status(403).json({ success: false, message: 'يعدّل الجدولَ شيخُ الحلقة أو إدارة الدار' });
    }

    const idx = Number(req.params.index);
    const item = progress.items.find((i) => i.index === idx);
    if (!item) {
      return res.status(404).json({ success: false, message: 'اللقاء غير موجود' });
    }

    const b = req.body || {};
    let touchedRange = false;

    if (b.fromPage !== undefined || b.toPage !== undefined) {
      const from = Number(b.fromPage ?? item.fromPage);
      const to = Number(b.toPage ?? item.toPage);
      if (!Number.isInteger(from) || !Number.isInteger(to) ||
          from < 1 || to > 604 || from > to) {
        return res.status(400).json({
          success: false,
          message: 'المدى غير صحيح — من ١ إلى ٦٠٤ والبداية قبل النهاية'
        });
      }
      item.fromPage = from;
      item.toPage = to;
      item.pages = to - from + 1;
      item.part = partOfPage(to);
      /**
       * **والوسمُ يتبع المدى المكتوب.**
       *
       * الجدولُ المقسومُ بآيةٍ أو بنصفٍ يحمل وسمَه، فلو أُبقي على قديمه
       * بعد تحرير المدى بيد الشيخ لَبقي الوصفُ يقول «المجادلة ١–٦» وقد
       * صار المدى صفحتين — والوصفُ يُقرأ من الوسم قبل الصفحتين.
       *
       * وكان المكيالُ يُعرَف بـ`units != null`، وهو **ليس علامةَ آيات**:
       * القسمةُ بالصفحات تكتبه أيضاً (عددَ صفحات)، والقسمةُ بالأنصاف
       * تكتبه (عددَ أنصاف). فكان تحريرُ مدىً في جدولٍ مقسومٍ بالصفحات
       * يَسِمُه بآياتٍ لم تكن فيه — فيصير وصفُه «المجادلة ١–٦»؛ وتحريرُ
       * مدىً في جدولٍ مقسومٍ بالأنصاف يكتب في `units` **عددَ آيات**
       * (مئاتٍ) وهو يُقرأ في إعادة التوزيع عددَ أنصاف، فتفسد القسمةُ
       * كلُّها بعده.
       *
       * فيُعرَف المكيالُ بوسمِه هو، والمكتوبُ صفحاتٌ كاملة:
       *   بالآيات — من أوّل آيةٍ في أوّل صفحةٍ إلى آخر آيةٍ في آخرها.
       *   بالأنصاف — لا نصفَ في صفحاتٍ كاملة، فيُمحى الوسمُ ويبقى
       *              المكيالُ أنصافاً (صفحةٌ = نصفان) كي تستقيم القسمة.
       *   بالصفحات — عددُ صفحاته.
       *
       * **ونصفُ الصفحة يُكتَب في المدى كما يُكتَب في المنفَّذ.**
       *
       * فمقرَّرٌ يبدأ من أسفل صفحةٍ أو ينتهي عند أعلاها أمرٌ قائمٌ في
       * الجداول المقسومة أنصافاً، وكان تحريرُ المدى **يمحو الأنصاف**
       * ويُعيد الصفحةَ كاملة — فيُرفَع المقرَّرُ على صاحبه بنصفٍ لم
       * يُرِده الشيخ.
       *
       * و`null` محوٌ مقصود: يرجع المقرَّرُ صفحاتٍ كاملة.
       */
      const halfOf = (v, dflt) => {
        if (v === undefined) return dflt;
        if (v === null || v === '') return null;
        const n = Number(v);
        return n === 1 ? 1 : (n === 0 ? 0 : undefined);
      };
      const fh = halfOf(b.fromHalf, item.fromHalf ?? null);
      const th = halfOf(b.toHalf, item.toHalf ?? null);
      if (fh === undefined || th === undefined) {
        return res.status(400).json({
          success: false,
          message: 'موضعُ النصف أعلى الصفحة (٠) أو أسفلها (١)'
        });
      }
      // ولا نصفَ لطرفٍ دون طرف: المدى يُوصَف بطرفيه معاً
      const bothHalves = fh != null && th != null;
      if (bothHalves && halfOrd(to, th) < halfOrd(from, fh)) {
        return res.status(400).json({
          success: false,
          message: 'المدى غير صحيح — البدايةُ بعد النهاية'
        });
      }

      const pageCount = to - from + 1;
      const wasAyah = item.fromAyah != null || item.toAyah != null;
      const wasHalf = item.fromHalf != null || item.toHalf != null;
      if (bothHalves) {
        // والمكيالُ أنصافٌ صريحة — فلا يُشتقّ من عدد الصفحات
        const halves = halfOrd(to, th) - halfOrd(from, fh) + 1;
        item.fromHalf = fh;
        item.toHalf = th;
        item.pages = halves / 2;
        item.units = halves;
        item.fromAyah = null;
        item.toAyah = null;
        item.newFromAyah = null;
        item.newToAyah = null;
        if (item.type === 'new') {
          item.newFromPage = from;
          item.newToPage = to;
          item.newFromHalf = fh;
          item.newToHalf = th;
        }
        if (halves % 2 !== 0) {
          const cfg = progress.config || {};
          if (!hasHalfStep(cfg) || cfg.unitKind !== 'half') {
            progress.config = { ...cfg, halfStep: true, unitKind: 'half' };
            progress.markModified('config');
          }
        }
      } else if (wasAyah) {
        const head = pageAyahs(from);
        const tail = pageAyahs(to);
        if (head && tail) {
          item.fromAyah = head.first;
          item.toAyah = tail.last;
          item.newFromAyah = head.first;
          item.newToAyah = tail.last;
          item.units = tail.last - head.first + 1;
        } else {
          item.fromAyah = null;
          item.toAyah = null;
          item.newFromAyah = null;
          item.newToAyah = null;
          item.units = null;
        }
      } else if (wasHalf) {
        item.fromHalf = null;
        item.toHalf = null;
        item.newFromHalf = null;
        item.newToHalf = null;
        item.units = pageCount * 2;
      } else if (item.units != null) {
        item.units = pageCount;
      }
      if (item.type === 'new') {
        // الجديد لا يتجاوز المدى المعروض
        item.newFromPage = Math.max(from, Math.min(item.newFromPage || from, to));
        item.newToPage = to;
      }
      touchedRange = true;
    }

    if (b.status !== undefined) {
      if (!['pending', 'done', 'absent'].includes(b.status)) {
        return res.status(400).json({ success: false, message: 'حالة غير معروفة' });
      }
      item.status = b.status;
      item.doneAt = b.status === 'pending' ? null : new Date();
      // الغياب لا علامة له — وتركُ علامةٍ سابقة عليه يخلط الحساب
      if (b.status !== 'done') item.score = null;
    }

    if (b.score !== undefined) {
      if (b.score === null || b.score === '') {
        item.score = null;
      } else {
        const s = Number(b.score);
        if (!Number.isFinite(s) || s < 0 || s > 100) {
          return res.status(400).json({ success: false, message: 'العلامة من صفر إلى مئة' });
        }
        item.score = Math.round(s * 100) / 100;
        if (item.status === 'pending') {
          item.status = 'done';
          item.doneAt = new Date();
        }
      }
    }

    /**
     * **ما حفظه الطالبُ فعلاً — وقد يكون أقلَّ من مقرَّره.**
     *
     * شكا شيخٌ أنّ طالبَه قُرِّرت له صفحةٌ فحفظ نصفَها، فلم يجد باباً
     * يقوله: الحقلان «من صفحة» و«إلى صفحة» صحيحان لا كسرَ فيهما، فإمّا
     * أن يُتمَّه على صفحةٍ كاملةٍ — **فيضيع النقصُ وتسبق الخطةُ
     * صاحبَها** — أو يَدَعه معلَّقاً.
     *
     * وهذا بابُه: يُكتَب ما نُفِّذ أنصافاً، فيُحسَب موضعُ الوقوف من
     * **بداية مقرَّره** لا من أوّل الصفحة، ويُقصَر المدى عليه. ثمّ
     * تتولّى إعادةُ التوزيع ترحيلَ الباقي إلى ما بعده.
     *
     * **ولا يُقبَل أكثرُ من المقرَّر**: من سمّع زيادةً فبابُه تحريرُ
     * المدى — وهو قائم. وهذا الحقلُ لِما نُفِّذ **من** مقرَّره.
     *
     * وصفرٌ مقبول: حضر ولم يُسمِّع شيئاً، فتعود مادّتُه كلُّها.
     */
    if (b.donePages !== undefined) {
      const assigned = Number(item.pages) || 0;
      const d = Number(b.donePages);
      if (!Number.isFinite(d) || d < 0 || Math.round(d * 2) !== d * 2) {
        return res.status(400).json({
          success: false,
          message: 'المنفَّذ يُكتب صفحاتٍ أو أنصافاً — ٠٫٥ أو ١ أو ١٫٥'
        });
      }
      if (assigned > 0 && d > assigned) {
        return res.status(400).json({
          success: false,
          message: `المنفَّذ أكثرُ من المقرَّر (${assigned}) — حرِّر المدى إن سمّع زيادة`
        });
      }

      const startPage = item.newFromPage || item.fromPage;
      const startHalf = item.newFromHalf ?? item.fromHalf ?? 0;
      const halves = Math.round(d * 2);
      item.pages = d;
      if (halves > 0) {
        const end = halfOrd(startPage, startHalf) + halves - 1;
        item.fromPage = startPage;
        item.fromHalf = startHalf;
        item.toPage = pageOfOrd(end);
        item.toHalf = halfOfOrd(end);
        item.part = partOfPage(item.toPage);
        if (item.type === 'new') {
          item.newFromPage = startPage;
          item.newFromHalf = startHalf;
          item.newToPage = item.toPage;
          item.newToHalf = item.toHalf;
        }
      }
      item.units = halves;
      item.edited = true;
      if (item.status === 'pending') {
        item.status = 'done';
        item.doneAt = new Date();
      }

      // **ونصفٌ يُسجَّل يُصيِّر مكيالَ الجدول نصفاً — ويبقى.** انظر
      // `hasHalfStep`: بلا ذلك يُقرأ النصفُ صفراً فيُعاد على الطالب
      if (halves % 2 !== 0) {
        const cfg = progress.config || {};
        if (!hasHalfStep(cfg) || cfg.unitKind !== 'half') {
          progress.config = { ...cfg, halfStep: true, unitKind: 'half' };
          progress.markModified('config');
        }
      }
    }

    /**
     * **ما حفظه الطالبُ فعلاً — بالآية.**
     *
     * الصفحةُ عشرُ آياتٍ وقد حفظ ثمانياً. والنقصُ آيتان: قد تكونان
     * سطراً وقد تكونان نصفَ صفحةٍ أو أكثر — فلا يَصدُق فيهما مكيالُ
     * النصف. فيُكتب ما حفظ بطرفيه، ويُرحَّل الباقي كما يُرحَّل الأنصاف.
     *
     * **والشيخُ هو الذي يقول الرقم**، فلا اشتقاقَ ولا تقدير: عندنا
     * حدودُ الصفحات بالآيات، ولا حدودَ للأنصاف — ولو اشتُقّت الآياتُ
     * من نصفِ صفحةٍ لَخرج رقمٌ مكذوبٌ يُطالَب به الطالب.
     */
    if (b.doneAyahs !== undefined) {
      const n = Number(b.doneAyahs);
      if (!Number.isInteger(n) || n < 0) {
        return res.status(400).json({
          success: false,
          message: 'المنفَّذ بالآيات يُكتب عدداً صحيحاً — ٠ أو ٣ أو ٨'
        });
      }

      const startAyah = startAyahOf(item);
      const endAyah = endAyahOf(item);
      if (!startAyah || !endAyah) {
        return res.status(400).json({
          success: false,
          message: 'مقرَّرُ هذا اللقاء يبدأ أو ينتهي بنصف صفحة، '
            + 'فلا تُعرَف آياتُه — سجّله بالأنصاف أو حرِّر المدى'
        });
      }

      const assigned = endAyah - startAyah + 1;
      if (n > assigned) {
        return res.status(400).json({
          success: false,
          message: `المنفَّذ أكثرُ من المقرَّر (${assigned} آية) — `
            + 'حرِّر المدى إن سمّع زيادة'
        });
      }

      item.pages = n === 0 ? 0 : pagesOfAyahs(startAyah, startAyah + n - 1);
      item.units = n;
      if (n > 0) {
        const stop = startAyah + n - 1;
        item.fromAyah = startAyah;
        item.toAyah = stop;
        item.fromPage = pageOfAyah(startAyah);
        item.toPage = pageOfAyah(stop);
        // **والأنصافُ تُمحى صراحةً**: مكيالانِ على مدىً واحدٍ يتنازعان،
        // و`halfRange` تصف بالأنصاف ما وُسم بها فيُقرأ المدى مرّتين
        item.fromHalf = null;
        item.toHalf = null;
        item.part = partOfPage(item.toPage);
        if (item.type === 'new') {
          item.newFromAyah = startAyah;
          item.newToAyah = stop;
          item.newFromPage = item.fromPage;
          item.newToPage = item.toPage;
          item.newFromHalf = null;
          item.newToHalf = null;
        }
      }
      item.edited = true;
      if (item.status === 'pending') {
        item.status = 'done';
        item.doneAt = new Date();
      }

      // **والمكيالُ يصير آياتٍ ويبقى** — انظر `hasAyahStep`: بلا الوسم
      // يُعيد `regenerate` اشتقاقَه صفحاتٍ فيذهب موضعُ وقوف الطالب
      const cfg = progress.config || {};
      if (!hasAyahStep(cfg) || cfg.unitKind !== 'ayah') {
        progress.config = { ...cfg, ayahStep: true, unitKind: 'ayah' };
        progress.markModified('config');
      }
    }

    if (b.note !== undefined) item.note = String(b.note).slice(0, 300);
    if (touchedRange) item.edited = true;

    // ثم تُعاد قسمة ما بقي على ما بقي — تلقائياً، فهذا لبّ الخطة الفصلية:
    // «لو غاب في الحادي عشر تُقسَّم الكميةُ المتبقية على اللقاءات
    // المتبقية لنحافظ على الخطة». وهي لا تمسّ إلا اللقاءات المعلَّقة.
    const moved = rebalance(progress);

    await progress.save();
    res.status(200).json({
      success: true,
      message: moved > 0
        ? `تم الحفظ، وأُعيد توزيع ${moved} لقاءً`
        : 'تم الحفظ',
      data: {
        item: item.toObject(),
        pace: progress.pace(),
        // الجدول كلّه يعود حين يتزحزح: العميل لا يخمّن ما تغيّر
        items: moved > 0 ? progress.items.map((i) => i.toObject()) : undefined,
        redistributed: moved
      }
    });
  } catch (error) {
    logger.error('Error in updateItem:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حفظ اللقاء' });
  }
};

// @desc    إعادة توليد ما لم يُنفَّذ بسرعةٍ جديدة
// @route   POST /api/plan-progress/:id/regenerate
// @access  Private (super_admin, admin, teacher لحلقاته)
//
// ما جرى قد جرى: اللقاءات المنفَّذة والغيابات تبقى كما هي، ويُعاد بناء
// ما بقي وحده. وهذا ما يحتاجه الشيخ حين يتخلّف الطالب فيرفع الكمية
// ليُتمّ فصله في موعده.
exports.regenerate = async (req, res) => {
  try {
    const progress = await PlanProgress.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!progress) {
      return res.status(404).json({ success: false, message: 'الجدول غير موجود' });
    }
    if (!(await canEdit(req.user, progress))) {
      return res.status(403).json({ success: false, message: 'يعدّل الجدولَ شيخُ الحلقة أو إدارة الدار' });
    }

    // الجدول الكمّي لا يُعاد توليده بل تُعدَّل حدوده: كميةُ الفصل أو عددُ
    // لقاءاته، ثم تُقسَم البقيّةُ على البقيّة. والمنفَّذ محفوظٌ بحاله،
    // وأرقامُ اللقاءات لا تُعاد — التسميعُ المحجوز يُشير إليها.
    if (isQuantity(progress.config)) {
      const cfg = { ...progress.config };
      const b = req.body || {};

      if (b.amount != null && b.amount !== '') {
        const unit = b.amountUnit === 'page'
          ? 'page'
          : (b.amountUnit === 'part' ? 'part' : cfg.amountUnit);

        /**
         * **والاتجاهُ يُقرأ هنا كما يُقرأ في التوليد الأول.**
         *
         * وكان هذا الموضع يحسب آخرَ الصفحات صاعداً دائماً: فمن جدولُه
         * نازلٌ من ٥٤٢ وله أربعون صفحةً كان يُكتب له ٥٨١ — وهي في الاتجاه
         * الآخر تماماً — والصوابُ ٥٤١، وهي **قبل** بدايته.
         *
         * وكان يكتب `lastPage` ولا يكتب `pages`، والنازلُ لا يُوصَف
         * بطرفين. فيبقى العددُ القديم فيُقسَّم غيرُ ما طُلب.
         */
        const span = termSpan({
          firstPage: cfg.firstPage,
          amount: b.amount,
          amountUnit: unit,
          direction: cfg.direction
        });
        if (!span) {
          return res.status(400).json({
            success: false,
            message: 'كميةُ الفصل رقمٌ صحيح (١ فأكثر)'
          });
        }
        cfg.amount = Number(b.amount);
        cfg.amountUnit = unit;

        /**
         * ووعاءُ المراجعة يُدار على الكمية الجديدة لا يبقى على القديمة.
         *
         * التسلسلُ المحفوظ مُدارٌ على كميةٍ مضت، فلا يُقصّ ولا يُمدّ كما
         * هو — بل يُستخرَج وعاؤه (محفوظُ الطالب) ثم يُدار من جديد. ومن
         * أوقف الدورانَ يُقصَر عليه ولا يُدار عليه ما لم يقصده.
         *
         * **والقصرُ ليس صمتاً**: من أوقف الدورانَ ثم طلب أكثرَ من محفوظ
         * الطالب يُقصَر على محفوظه — إذ لا يُراجَع ما لم يُحفَظ — ويُكتب
         * `pages` بطول ما وقع فعلاً، فتظهر بقيّةُ اللقاءات «لا مقرّر»
         * في جدوله. فالخبرُ في الجدول لا في رسالةٍ تُقرأ مرّةً وتُنسى.
         */
        if (Array.isArray(cfg.sequence) && cfg.sequence.length > 0) {
          const vessel = cycleVessel(cfg.sequence);
          const seq = cfg.cycle === false
            ? vessel.slice(0, span.pages)
            : cycleSequence(vessel, span.pages);
          cfg.sequence = seq;
          cfg.pages = seq.length;
          cfg.lastPage = seq[seq.length - 1];
        } else {
          cfg.pages = span.pages;
          cfg.lastPage = span.lastPage;
        }
      }

      if (b.meetings != null && b.meetings !== '') {
        const want = Math.trunc(Number(b.meetings));
        if (!Number.isInteger(want) || want < 1 || want > 500) {
          return res.status(400).json({
            success: false,
            message: 'عدد اللقاءات من ١ إلى ٥٠٠'
          });
        }
        const held = progress.items.filter((i) => i.status !== 'pending');
        if (want < held.length) {
          return res.status(400).json({
            success: false,
            message: `لا يقلّ العدد عن ${held.length} — وهي لقاءاتٌ انعقدت`
          });
        }
        const pendingNow = progress.items.filter((i) => i.status === 'pending');
        let maxUsed = progress.items.reduce(
          (m, i) => (i.index > m ? i.index : m), 0
        );
        const want2 = want - held.length;
        if (want2 < pendingNow.length) {
          // يُقصّ من الآخر: اللقاءات الأولى أقربُ إلى الوقوع
          const keep = new Set(
            pendingNow.slice(0, want2).map((i) => i.index)
          );
          // toObject قبل الإسناد: إسنادُ وثائقٍ فرعيةٍ لها أبٌ إلى مصفوفةٍ
          // من جديد يُربك mongoose — كما في المسار المدَويّ أدناه
          progress.items = progress.items
            .filter((i) => i.status !== 'pending' || keep.has(i.index))
            .map((i) => i.toObject());
        } else {
          for (let n = pendingNow.length; n < want2; n += 1) {
            maxUsed += 1;
            progress.items.push({
              index: maxUsed,
              type: 'new',
              fromPage: cfg.firstPage,
              toPage: cfg.firstPage,
              newFromPage: cfg.firstPage,
              newToPage: cfg.firstPage,
              pages: 0,
              part: partOfPage(cfg.firstPage),
              status: 'pending'
            });
          }
        }
        cfg.meetings = want;
      }

      /**
       * **ويُعاد اشتقاقُ المكيال بعد كل تعديل.**
       *
       * فالحكمُ («أتفيض اللقاءاتُ عن الصفحات فتُقسَم آيات؟») مبنيٌّ على
       * الكمية وعدد اللقاءات — وهما بالضبط ما يُعدَّل هنا. وكان يُقرَّر
       * مرّةً عند الإسناد ثم لا يُراجَع: تُنقَص الكميةُ من عشرين صفحةً
       * إلى خمسٍ على خمسةَ عشرَ لقاءً، فتعود اللقاءاتُ الفارغةُ التي
       * وُضعت القسمةُ بالآيات لرفعها.
       *
       * ويُقلَب في الوجهين: يصير أنصافاً أو آياتٍ إن فاضت، ويعود صفحاتٍ
       * إن كفت — فتفتيتُ الصفحة حيث لا حاجةَ إليه يُثقل البطاقة بلا
       * فائدة.
       *
       * **إلّا جدولاً سُجّل فيه نصفٌ أو آيات** — فمكيالُه ذاك ولا يعود
       * صفحة. والآيةُ أولى بهذا من النصف: موضعُ الوقوف فيها مكتوبٌ
       * بطرفيه (`fromAyah`/`toAyah`)، فلو عاد الجدولُ صفحاتٍ لَبقي
       * الطرفان في لقاءٍ أُعيد وسمُه بصفحاتٍ — خبرانِ متناقضان على
       * مدىً واحد.
       *
       * فالاشتقاقُ أعلاه حكمٌ في القسمة ابتداءً («أتفيض اللقاءاتُ عن
       * الصفحات؟»)، ولا يعلم أنّ طالباً وقف في منتصف صفحة. فلو أُعيد
       * المكيالُ صفحةً لَقُرئ نصفُه صفراً — **فأُعيدت عليه صفحةٌ حفظ
       * نصفَها**، ولا يُرى ذلك خطأً: مقرَّرٌ تامُّ الصورة يبدأ قبل
       * موضعه بنصف.
       */
      // والآيةُ تسبق النصفَ في الترجيح: من سُجّل له بالآيات فطرفاه
      // مكتوبان، ولو وُسم بالأنصاف لَضاع موضعُه بينهما
      const kind = hasAyahStep(cfg)
        ? 'ayah'
        : hasHalfStep(cfg)
          ? 'half'
          : unitKindOf(cfg.splitBy, cfg.meetings, cfg.pages);
      if (kind === 'page') delete cfg.unitKind;
      else cfg.unitKind = kind;

      progress.config = cfg;
      const moved = rebalance(progress);
      await progress.save();
      return res.status(200).json({
        success: true,
        message: `أُعيد توزيع ${moved} لقاءً على ${cfg.meetings} لقاءً`,
        data: { items: progress.items, pace: progress.pace(), config: cfg }
      });
    }

    const kept = progress.items.filter((i) => i.status !== 'pending');
    const pending = progress.items.filter((i) => i.status === 'pending');
    if (pending.length === 0) {
      return res.status(400).json({ success: false, message: 'لا لقاءات باقية لإعادة توليدها' });
    }

    // من أين يُستأنف: بعد آخر صفحةٍ جديدة نُفِّذت، وإلا من أول ما بقي
    const doneNew = kept.filter((i) => i.type === 'new' && i.status === 'done');
    const pageOf = (i) => i.newFromPage || i.fromPage;
    const resumeFrom = doneNew.length
      ? Math.max(...doneNew.map((i) => i.newToPage || i.toPage)) + 1
      : Math.min(...pending.map(pageOf));

    const old = progress.config || {};

    /**
     * **والنازلُ لا يُستأنَف بـ«آخرُ ما تمّ + ١».**
     *
     * فترتيبُ زيارته ليس ترتيبَ الأرقام: من كان في الجزء ٢٨ وأتمّ ٥٥٠
     * بقي عليه ٥٥١-٥٦١ **ثمّ الجزءُ ٢٧ كلُّه**. فلو رُفع قاعُ المدى
     * إلى ٥٥١ سقط الجزءُ ٢٧ صامتاً؛ ولو أُتمّ الجزءُ ٢٨ كلُّه صار
     * القاعُ ٥٦٢ فوق السقف ٥٦١، **فقيل «لا صفحات باقية» وجزءٌ كاملٌ
     * لم يُجدوَل بعد**.
     *
     * فيُقرأ المتبقّي من اللقاءات الباقية نفسِها — وهي مرتَّبةٌ بترتيب
     * الزيارة: قاعُه أدنى صفحةٍ فيها، وبدؤه صفحةُ أوّلِها، وسقفُه آخرُ
     * الجزء الذي هو فيه.
     */
    const descend = old.direction === 'desc';
    const pendingPages = pending.map(pageOf).filter(Number.isInteger);
    const descResume = descend && pendingPages.length
      && Number.isInteger(pageOf(pending[0]))
      ? pageOf(pending[0])
      : null;
    const cfg = {
      unit: 'page',
      from: descResume != null ? Math.min(...pendingPages) : resumeFrom,
      to: Number(req.body.to) || Number(old.toPage) || Number(old.to) || 604,
      // نصفاً نصفاً لا بتراً: `trunc` كانت تُسقط النصفَ فتعود صفحة
      pagesPerMeeting: halfSteps(req.body.pagesPerMeeting, old.pagesPerMeeting),
      testsPerPart: req.body.testsPerPart == null
        ? (old.testsPerPart == null ? 4 : old.testsPerPart)
        : Math.max(0, Math.trunc(Number(req.body.testsPerPart))),
      meetings: req.body.meetings ? Number(req.body.meetings) : null,
      // واتجاهُ الجدول محفوظٌ في إعداده — فلا يُقلَب صاعداً بإعادة توليده
      direction: old.direction === 'desc' ? 'desc' : 'asc'
    };

    // المدى الأعلى القديم قد يُدخَل بالجزء أو بالسورة — يُحوَّل مرةً
    // واحدة. وكان يُحوَّل للجزء وحدَه، فيُقَصّ جدولُ «إلى الناس» عند
    // الصفحة ١١٤ بدل ٦٠٤
    if (old.unit && old.unit !== 'page' && !req.body.to) {
      const whole = UNIT_MAX[old.unit] || 604;
      cfg.to = spanOf(old.unit, 1, Number(old.to) || whole).lastPage;
    }
    // وسقفُ النازل آخرُ الجزء الذي فيه أوّلُ الباقي — لا سقفُ الخطة،
    // إذ ما فوقه قد زِير وتمّ
    if (descResume != null) {
      cfg.to = Math.min(cfg.to, partLastPage(partOfPage(descResume)));
    }
    if (cfg.from > cfg.to) {
      return res.status(400).json({ success: false, message: 'لا صفحات باقية في المدى' });
    }

    // والمُستأنَفُ يُمرَّر ولا يُحفَظ: موضعٌ عارضٌ لهذه التولِيدة وحدَها
    const { items } = generateSchedule({ ...cfg, resumeFrom: descResume });
    if (items.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'راجع المدى والكمية — الكمية أنصافُ صفحاتٍ (نصفُ صفحةٍ فأكثر)'
      });
    }

    // **الأرقام لا تُعاد أبداً**: التسميع المحجوز يُشير إلى لقائه برقمه
    // (`planItemIndex`)، فلو أُعيد ترقيم المحفوظ أو أُعطي رقمُ لقاءٍ
    // مطروحٍ للقاءٍ جديد، لخُتمت علامةُ جلسةٍ في لقاءٍ غير لقائها —
    // مدىً آخر وصفحاتٍ أخرى، بلا خطأ يظهر.
    //
    // فيُحتفظ للمنفَّذ بأرقامه كما هي، ويبدأ الجديد بعد أكبر رقمٍ
    // استُعمل قط. والفجوات في الترقيم مقصودة: أرقام اللقاءات المطروحة
    // تُترك خاليةً ولا تُملأ.
    const maxUsed = progress.items.reduce(
      (m, i) => (i.index > m ? i.index : m),
      0
    );
    progress.items = [
      ...kept.map((i) => i.toObject()),
      ...items.map((i) => ({ ...i, index: maxUsed + i.index }))
    ];
    progress.config = cfg;
    await progress.save();

    res.status(200).json({
      success: true,
      message: `أُعيد توليد ${items.length} لقاءً`,
      data: { items: progress.items, pace: progress.pace() }
    });
  } catch (error) {
    logger.error('Error in regenerate:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إعادة التوليد' });
  }
};

// @desc    حذف جدول (إيقافه)
// @route   DELETE /api/plan-progress/:id
// @access  Private (super_admin, admin)
exports.deleteProgress = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'معرف غير صحيح' });
    }
    const doc = await PlanProgress.findOneAndDelete({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!doc) {
      return res.status(404).json({ success: false, message: 'الجدول غير موجود' });
    }
    res.status(200).json({ success: true, message: 'تم حذف الجدول' });
  } catch (error) {
    logger.error('Error in deleteProgress:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في الحذف' });
  }
};

// تُكشَف للاختبار وحده: هي دالّةٌ خالصةٌ على `{ config, items }` وإن كانت
// تُستدعى بوثيقةٍ من قاعدة البيانات، وعطبُها لا يظهر إلّا عند أوّل تعديل.
exports._rebalance = rebalance;

/**
 * **بابٌ للاختبار**: رقمُ لقاء اليوم، وأيامُ الجدول.
 *
 * وهما دالّتان خالصتان، وفيهما ما لا يُدرَك بالنظر: يومٌ ليس من أيام
 * الجدول يرجع إلى أوّل معلَّق، وخطّةٌ بلا أيامٍ تقرأ أيامَ حلقتها.
 * ومُعالِجُ الطلب لا يُختبَر إلّا بقاعدةٍ قائمة.
 */
exports.__todayMeetingIndex = todayMeetingIndex;
exports.__meetingDaysOf = meetingDaysOf;
exports.__groupsOf = groupsOf;
exports.__workingItem = workingItem;
exports.__termOf = termOf;
