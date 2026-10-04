const StudyPlan = require('../models/StudyPlan');
const User = require('../models/User');
const Institute = require('../models/Institute');
const Recitation = require('../models/Recitation');
const Group = require('../models/Group');
const PlanProgress = require('../models/PlanProgress');
const logger = require('../utils/logger');
const { canViewStudent } = require('../utils/studentScope');
const { meetingsPerWeek } = require('../utils/planDistribution');
// وأسماءُ الأيام مرتَّبةً من مصدرها لا من قائمةٍ ثانيةٍ تفترق يوماً
const {
  dayIndexes, meetingsFitting, DAY_KEYS, MAX_MEETINGS
} = require('../utils/meetingDates');
const { LAST_PAGE, UNIT_MAX } = require('../utils/planSchedule');
const { halfSteps } = require('../utils/pageLines');
const {
  SURAHS,
  surahPageRange,
  LAST_PAGE: SURAH_LAST_PAGE
} = require('../utils/surahs');
const { effectiveKind } = require('../services/planPriority');
const {
  __generateSchedules: generateSchedules
} = require('./planProgressController');

/**
 * جدولُ السور جاهزاً للإرسال — يُبنى مرّةً عند تحميل الوحدة لا مع كلِّ
 * طلب: مئةٌ وأربع عشرة ثابتةٌ لا تتبدّل بين طلبٍ وطلب.
 *
 * **وحسابُ المدى لا يُعاد ههنا**: `surahPageRange` تعرف أنّ الصفحة
 * الواحدة تحمل أكثر من سورة فلا تسبقُ النهايةُ البداية، وهي مُختبَرة.
 * ونسخةٌ ثانيةٌ من الصيغة نفسِها تفترق عنها يوماً ولا يُدرى أيُّهما
 * الصواب — وهو عينُ ما يُحذَّر منه في هذا الملفّ.
 */
const SURAH_LIST = Object.freeze(
  SURAHS.map(([number, name]) =>
    Object.freeze({ number, name, ...surahPageRange(number, number) }))
);

/** متوسط طول الجزء — به تُترجَم الصفحاتُ أجزاءً في الأهداف الكليّة */
const PAGES_PER_PART = LAST_PAGE / 30;

// تنقية حقول الخطة القادمة من العميل (نمنع تعيين institute/createdBy من الخارج)
const pickPlanFields = (body) => {
  const out = {};
  for (const f of ['title', 'period', 'scope', 'semesterKind', 'notes']) {
    if (body[f] !== undefined) out[f] = body[f];
  }
  // وعلامةُ «بها يُقاس ترتيبُه» — والإذنُ فيها يُفحَص في موضعه أدناه
  if (body.isPrimary !== undefined) out.isPrimary = !!body.isPrimary;
  if (body.targets !== undefined) {
    const t = body.targets || {};
    out.targets = {
      pages: t.pages != null && t.pages !== '' ? Number(t.pages) : null,
      parts: t.parts != null && t.parts !== '' ? Number(t.parts) : null,
      sessions: t.sessions != null && t.sessions !== '' ? Number(t.sessions) : null,
      surahs: Array.isArray(t.surahs)
        ? t.surahs.map((s) => String(s).trim()).filter(Boolean)
        : []
    };
  }
  // الإطار الزمني والأهداف الكلية — رقمٌ فرقمٌ، لا كائنٌ يُمرَّر كما جاء.
  //
  // **ولا يُذكر إلا ما أُرسل**: من رفع عدد اللقاءات وحده لا يقصد محو
  // أهداف داره. وبناءُ الكائن كاملاً كان يجعل كلَّ حقلٍ غائبٍ عن الطلب
  // يعود إلى الصفر، ثم يُستبدَل به المحفوظُ كلُّه — فتذهب «تخريج دفعة
  // جديدة» و«٢٠٠ جزء» في تعديلٍ لا يقصدهما. والدمجُ في `updatePlan`.
  if (body.term !== undefined) {
    const t = body.term || {};
    const n = (v, min, max) => {
      if (v == null || v === '') return null;
      const x = Math.trunc(Number(v));
      return Number.isFinite(x) && x >= min && x <= max ? x : null;
    };
    const term = {};
    if (t.totalMeetings !== undefined) {
      term.totalMeetings =
        n(t.totalMeetings, 1, MAX_MEETINGS);
    }
    if (t.meetingsPerWeek !== undefined) {
      term.meetingsPerWeek = n(t.meetingsPerWeek, 1, 7);
    }
    // **وأيامُ اللقاءات تُنقّى بأسمائها**: ما ليس يوماً يُطرَح ولا
    // يُرَدّ الطلبُ كلُّه، والمكرَّرُ يُوحَّد — فيومٌ مرّتين في الأسبوع
    // لا معنى له، والترتيبُ ترتيبُ الأسبوع لا ترتيبُ الكتابة.
    //
    // **ولا يُقرأ المحوُ إلّا من فراغٍ مقصود.**
    //
    // فالمحوُ — `days: []` — معناه «أيامُ حلقتي»، ويُرسله زرُّ «أيام
    // الحلقة» وحدَه. وله بابان يُشبهانه ولا يُقصَدان: `days: 'tuesday'`
    // نصٌّ لا قائمة، و`days: ['Tues']` قائمةٌ لا يبقى منها شيءٌ بعد
    // التنقية. فلو قُرئا محواً لَرجعت خطّةٌ خُصّت بثلاثاءَ وخميسٍ إلى
    // أيام حلقتها بطلبٍ معطوبٍ **بلا بيان** — ولا يُدرى لِمَ.
    //
    // فالمكتوبُ هو الفراغُ المقصود، أو تنقيةٌ بقي منها يومٌ. وما سوى
    // ذلك لا يُذكَر، فتبقى الأيامُ على ما هي عليه.
    if (Array.isArray(t.days)) {
      const clean = dayIndexes(t.days)
        .sort((a, b) => a - b)
        .map((i) => DAY_KEYS[i]);
      if (t.days.length === 0 || clean.length > 0) term.days = clean;
    }
    if (t.goalNote !== undefined) {
      term.goalNote = String(t.goalNote || '').trim().slice(0, 500);
    }
    if (t.memorizeParts !== undefined) {
      term.memorizeParts = n(t.memorizeParts, 0, 100000);
    }
    if (t.reviewParts !== undefined) {
      term.reviewParts = n(t.reviewParts, 0, 100000);
    }
    out.term = term;
  }

  // مسارا الجدول — كلٌّ يُنقّى حقلاً حقلاً ولا يُمرَّر كما جاء: العميل
  // لا يكتب في وثيقةٍ ما لم نسمّه نحن
  if (body.tracks !== undefined) {
    const num = (v, dflt = null) =>
      v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : dflt;
    // **وحدُّ الوحدة يُحرَس عند الباب.** فالنموذجُ يشترط `min: 1` ولا
    // سقفَ له، فيُقبَل «الجزء ٤٥» و«السورة ٢٠٠». ومن قرأهما بعد ذلك
    // قيّدهما أو قرأهما صفحاتٍ — وأيّاً كان فالمكتوبُ غيرُ المقصود.
    // فيُقَصّ ههنا مرّةً، فلا يدخل المستودعَ ما لا وجودَ له. والسقفُ
    // من `planSchedule` لا يُكتَب ههنا: نسختان منه تفترقان يوماً.
    const bounded = (unit) => (v) => {
      const n = num(v);
      if (n == null) return null;
      return Math.min(UNIT_MAX[unit], Math.max(1, Math.trunc(n)));
    };
    const one = (t = {}) => {
      const unit = ['part', 'surah'].includes(t.unit) ? t.unit : 'page';
      const bound = bounded(unit);
      return {
        enabled: !!t.enabled,
        unit,
        from: bound(t.from),
        to: bound(t.to),
        pagesPerMeeting: halfSteps(t.pagesPerMeeting),
        testsPerPart: Math.min(10, Math.max(0, Math.trunc(num(t.testsPerPart, 4)))),
        meetings: num(t.meetings),
        startFrom: t.startFrom === 'student' ? 'student' : 'plan',
        direction: ['asc', 'desc'].includes(t.direction) ? t.direction : 'auto',
        // الدورانُ هو الأصل، فلا يُوقَف إلا بطلبٍ صريح
        cycle: t.cycle !== false,
        mode: t.mode === 'quantity' ? 'quantity' : 'range',
        amountUnit: ['page', 'memorized'].includes(t.amountUnit)
          ? t.amountUnit
          : 'part',
        // ومكيالُ القسمة حين تفيض اللقاءات: الصفحةُ هي الأصل، ودونها
        // نصفُها، ودونهما الآية
        splitBy: ['ayah', 'half'].includes(t.splitBy) ? t.splitBy : 'page',
        amount: num(t.amount)
      };
    };
    const src = body.tracks || {};
    out.tracks = {
      memorize: one(src.memorize),
      review: one(src.review)
    };
  }
  for (const d of ['startDate', 'endDate']) {
    if (body[d] !== undefined) {
      out[d] = body[d] ? new Date(body[d]) : null;
    }
  }
  if (body.isActive !== undefined) out.isActive = !!body.isActive;
  return out;
};

/**
 * **عددُ اللقاءات يُشتقّ من الأيام والمدى — ما لم يكتبه صاحبُ الخطة.**
 *
 * وكان يُورَّث من خطة الحلقة عدداً مجرّداً لا يعرف مدّةَ الفصل ولا
 * أيامَه، فيقع أحدُ أمرين: جدولٌ يتجاوز نهايةَ الفصل بأسابيع، أو جدولٌ
 * ينتهي قبلها فيبقى الطالبُ بلا مقرَّر. وكلاهما يُقرأ «خطةً سبقت
 * صاحبَها أو تأخّرت عنه».
 *
 * **والاشتقاقُ اقتراحٌ في الطلب الذي يحمله**: من كتب عدداً في طلبه
 * بقي عددُه — فقد يريد أن يُتمّ الفصلَ قبل آخره، أو يُبقي لقاءاتٍ
 * احتياطاً. والتنبيهُ على ما لا يسعه الفصلُ شأنُ الشاشة لا المنع.
 *
 * **ومن بدّل الأيامَ أو حدودَ الفصل أُعيد الاشتقاقُ على عددٍ محفوظٍ
 * قديم.** وهو المقصود: التواريخُ هي التي تُحدّد العدد، فمن مدّ نهايةَ
 * فصله شهراً وبقي عددُه القديمُ محفوظاً فقد عاد العطبُ الذي من أجله
 * كُتب هذا. ومن أراد عدداً بعينه بعد التبديل كتبه في الطلب نفسِه —
 * وهو ما تفعله الشاشة.
 *
 * ولا يُعاد الاشتقاقُ في تعديلٍ لا يمسّ ما يُبنى عليه — كما في
 * `applyWeeklyCount`، وللعلّة نفسِها: `plan.term` لا تكون فارغةً في
 * وثيقة mongoose، فالحارسُ الأوّل وحدَه لا يكفي.
 *
 * @param {function():Promise<string[]>} [opts.fallbackDays] أيامُ
 *   الحلقة — يُشتقّ عليها حين لا تكون للخطة أيامٌ خاصّة، فذلك معنى
 *   خلوِّها: «أيامُ حلقتي». ولولا ذلك لَبقي عددٌ مشتقٌّ من أيامٍ خاصّةٍ
 *   مُحيت، فلا هو أيامُ الخطة ولا أيامُ حلقتها.
 *
 *   **ودالّةً لا قائمة**: فلا تُقرأ الحلقةُ إلّا بعد الحوارس — تعديلُ
 *   عنوانٍ لا يُزاد عليه طلبٌ إلى قاعدة البيانات لا يُقرأ جوابُه.
 */
async function applyDerivedMeetings(
  fields, body = {}, { always = false, fallbackDays = null } = {}
) {
  if (!fields.term) return;
  const asked = body.term && body.term.totalMeetings;
  if (asked != null && asked !== '') return;

  const touched = (body.term && (
    body.term.days !== undefined || body.term.totalMeetings !== undefined
  )) || body.startDate !== undefined || body.endDate !== undefined;
  if (!always && !touched) return;

  const own = Array.isArray(fields.term.days) ? fields.term.days : [];
  const days = own.length > 0
    ? own
    : ((fallbackDays && await fallbackDays()) || []);
  // **وما لا يُحسَب لا يُكتَب**: بلا أيامٍ أو بلا مدىً تردُّ
  // `meetingsFitting` صفراً — والخططُ القائمةُ كلُّها بلا أيام، فلو
  // كُتب الصفرُ لَذهبت أعدادُها تحت أصحابها
  const fits = meetingsFitting({
    startDate: fields.startDate,
    endDate: fields.endDate,
    days
  });
  if (fits > 0) {
    fields.term.totalMeetings = Math.min(fits, MAX_MEETINGS);
  }
}

/**
 * **أيامُ حلقةِ الخطة، لتُشتقّ عليها لقاءاتُها** — وفارغةً لمن لها أيام.
 *
 * فخلوُّ `term.days` يعني «أيامَ حلقتي»، فلا بدّ أن يعرفها الاشتقاقُ
 * كما يعرفها عرضُ البطاقات. ومن محا أيامَه الخاصّةَ — وذلك يُرسَل
 * `days: []` — بقي عددُه مشتقّاً من أيامٍ لم تبقَ: فلا هو أيامُ خطّته
 * ولا أيامُ حلقتها.
 *
 * **ولا تُستدعى الحلقةُ إلّا عند الحاجة إليها**: الخطةُ التي لها
 * أيامٌ خاصّةٌ لا تُورِّث شيئاً، فلا يُزاد على كلّ حفظٍ طلبٌ لا يُقرأ.
 */
async function inheritedDays(fields) {
  const own = Array.isArray(fields?.term?.days) ? fields.term.days : [];
  if (own.length > 0 || !fields?.group) return [];
  try {
    const group = await Group.findById(fields.group).select('schedule').lean();
    return (group?.schedule || [])
      .map((s) => s && s.day)
      .filter((d) => typeof d === 'string');
  } catch (error) {
    // وتعذُّرُ قراءتها يُبقي العددَ على ما كان: لا يُكتَب صفرٌ
    logger.error('Error reading group schedule:', { error: error.message });
    return [];
  }
}

/**
 * نصيبُ الأسبوع من لقاءات الفصل.
 *
 * هذا ما طلبته الدار صراحةً: «يعيّن الشيخ عدد اللقاءات الكلي، فينتج
 * أمامه عدد اللقاءات الأسبوعية اللازمة، ويختار الأيام والأوقات». فيُحسب
 * هنا لا في العميل، لئلّا يختلف رقمُ الهاتف عن رقم الخادم.
 *
 * ويُحسب فقط إن لم يضعه صاحبُ الخطة بيده: الحساب اقتراحٌ لا إلزام.
 *
 * ولا يُعاد حسابُه في التعديل إلا إن مسّ الطلبُ ما يُبنى عليه — العددَ
 * الكلي أو تاريخَي الفصل. وبلا هذا الشرط كان كلُّ تعديلٍ عابر (تغييرُ
 * عنوانٍ أو تعطيلُ خطة) يمحو رقماً وضعه الشيخ بيده: `plan.term` في
 * وثيقة mongoose لا تكون فارغةً أبداً، فالحارس الأول وحده لا يكفي.
 *
 * **ويُنادى بعد `applyDerivedMeetings`** فيبني على عددها المشتقّ.
 */
function applyWeeklyCount(fields, body = {}, { always = false } = {}) {
  if (!fields.term) return;
  if (body.term && body.term.meetingsPerWeek != null &&
      body.term.meetingsPerWeek !== '') {
    return;
  }
  /**
   * **والأيامُ تمسُّه كما يمسُّه العدد.**
   *
   * فالعددُ صار يُشتقّ من الأيام (`applyDerivedMeetings`)، فمن بدّل
   * أيامَه بُدِّل عددُه — ولم تكن الأيامُ في حوارس هذه، فيُشتقّ العددُ
   * الجديدُ ويبقى نصيبُ الأسبوع مقسوماً على القديم. **ولا يُرى ذلك
   * خطأً**: رقمٌ تامُّ الصورة لعددٍ لم يبقَ.
   *
   * وكُشف في فحص `updatePlan` نفسِه، وكان فحصُ الدالّتين مُفرَّقاً
   * يُناديهما بـ`always` فيُخفيه.
   */
  const touched = (body.term && (
    body.term.totalMeetings !== undefined || body.term.days !== undefined
  )) || body.startDate !== undefined || body.endDate !== undefined;
  if (!always && !touched) return;

  const derived = meetingsPerWeek({
    startDate: fields.startDate,
    endDate: fields.endDate,
    totalMeetings: fields.term.totalMeetings
  });
  fields.term.meetingsPerWeek = derived ? derived.perWeek : null;
}

/**
 * **حلقةُ الخطة الفردية** — تُتحقَّق مرّةً واحدةً للإنشاء والتعديل.
 *
 * فالفرديةُ تُوضَع لعلاجٍ في موضع، فتُطبَّق في حلقةٍ بعينها. ولا يُسأل
 * عنها إلّا من كان في أكثر من حلقة — وذلك عند الإنشاء وحده (`guess`):
 * أمّا في التعديل فمن رفعها رفعها قصداً، فتعمّ حلقاته.
 *
 * **ولا يخصّ الشيخُ إلّا حلقةً يعلّمها.**
 *
 * فـ`canViewStudent` يأذن للشيخ في الطالب إن جمعته به **حلقةٌ واحدة**،
 * ثمّ لا يُسأل بعد ذلك عن الحلقة التي خصّها. فالطالبُ في حلقتَي شيخين،
 * ويضع أحدُهما فرديةً في حلقة الآخر — والفرديةُ أَولى من خطة الحلقة
 * (٠ قبل ١)، فتُبدَّل مقرَّراتُ جلسةٍ لا يحضرها واضعُها ولا يعلم بها
 * صاحبُها. وهو حارسٌ قائمٌ في فرع «خطة الحلقة» من هذا الملفّ نفسِه
 * (`group.teacher`)، سقط من هذا الفرع.
 *
 * فتُقسَم حلقاتُ الطالب قسمين: ما هي حلقاتُه (`his`) — وبها يُعرَف أنّ
 * الحلقة المطلوبة له أصلاً — وما يجوز لهذا الطالب أن تُخَصّ به
 * (`allowed`). وهما للمدير والمشرف سواء.
 *
 * @returns {Promise<{group: string|null, error?: string, status?: number}>}
 *   و`status` رمزُ الردّ: ٤٠٣ منعاً، وإلّا ٤٠٠ لنقصٍ في الطلب
 */
async function individualGroup(req, studentId, asked, guess = false) {
  const wanted = asked ? String(asked) : '';
  const owner = await User.findById(studentId).select('memberships');
  const his = owner ? owner.groupIdsFor(req.user.institute) : [];

  // وحلقاتُ الشيخ تُقرأ له وحده: المدير والمشرف يخصّان بأيّ حلقةٍ للطالب
  let allowed = his;
  if (!['super_admin', 'admin'].includes(req.user.role)) {
    const taught = await Group.find({
      institute: req.user.institute,
      teacher: req.user._id
    }).select('_id').lean();
    const ids = new Set(taught.map((g) => String(g._id)));
    allowed = his.filter((g) => ids.has(g));
  }

  if (wanted) {
    if (!his.includes(wanted)) {
      return { group: null, error: 'هذه الحلقة ليست من حلقات الطالب' };
    }
    return allowed.includes(wanted)
      ? { group: wanted }
      : { group: null, status: 403, error: 'تخصّ الخطةَ بحلقةٍ تعلّمها أنت' };
  }
  /**
   * ورفعُها تُعمِّمها في حلقاته كلِّها — وهو أوسعُ من التخصيص لا أضيق.
   * فلا يرفعها إلّا من له في حلقاته كلِّها ما له في واحدة، وإلّا كان
   * المنعُ من تخصيص حلقةٍ إذناً بالحلول محلَّ خطّتها وخطّةِ غيرها.
   */
  if (!guess) {
    if (allowed.length < his.length) {
      return {
        group: null, status: 403,
        error: 'لا تُعمَّم الخطة على حلقةٍ لا تعلّمها'
      };
    }
    return { group: null };
  }
  // ومن لا حلقةَ له: تبقى خطتُه بلا حلقةٍ فتعمّ — ولا خطةَ حلقةٍ تُزاحَم
  if (his.length === 0) return { group: null };
  /**
   * وله حلقاتٌ ليس فيها ما يعلّمه هذا الشيخ — ولا يُترَك بلا حلقة:
   * الفرديةُ بلا حلقةٍ تعمّ حلقاته كلَّها، فيكون المنعُ من التخصيص
   * إذناً بما هو أوسعُ منه.
   */
  if (allowed.length === 0) {
    return {
      group: null, status: 403, error: 'تخصّ الخطةَ بحلقةٍ تعلّمها أنت'
    };
  }
  if (allowed.length === 1) return { group: allowed[0] };
  return {
    group: null,
    error: 'الطالب في أكثر من حلقة — حدّد الحلقة التي تخصّها هذه الخطة'
  };
}

/**
 * **علامةُ «بها يُقاس ترتيبُه» — لصاحب الدار والمشرف وحدَهما.**
 *
 * فهي حكمٌ على الترتيب الشهريّ كلِّه، لا على حلقةٍ بعينها: من ضُمّ إلى
 * حلقة مسابقةٍ وُضعت له فيها خطة، فلو جاز لشيخ المسابقة أن يعلّمها
 * لَقاس شهرَ الطالب بسورةٍ عارضةٍ دون خطّة سنته — وشيخُ حلقته الأساسية
 * لا يرى ذلك ولا يملك ردَّه.
 *
 * @returns {string|null} سببُ المنع، أو null إن جاز
 */
const primaryDenialReason = (req, fields, period) => {
  if (fields.isPrimary === undefined) return null;
  /**
   * **ورفعُها كوضعها**: يُردّ الشيخُ عن `false` كما يُردّ عن `true`.
   *
   * فليس الحكمُ «لا يُرقّي الشيخُ خطّة» بل «لا يحكم في الترتيب» —
   * ورفعُ العلامة حكمٌ فيه: يُخرِج الطالبَ من أن يُقاس بما اختاره له
   * المدير، ويُعيده إلى الأقدم. وهو عينُ ما يُمنَع منه حين يُبدّل
   * الدوريّةَ فتسقط العلامةُ تبعاً.
   */
  if (!['super_admin', 'admin'].includes(req.user.role)) {
    return {
      status: 403,
      message: 'علامةُ الخطة التي يُقاس بها الترتيب يضعها المدير أو المشرف'
    };
  }
  /**
   * **ولا تُوضَع إلّا على شهريّة.**
   *
   * فالترتيبُ لا يقرأ من الخطط سواها (`monthlyPlanScores`)، فعلامةٌ على
   * فصليّةٍ لا تعمل شيئاً — **وتُقرأ في الشاشة «بها يُقاس الترتيب
   * الشهريّ»**. فهي شارةٌ تكذب: وعدٌ بحكمٍ لا يقع.
   */
  if (fields.isPrimary === true && period !== 'monthly') {
    return {
      status: 400,
      message: 'لا تُوضَع العلامة إلّا على خطّةٍ شهرية — والترتيبُ لا يقرأ سواها'
    };
  }
  return null;
};

/**
 * **وواحدةٌ لا اثنتان**: من وضع العلامةَ على خطّةٍ رفعها عمّا يزاحمها.
 *
 * والمزاحمُ ما يشغل موضعَها من فهرس الترتيب: خطّةُ الطالب نفسِه، أو
 * الحلقة نفسِها، أو نوعِ الفصل نفسِه — **في دوريّتها هي**، فعلامةُ
 * الشهرية لا ترفع علامةَ الفصلية، وهما لا يتزاحمان.
 *
 * ولو بقيت علامتان لم يفسد شيء (يُرجَع بينهما إلى الأقدم)، ولكنّ
 * الشاشةَ تُظهرهما معاً فيُقرأ حكمان حيث لا حكمَ إلّا واحد.
 */
async function clearRivalMarks(plan) {
  const where = {
    institute: plan.institute,
    scope: plan.scope,
    period: plan.period,
    isPrimary: true,
    _id: { $ne: plan._id }
  };
  if (plan.scope === 'student') where.student = plan.student;
  else if (plan.scope === 'group') where.group = plan.group;
  else where.semesterKind = plan.semesterKind;

  await StudyPlan.updateMany(where, { $set: { isPrimary: false } });
}

/**
 * **والفرديّةُ يُولَّد جدولُها ساعةَ تُحفَظ.**
 *
 * فالخطةُ ليست هي الجدول: الخطةُ تكتب الأهداف، **والإسنادُ** هو الذي
 * يُنشئ جدولَ لقاءات الطالب — وكشفُ الحضور يقرأ الجداول لا الخطط.
 *
 * وزرُّ الإسناد قائمٌ في شاشة الخطط، **وشاشةُ الخطط لا تعرض فرديّةَ
 * طالبٍ بعينه**، وبطاقتُها في سجلّ الطالب ليس فيها إلّا التعديلُ
 * والحذف. فكانت الفرديّةُ تُكتب ولا سبيلَ في التطبيق كلِّه إلى إسنادها:
 * تُعرَض في السجلّ، ويُقال «يتبع خطة فردية» — **ويُملي الكشفُ خطةَ
 * الحلقة** لأنّها وحدها ذاتُ جدول. بابٌ بُني ولا يُدَلّ عليه.
 *
 * وخطةُ الحلقة تُخالفها فيبقى زرُّها: تُسنَد لمن يُختار من طلابها،
 * فالاختيارُ فيها معنى. أمّا الفرديّةُ فلطالبٍ واحدٍ بعينه — ومن كتبها
 * فقد أراد أن تُطبَّق عليه، فلا معنى لخطوةٍ ثانيةٍ تُنسى.
 *
 * **ولا يدهس جدولاً جارياً**: `generateSchedules` يترك من له جدولٌ
 * أصلاً. فحفظُ التعديل يستدرك الخططَ التي كُتبت قبل هذا ولم تُسنَد،
 * ولا يمسّ ما مضى من لقاءاتٍ في غيرها.
 *
 * وتعثُّرُه لا يُفشل الحفظ: الخطةُ محفوظةٌ فعلاً، وجدولُها يُعاد من
 * زرّه. فيُسجَّل ويُخبَر به.
 *
 * @returns {Promise<{scheduled?: number, notices?: Array}>}
 */
async function scheduleIndividual(req, plan) {
  if (plan.scope !== 'student' || !plan.student || !plan.isActive) return {};
  try {
    const { created, notices } = await generateSchedules({
      institute: req.user.institute,
      plan,
      targets: [String(plan.student)],
      groupId: plan.group || null,
      by: req.user._id
    });
    return { scheduled: created.length, notices };
  } catch (error) {
    logger.error('Error scheduling individual plan:', {
      plan: String(plan._id), error: error.message
    });
    return { scheduled: 0, notices: [] };
  }
}

/**
 * من يملك خطةً قائمة — تعديلاً وحذفاً؟
 *
 *   خطة الدار    — مالك الدار والمشرف
 *   خطة الحلقة   — هما وشيخُ تلك الحلقة
 *   خطة الطالب   — هما والشيخُ المسؤول عن ذلك الطالب
 *
 * وموضعٌ واحد للحكم يخدم التعديل والحذف: بابان بحارسين يفترقان بمرور
 * الوقت، فيُمنع من التعديل من يُؤذن له بالحذف أو العكس.
 *
 * @returns {Promise<string|null>} سببُ المنع، أو null إن جاز
 */
async function planDenialReason(req, plan) {
  if (['super_admin', 'admin'].includes(req.user.role)) return null;

  if (plan.scope === 'group') {
    // `plan.group` الفارغ يُسقط المفتاح من الاستعلام فيُطابق أيَّ حلقةٍ
    // في الدار — فيُفحَص قبل السؤال لا بعده
    if (!plan.group) return 'غير مصرح لك';
    const group = await Group.findOne({
      _id: plan.group,
      institute: req.user.institute
    }).select('teacher').lean();
    if (!group || group.teacher.toString() !== req.user._id.toString()) {
      return 'يمكنك التصرّف في خطة حلقتك أنت فقط';
    }
    return null;
  }

  if (plan.scope === 'student' && plan.student) {
    return (await canViewStudent(req, plan.student))
      ? null
      : 'غير مصرح لك بهذا الطالب';
  }

  // خطة الدار — لا يمسّها إلا مالكُها ومشرفُها
  return 'الخطط العامة يديرها المدير أو المشرف';
}

// @desc    قائمة الخطط العامة للدار
// @route   GET /api/study-plans
// @access  Private (institute members — الطلاب يرون العامة أيضاً)
exports.listPlans = async (req, res) => {
  try {
    /**
     * `scope=group&group=<id>` لخطط حلقة، و`scope=student&student=<id>`
     * لخطط طالب، وإلا خطط الدار العامة.
     *
     * **ونطاقُ الطالب كان محجوباً هنا**، فكانت الخطة الفردية تُنشأ ولا
     * تُقرأ أبداً: `getStudentPlan` تعرضها للنظر ولا تفتحها للتعديل،
     * وهذه لا تُرجعها البتّة. فلا سبيل إلى فتحها في محرّر المسارات —
     * وبلا مسارٍ مُفعَّل لا جدولَ لها، فيردّ الإسنادُ «لا مسار مُفعَّل».
     * أي أنّ الخطة الفردية كانت تُكتب ولا تعمل، ولا شيءَ يقول ذلك.
     */
    const allowed = ['institute', 'group', 'student'];
    const scope = allowed.includes(req.query.scope)
      ? req.query.scope
      : 'institute';
    const filter = { institute: req.user.institute, scope };
    if (scope === 'group') {
      if (!req.query.group) {
        return res.status(400).json({
          success: false,
          message: 'حدد الحلقة (group) لعرض خططها'
        });
      }
      filter.group = req.query.group;
    }
    if (scope === 'student') {
      if (!req.query.student) {
        return res.status(400).json({
          success: false,
          message: 'حدد الطالب (student) لعرض خططه'
        });
      }
      // الحارسُ نفسه الذي يحرس الإنشاء: الشيخ لطلاب حلقاته وحدهم، وإلا
      // لَقرأ خططَ كل طالبٍ في الدار بتبديل رقمٍ في العنوان
      if (!(await canViewStudent(req, req.query.student))) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بهذا الطالب' });
      }
      filter.student = req.query.student;
    }
    if (req.query.period) filter.period = req.query.period;
    if (req.query.active !== undefined) filter.isActive = req.query.active === 'true';

    const plans = await StudyPlan.find(filter)
      .sort({ period: 1, createdAt: -1 })
      .lean();

    res.status(200).json({ success: true, data: plans });
  } catch (error) {
    logger.error('Error in listPlans:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب الخطط' });
  }
};

// @desc    إنشاء خطة (عامة أو فردية)
// @route   POST /api/study-plans
// @access  Private (super_admin, admin, teacher)
exports.createPlan = async (req, res) => {
  try {
    const fields = pickPlanFields(req.body);
    if (!fields.title || !fields.period) {
      return res.status(400).json({
        success: false,
        message: 'العنوان ونوع الخطة (أسبوعية/شهرية/فصلية) مطلوبان'
      });
    }

    // خطة فردية: يجب تحديد طالب يحق للمستخدم إدارته
    if (fields.scope === 'student') {
      const studentId = req.body.student;
      if (!studentId) {
        return res.status(400).json({
          success: false,
          message: 'حدد الطالب للخطة الفردية'
        });
      }
      const student = await User.findOne({
        _id: studentId,
        ...User.memberQuery(req.user.institute, 'student')
      }).select('_id');
      if (!student) {
        return res.status(404).json({ success: false, message: 'الطالب غير موجود في الدار' });
      }
      // الشيخ يخصّص لطلاب حلقاته فقط
      if (!(await canViewStudent(req, studentId))) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بهذا الطالب' });
      }
      fields.student = studentId;
      fields.semesterKind = 'any';

      /**
       * **وللخطة الفردية حلقتُها.**
       *
       * فالفرديةُ تُوضَع لعلاجٍ في موضع: «هذا متقدّمٌ على حلقته» —
       * وحلقةٌ بعينها هي التي رُئي فيها التفاوت. وكانت تحلّ محلّ خطط
       * حلقاته **كلِّها**، فمن كان في حلقتين عُطّلت خطّتاهما معاً،
       * ومضى جدولُه الفرديُّ خطوتين في الأسبوع إن التقى بهما — فيُستهلَك
       * فصلُه في نصف مدّته وتُحسَب سرعتُه على غير وجهها.
       *
       * ولا يُسأل عنها إلّا من كان في أكثر من حلقة: صاحبُ الحلقة
       * الواحدة تُؤخَذ حلقتُه بلا سؤال، ومن لا حلقةَ له تبقى خطتُه
       * بلا حلقةٍ فتعمّ — وهما الأكثر، فلا يُثقَل عليهما بسؤالٍ جوابُه
       * معروف.
       */
      const chosen = await individualGroup(req, studentId, req.body.group, true);
      if (chosen.error) {
        // منعٌ (٤٠٣) أو نقصٌ في الطلب (٤٠٠) — ولا يُسوّى بينهما: الأولُ
        // لا يُصلحه إعادةُ الإرسال بحقلٍ زائد
        return res.status(chosen.status || 400)
          .json({ success: false, message: chosen.error });
      }
      fields.group = chosen.group;
    } else if (fields.scope === 'group') {
      // خطة حلقة كاملة: يضعها شيخها أو إدارة الدار
      const groupId = req.body.group;
      if (!groupId) {
        return res.status(400).json({
          success: false,
          message: 'حدد الحلقة للخطة'
        });
      }
      const group = await Group.findOne({
        _id: groupId,
        institute: req.user.institute
      }).select('teacher');
      if (!group) {
        return res.status(404).json({ success: false, message: 'الحلقة غير موجودة' });
      }
      if (req.user.role === 'teacher' &&
          group.teacher.toString() !== req.user._id.toString()) {
        return res.status(403).json({
          success: false,
          message: 'يمكنك وضع خطة لحلقتك أنت فقط'
        });
      }
      fields.group = groupId;
      fields.student = null;
      fields.semesterKind = 'any';
    } else {
      // الخطط العامة للمدير/المشرف فقط
      if (!['super_admin', 'admin'].includes(req.user.role)) {
        return res.status(403).json({
          success: false,
          message: 'الخطط العامة يديرها المدير أو المشرف'
        });
      }
      fields.student = null;
      fields.group = null;
    }

    // الاشتقاق من خطةٍ أعلى: تُستورَد التواريخ وعددُ اللقاءات مرةً واحدة
    // عند الإنشاء، ثم يملكها صاحبُ الخطة الجديدة فيعدّلها كما يشاء
    if (req.body.parent) {
      const parent = await StudyPlan.findOne({
        _id: req.body.parent,
        institute: req.user.institute
      }).select('startDate endDate term scope').lean();
      if (!parent) {
        return res.status(404).json({
          success: false,
          message: 'الخطة الأمّ غير موجودة'
        });
      }
      // الأمّ أوسعُ نطاقاً من ابنتها: الدار تُشتقّ منها الحلقة، والحلقة
      // يُشتقّ منها الطالب. ولولا هذا الشرط لأمكن أن تشتقّ خطةُ حلقةٍ
      // من خطة حلقةٍ أخرى، فتُحسب طلابُها في مؤشرات ليست لها.
      const rank = { institute: 3, group: 2, student: 1 };
      // النطاق غير المُرسَل تُعيده الوثيقةُ إلى «الدار» بحكم الافتراض
      const mine = rank[fields.scope || 'institute'] || 0;
      if ((rank[parent.scope] || 0) <= mine) {
        return res.status(400).json({
          success: false,
          message: 'تُشتقّ خطةُ الحلقة من خطة الدار، وخطةُ الطالب من خطة حلقته'
        });
      }
      fields.parent = parent._id;
      if (fields.startDate === undefined) fields.startDate = parent.startDate;
      if (fields.endDate === undefined) fields.endDate = parent.endDate;
      if (fields.term === undefined) fields.term = {};
      if (fields.term.totalMeetings == null) {
        fields.term.totalMeetings = parent.term?.totalMeetings ?? null;
      }
    }

    if (fields.startDate && fields.endDate && fields.endDate <= fields.startDate) {
      return res.status(400).json({
        success: false,
        message: 'تاريخ النهاية يجب أن يكون بعد البداية'
      });
    }

    await applyDerivedMeetings(fields, req.body, {
      always: true,
      fallbackDays: () => inheritedDays(fields)
    });
    applyWeeklyCount(fields, req.body, { always: true });

    const markDenied = primaryDenialReason(req, fields, fields.period);
    if (markDenied) {
      return res.status(markDenied.status)
        .json({ success: false, message: markDenied.message });
    }

    const plan = await StudyPlan.create({
      ...fields,
      institute: req.user.institute,
      createdBy: req.user._id
    });
    if (plan.isPrimary) await clearRivalMarks(plan);

    const scheduled = await scheduleIndividual(req, plan);

    res.status(201).json({
      success: true,
      message: 'تم إنشاء الخطة',
      data: plan,
      ...scheduled
    });
  } catch (error) {
    logger.error('Error in createPlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في إنشاء الخطة' });
  }
};

// @desc    تحديث خطة
// @route   PUT /api/study-plans/:id
// @access  Private (super_admin, admin, teacher لخطط طلابه)
exports.updatePlan = async (req, res) => {
  try {
    const plan = await StudyPlan.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'الخطة غير موجودة' });
    }

    // الشيخ لا يعدّل الخطط العامة، ويعدّل الفردية لطلابه وخطةَ حلقته.
    //
    // وخطةُ الحلقة داخلةٌ هنا لأنها خطّته هو: يضعها في `createPlan` ثم
    // يعيّن عدد اللقاءات ويقسّم المقرّر — فمنعُه من تعديلها بعد إنشائها
    // يجعلها بابًا يُفتح مرةً ولا يُغلق.
    const denied = await planDenialReason(req, plan);
    if (denied) {
      return res.status(403).json({ success: false, message: denied });
    }

    const fields = pickPlanFields(req.body);

    /**
     * والعلامةُ حكمٌ على الترتيب كلِّه، فلا يضعها من يملك تعديلَ الخطة.
     * وتُفحَص بدوريّة الخطة **بعد التعديل** لا قبله.
     */
    const nextPeriod = fields.period || plan.period;
    const markDenied = primaryDenialReason(req, fields, nextPeriod);
    if (markDenied) {
      return res.status(markDenied.status)
        .json({ success: false, message: markDenied.message });
    }
    /**
     * **وإن خرجت عن الشهرية سقطت علامتُها معها.**
     *
     * فالدوريّةُ تُبدَّل بعد الإنشاء: تُعلَّم شهريّةٌ ثمّ تُحوَّل فصليّةً،
     * فتخرج من الترتيب وتبقى الشارةُ تقول «بها يُقاس الترتيب الشهريّ» —
     * حكمٌ لا يقع، وأختُها الشهريّةُ التي رُفعت عنها العلامةُ يومَها لا
     * تعود إليها. فتسقط العلامةُ حيث لا تعمل.
     *
     * **ولا يُسقطها من لا يملك وضعَها.**
     *
     * فالشيخُ يُعدّل فرديّةَ طالبه وخطّةَ حلقته — ومنها دوريّتُها. فلو
     * أُسقطت بتبديله لَأبطل قرارَ المدير **من طرفٍ خفيّ**: يُردّ عن
     * وضعها صراحةً بـ٤٠٣، ثمّ يبلغ إسقاطَها بحقلٍ آخر لم يُمنَع منه —
     * ولا يعود يرفعها إلّا مدير. فيُردّ التبديلُ نفسُه، ويُقال له ما
     * يُفعَل: يرفع المديرُ العلامةَ أوّلاً.
     */
    if (nextPeriod !== 'monthly' && plan.isPrimary) {
      if (!['super_admin', 'admin'].includes(req.user.role)) {
        return res.status(403).json({
          success: false,
          message: 'بهذه الخطة يُقاس ترتيبُه الشهريّ — '
            + 'يرفع المديرُ علامتَها قبل تبديل دوريّتها'
        });
      }
      fields.isPrimary = false;
    }

    // النطاق يُقرَّر عند الإنشاء ولا يُبدَّل بعده.
    //
    // والفحصُ أعلاه يجري على النطاق **المحفوظ**، فلو قُبل تبديلُه لجاز
    // لشيخٍ أن يرفع خطة حلقته إلى خطة دار: يجتاز الحارسَ بوصفها خطةَ
    // حلقته، ثم تُحفَظ عامّةً — وهو ما يمنعه الإنشاء صراحةً. ولا حاجةَ
    // إليه أصلاً: تبديلُ النطاق يُيتّم جداولَ الطلاب المسنَدة إليها.
    delete fields.scope;

    /**
     * **وحلقةُ الخطة الفردية تُبدَّل بعد إنشائها.**
     *
     * فخططٌ كُتبت قبل أن تُسأل عن حلقتها تبقى بلا واحدة، فتعمّ حلقات
     * صاحبها كلَّها. ولولا هذا الباب لَما استقامت إلّا بحذفها وإعادة
     * كتابتها — وفيها جداولُ طلابٍ تُطفَأ بحذفها.
     *
     * والنطاقُ لا يُبدَّل (`delete fields.scope`)، فالحلقةُ هنا لا
     * تُحوّل خطةً فرديةً إلى خطة حلقة: هي تخصيصُ موضعٍ لا تبديلُ نوع.
     */
    if (plan.scope === 'student' && req.body.group !== undefined) {
      // ولا يُخمَّن هنا: من رفعها رفعها قصداً، فتعمّ حلقاته
      const chosen = await individualGroup(req, plan.student, req.body.group);
      if (chosen.error) {
        // منعٌ (٤٠٣) أو نقصٌ في الطلب (٤٠٠) — ولا يُسوّى بينهما: الأولُ
        // لا يُصلحه إعادةُ الإرسال بحقلٍ زائد
        return res.status(chosen.status || 400)
          .json({ success: false, message: chosen.error });
      }
      fields.group = chosen.group;
    }

    // و`term` تُدمَج ولا تُستبدَل — انظر `pickPlanFields`
    if (fields.term) {
      const current = plan.term && typeof plan.term.toObject === 'function'
        ? plan.term.toObject()
        : { ...(plan.term || {}) };
      fields.term = { ...current, ...fields.term };
    }

    Object.assign(plan, fields);
    if (plan.startDate && plan.endDate && plan.endDate <= plan.startDate) {
      return res.status(400).json({
        success: false,
        message: 'تاريخ النهاية يجب أن يكون بعد البداية'
      });
    }
    await applyDerivedMeetings(plan, req.body, {
      fallbackDays: () => inheritedDays(plan)
    });
    applyWeeklyCount(plan, req.body);
    await plan.save();
    // وتُرفَع المزاحِمةُ بعد الحفظ لا قبله: لو تعثّر الحفظُ لَرُفعت
    // علامةٌ قائمةٌ ولم تُوضَع الجديدة، فيبقى الطالبُ بلا خطّةٍ مُعلَّمة
    if (fields.isPrimary === true) await clearRivalMarks(plan);

    const scheduled = await scheduleIndividual(req, plan);

    res.status(200).json({
      success: true,
      message: 'تم تحديث الخطة',
      data: plan,
      ...scheduled
    });
  } catch (error) {
    logger.error('Error in updatePlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في تحديث الخطة' });
  }
};

// @desc    حذف خطة
// @route   DELETE /api/study-plans/:id
// @access  Private (المدير والمشرف، والشيخ لخطة حلقته وخطط طلابه)
//
// ومن ملك إنشاءها ملك حذفها: كان الشيخ يضع خطة حلقته ولا يستطيع رفعها
// إن أخطأ فيها، فتبقى في وجهه إلى أن يفرغ له مشرفٌ — بابٌ يُفتح مرةً
// ولا يُغلق.
exports.deletePlan = async (req, res) => {
  try {
    const plan = await StudyPlan.findOne({
      _id: req.params.id,
      institute: req.user.institute
    });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'الخطة غير موجودة' });
    }

    const denied = await planDenialReason(req, plan);
    if (denied) {
      return res.status(403).json({ success: false, message: denied });
    }

    await StudyPlan.deleteOne({ _id: plan._id });

    // وجداولُ طلابها تُطفَأ معها.
    //
    // كانت تبقى بعدها يتيمةً تُعرَض في بطاقات الطالب بلا خطةٍ تُنسب
    // إليها. **ولا تُحذف** لأن فيها ما جرى: حالُ كل لقاء وعلامتُه —
    // فحذفُ ورقةٍ لا يجوز أن يمحو تاريخاً، والإطفاءُ يُخفيها ويُبقيه.
    const { modifiedCount } = await PlanProgress.updateMany(
      { plan: plan._id, institute: req.user.institute, isActive: true },
      { isActive: false }
    );

    res.status(200).json({
      success: true,
      message: modifiedCount > 0
        ? `تم حذف الخطة وإيقاف ${modifiedCount} جدولاً مبنيّاً عليها`
        : 'تم حذف الخطة',
      data: { schedulesStopped: modifiedCount }
    });
  } catch (error) {
    logger.error('Error in deletePlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حذف الخطة' });
  }
};

/** مجموعة أرقامٍ فارغة — تُبنى عليها الحصيلة مسارًا مسارًا */
const emptyTrack = () => ({
  enabled: false,
  students: 0,
  targetPages: 0,
  coveredPages: 0,
  meetings: { total: 0, done: 0, absent: 0, pending: 0 }
});

/** حصيلةُ جدولٍ واحد تُضاف إلى مسارها */
function foldProgress(bucket, doc) {
  bucket.enabled = true;
  bucket.students += 1;
  // المقرّر: حدودُ الجدول الكمّي إن كانت، وإلا مدى لقاءاته الفعلي —
  // فالجداول المدَويّة لا حدود مكتوبة لها، وتركُها بلا مقرّرٍ يجعل
  // نسبتَها صفراً أبداً مهما أنجز أصحابُها
  const cfg = doc.config || {};
  const items = doc.items || [];
  let first = Number(cfg.firstPage);
  let last = Number(cfg.lastPage);
  if (!Number.isFinite(first) || !Number.isFinite(last)) {
    const news = items.filter((i) => i.type === 'new');
    if (news.length > 0) {
      first = Math.min(...news.map((i) => i.newFromPage || i.fromPage));
      last = Math.max(...news.map((i) => i.newToPage || i.toPage));
    }
  }
  if (Number.isFinite(first) && Number.isFinite(last) && last >= first) {
    bucket.targetPages += last - first + 1;
  }
  for (const item of items) {
    bucket.meetings.total += 1;
    if (item.status === 'done') {
      bucket.meetings.done += 1;
      // المُنجَز يُقاس بصفحاته الجديدة وحدها: مدى اللقاء في الجدول
      // المدَويّ يشمل ما تراكم قبله، فجمعُه يعدّ الصفحةَ الواحدة مرّاتٍ
      // حتى تتجاوز النسبةُ المئةَ. والاختبارُ مراجعةُ ما عُدّ فلا يُعدّ.
      // ولقاءٌ بلا مقرّر (أتمّ صاحبُه كميّته مبكراً) لا يُضيف شيئاً
      if (item.type === 'new' && Number(item.pages) !== 0) {
        const from = Number(item.newFromPage || item.fromPage);
        const to = Number(item.newToPage || item.toPage);
        if (Number.isFinite(from) && Number.isFinite(to) && to >= from) {
          bucket.coveredPages += to - from + 1;
        }
      }
    } else if (item.status === 'absent') {
      bucket.meetings.absent += 1;
    } else {
      bucket.meetings.pending += 1;
    }
  }
}

/** نسبةٌ مئوية بمنزلةٍ واحدة، وصفرٌ عند انعدام المقام */
const pct = (part, whole) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

// @desc    مؤشرات أداء خطة: كم أُنجز من أهدافها وأين موضعها من الزمن
// @route   GET /api/study-plans/:id/kpis
// @access  Private (super_admin, admin, teacher لخطة حلقته)
//
// «مؤشرات إنجاز الأهداف العامة للحلقة» التي طلبتها الدار: لا رقمٌ واحد
// بل ثلاثة أسئلة — كم من المقرّر غُطّي؟ وكم من اللقاءات عُقد؟ وهل هما
// متوازيان؟ فالحلقة التي غطّت نصف مقرّرها في ثلاثة أرباع لقاءاتها
// متأخّرةٌ وإن بدا نصفُها حسناً.
exports.getPlanKpis = async (req, res) => {
  try {
    const plan = await StudyPlan.findOne({
      _id: req.params.id,
      institute: req.user.institute
    }).lean();
    if (!plan) {
      return res.status(404).json({ success: false, message: 'الخطة غير موجودة' });
    }

    if (!['super_admin', 'admin'].includes(req.user.role)) {
      if (plan.scope !== 'group' || !plan.group) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك' });
      }
      const group = await Group.findOne({
        _id: plan.group,
        institute: req.user.institute
      }).select('teacher').lean();
      if (!group || group.teacher.toString() !== req.user._id.toString()) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك' });
      }
    }

    // خطةُ الدار تُقاس بخطط حلقاتها المشتقّة منها، لا بجداولَ تُسنَد
    // إليها مباشرةً — فالدار لا تُسمّع، وإنما حلقاتُها
    const children = plan.scope === 'institute'
      ? await StudyPlan.find({
          institute: plan.institute,
          parent: plan._id
        }).select('_id title group').lean()
      : [];
    const planIds = children.length
      ? children.map((c) => c._id)
      : [plan._id];

    const docs = await PlanProgress.find({
      institute: plan.institute,
      plan: { $in: planIds },
      isActive: true
    }).select('track student config items plan').lean();

    const tracks = { memorize: emptyTrack(), review: emptyTrack() };
    const byStudent = new Map();
    for (const doc of docs) {
      const track = doc.track === 'review' ? 'review' : 'memorize';
      foldProgress(tracks[track], doc);

      const key = String(doc.student);
      if (!byStudent.has(key)) {
        byStudent.set(key, {
          student: key,
          memorize: emptyTrack(),
          review: emptyTrack()
        });
      }
      foldProgress(byStudent.get(key)[track], doc);
    }

    // أين موضعُنا من الزمن؟ نسبةُ ما مضى من الفصل — يُقاس بها التقدّم
    const now = Date.now();
    const start = plan.startDate ? new Date(plan.startDate).getTime() : null;
    const end = plan.endDate ? new Date(plan.endDate).getTime() : null;
    const elapsedPct = start && end && end > start
      ? Math.min(100, Math.max(0, pct(now - start, end - start)))
      : null;

    const shape = (t) => ({
      ...t,
      // نسبة الإنجاز من المقرّر، ونسبة اللقاءات المعقودة — والفرق بينهما
      // هو الإنذار: تأخّرٌ في المادّة أو تقدّمٌ عليها
      coveredPercent: pct(t.coveredPages, t.targetPages),
      meetingsPercent: pct(t.meetings.done, t.meetings.total),
      // الأجزاء تقديرية: الصفحاتُ مقسومةٌ على متوسّط طول الجزء، فالأجزاء
      // متفاوتةٌ ولا يستقيم عدُّها إلا بمعرفة مواضعها
      coveredParts: Math.round((t.coveredPages / PAGES_PER_PART) * 10) / 10
    });

    // الأسماء دفعةً واحدة: المؤشرات تُقرأ لتُعرَض، ورقمٌ بلا اسمٍ لا يُقرأ
    const names = await User.find({ _id: { $in: [...byStudent.keys()] } })
      .select('name').lean();
    const nameOf = new Map(names.map((u) => [String(u._id), u.name]));

    const perStudent = [...byStudent.values()].map((s) => ({
      student: s.student,
      name: nameOf.get(s.student) || '',
      memorize: shape(s.memorize),
      review: shape(s.review)
    }));

    // «على الخطة» من غطّى من مقرّره قدرَ ما مضى من الفصل فأكثر
    const onTrack = elapsedPct == null
      ? null
      : perStudent.filter((s) => {
          const parts = [s.memorize, s.review].filter((t) => t.enabled);
          if (parts.length === 0) return false;
          return parts.every((t) => t.coveredPercent >= elapsedPct);
        }).length;

    const memorize = shape(tracks.memorize);
    const review = shape(tracks.review);

    res.status(200).json({
      success: true,
      data: {
        plan: {
          id: plan._id,
          title: plan.title,
          scope: plan.scope,
          startDate: plan.startDate,
          endDate: plan.endDate,
          term: plan.term || {}
        },
        derivedPlans: children.length,
        students: byStudent.size,
        elapsedPercent: elapsedPct,
        onTrack,
        offTrack: onTrack == null ? null : perStudent.length - onTrack,
        tracks: { memorize, review },
        // أهداف الدار الكليّة مقابل ما تحقّق منها
        goals: {
          note: plan.term?.goalNote || '',
          memorizeParts: plan.term?.memorizeParts ?? null,
          reviewParts: plan.term?.reviewParts ?? null,
          memorizePartsDone: memorize.coveredParts,
          reviewPartsDone: review.coveredParts,
          memorizePercent: plan.term?.memorizeParts
            ? pct(memorize.coveredParts, plan.term.memorizeParts)
            : null,
          reviewPercent: plan.term?.reviewParts
            ? pct(review.coveredParts, plan.term.reviewParts)
            : null
        },
        perStudent
      }
    });
  } catch (error) {
    logger.error('Error in getPlanKpis:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في حساب المؤشرات' });
  }
};

// @desc    خطة طالب الفعّالة: الفردية إن وُجدت، وإلا العامة حسب نوع فصله
// @route   GET /api/study-plans/student/:id
// @access  Private (الإدارة/الشيخ لطلابه، الطالب لنفسه، ولي الأمر لأبنائه)
exports.getStudentPlan = async (req, res) => {
  try {
    const studentId = req.params.id;

    if (!(await canViewStudent(req, studentId))) {
      return res.status(403).json({ success: false, message: 'غير مصرح لك' });
    }

    const student = await User.findOne({
      _id: studentId,
      ...User.memberQuery(req.user.institute, 'student')
    }).select('name memberships');
    if (!student) {
      return res.status(404).json({ success: false, message: 'الطالب غير موجود' });
    }

    // نوع فصل الطالب يُحدَّد بعدد أجزائه المُتقنة مقابل حدّ الدار
    const inst = await Institute.findById(req.user.institute)
      .select('semesterRules').lean();
    const threshold = inst?.semesterRules?.thresholdJuz ?? 15;

    /**
     * المحفوظ = المسمَّع في الدار **والمحفوظ السابق** — بلا تكرار.
     *
     * وكان هذا يقرأ سجلَّ التسميع وحده، وتقريرُ الطالب يجمع الاثنين،
     * فيقول أحدُهما «أتمّ جزأين» ويقول الآخر «٠ جزءاً محفوظاً» للطالب
     * نفسِه في اللحظة نفسِها. وعلى هذا العدد يُبنى نوعُ فصله، فيُعمَّم
     * عليه فصلٌ ليس فصلَه.
     */
    const passed = await Recitation.aggregate([
      { $match: { student: student._id, status: 'completed' } },
      { $unwind: '$parts' },
      { $group: { _id: '$parts.partNumber' } }
    ]);
    const prior = student.membershipFor(req.user.institute)
      ?.priorMemorization?.parts || [];
    const juzMemorized = new Set([
      ...passed.map((p) => Number(p._id)),
      ...prior.map(Number)
    ].filter((n) => Number.isInteger(n) && n >= 1 && n <= 30)).size;
    const semesterKind = juzMemorized >= threshold ? 'atOrAbove' : 'below';

    /**
     * **حلقاتُ الطالب كلُّها — وكان يُقرأ منها واحدة.**
     *
     * `membership.group` هو الحقلُ القديم، يومَ كان العضو في حلقةٍ
     * واحدة. ثمّ صار `groups` — وبقيت القراءةُ هنا على الأوّل وحده.
     *
     * فمن انتُقل إلى حلقةٍ جديدة يبقى `group` مشيراً إلى القديمة، فيُعرَض
     * في سجلّه **خطةُ حلقةٍ ليست حلقتَه**: يقرأ اسماً غيرَ الذي يراه في
     * صفحة الحلقة، ويظنّ خطةً حُذفت قد بقيت. ومن هو في حلقتين لا يرى
     * إلّا خطةَ واحدةٍ منهما.
     *
     * و`groupIdsFor` تقرأ الحقلين معاً — وهي قراءةُ بقيّة المستودع.
     */
    const studentGroups = student.groupIdsFor(req.user.institute);

    const [groupNames, individual, groupPlans, general] = await Promise.all([
      // أسماءُ حلقاته: يُسأل بها صاحبُ الخطة الفردية عن حلقتها. وتمضي
      // مع الثلاثة لا قبلها — لا شيءَ فيها يتوقّف عليه
      // وجدولُها معها: منه تُملأ أيامُ الخطة الفردية ابتداءً، فلا
      // يُسأل الشيخُ عن أيامٍ يعرفها البرنامج
      studentGroups.length > 0
        ? Group.find({ _id: { $in: studentGroups } })
            .select('name schedule').lean()
        : Promise.resolve([]),
      StudyPlan.find({
        institute: req.user.institute,
        scope: 'student',
        student: studentId,
        isActive: true
      })
        // واسمُ حلقتها يُقرأ معها: الفرديةُ صارت خاصّةً بحلقة، فيُعرَف
        // **أين** تنطبق. ولا يُكتفى بحلقاته المردودة أدناه، فقد تبقى
        // الخطةُ على حلقةٍ فارقها الطالبُ فلا يُوجَد لها اسمٌ فيها
        .populate('group', 'name')
        .sort({ createdAt: -1 }).lean(),
      studentGroups.length > 0
        ? StudyPlan.find({
            institute: req.user.institute,
            scope: 'group',
            group: { $in: studentGroups },
            isActive: true
          })
            .populate('group', 'name')
            .sort({ period: 1 }).lean()
        : Promise.resolve([]),
      StudyPlan.find({
        institute: req.user.institute,
        scope: 'institute',
        isActive: true,
        semesterKind: { $in: [semesterKind, 'any'] }
      }).sort({ period: 1 }).lean()
    ]);

    res.status(200).json({
      success: true,
      data: {
        student: { id: student._id, name: student.name },
        groups: groupNames.map((g) => ({
          id: String(g._id),
          name: g.name,
          // أيامُ دوامها مجرّدةً من الساعات — بها تُملأ أيامُ الخطة
          days: (g.schedule || [])
            .map((s) => s && s.day)
            .filter((d) => typeof d === 'string')
        })),
        juzMemorized,
        threshold,
        semesterKind,
        // الأولوية بالقاعدة لا بالعدّ — وقد تختلف باختلاف حلقته
        effective: effectiveKind(
          [...individual, ...groupPlans, ...general], studentGroups
        ),
        individualPlans: individual,
        groupPlans,
        generalPlans: general
      }
    });
  } catch (error) {
    logger.error('Error in getStudentPlan:', { error: error.message });
    res.status(500).json({ success: false, message: 'حدث خطأ في جلب خطة الطالب' });
  }
};

/**
 * **جدولُ السور** — رقمُها واسمُها وأوّلُ صفحةٍ فيها وآخرُها.
 *
 * ولمَ يُرسَل ولا يُكتَب في التطبيق؟ لأنّ جدولاً من مئةٍ وأربع عشرة
 * يُكتب مرّتين يفترقان يوماً، ولا يُدرى أيُّهما الصواب. **فالخادمُ
 * يُسمّي والتطبيقُ يعرض** — وهو الأصلُ الذي بُني عليه `surahs.js`
 * منذ أوّل يوم، وهذا البابُ يُبقيه على حاله.
 *
 * وهو ثابتٌ لا يتبدّل، فيُطلَب مرّةً ويُحفَظ في الجهاز.
 */
exports.listSurahs = async (req, res) => {
  try {
    res.set('Cache-Control', 'public, max-age=86400, immutable');
    res.json({
      success: true,
      data: { surahs: SURAH_LIST, lastPage: SURAH_LAST_PAGE }
    });
  } catch (error) {
    logger.error('Error in listSurahs:', { error: error.message });
    res.status(500).json({ success: false, message: 'تعذّر جلب السور' });
  }
};

/**
 * **بابان للاختبار** — تنقيةُ حقول الخطة واشتقاقُ عدد لقاءاتها.
 *
 * وهما دالّتان خالصتان لا تمسّان قاعدةً ولا طلباً، وفيهما ما لا يُدرَك
 * بالنظر: يومٌ مكرَّرٌ يُوحَّد، وعددٌ يُشتقّ من المدى ولا يدهس ما كتبه
 * صاحبُ الخطة بيده. ومعالجُ الطلب لا يُختبَر إلّا بقاعدةٍ قائمة.
 */
exports.__pickPlanFields = pickPlanFields;
exports.__applyDerivedMeetings = applyDerivedMeetings;
exports.__applyWeeklyCount = applyWeeklyCount;
exports.__inheritedDays = inheritedDays;
