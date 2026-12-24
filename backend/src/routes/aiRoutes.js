const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const { protect, requirePlatformAdmin } = require('../middlewares/auth');
const requireAiAccess = require('../middlewares/requireAiAccess');
const requireTajweedAccess = require('../middlewares/requireTajweedAccess');
const {
  getStatus,
  grant,
  checkRecitation,
  declareCannotAfford
} = require('../controllers/aiController');
const tajweed = require('../controllers/tajweedController');
const aiUsage = require('../controllers/aiUsageController');
const wakeCalls = require('../controllers/wakeCallController');
const reciteDays = require('../controllers/reciteDayController');
const WakeCall = require('../models/WakeCall');
const ReciteDay = require('../models/ReciteDay');

/**
 * مسارات Twilio — **قبل `protect`**.
 *
 * وهي الوحيدة هنا التي لا تمرّ به: Twilio يطلبها لا التطبيق، ولا رمزَ
 * دخولٍ عنده. ويقوم التحقّقُ من توقيعه مقامَ الرمز (انظر `twilioGuard`).
 * وتُوضع أوّلاً لأن `router.use(protect)` أدناه يشمل ما بعده لا ما قبله.
 */
const idRule = [param('id').isMongoId().withMessage('معرف غير صحيح')];

router.post('/wake-calls/:id/twiml', idRule, validate, wakeCalls.twiml);
router.post('/wake-calls/:id/confirm', idRule, validate, wakeCalls.confirm);
router.post('/wake-calls/:id/status', idRule, validate, wakeCalls.status);

/**
 * «شيخي AI» — ميزةٌ مدفوعة تخصّ الشخص لا الدار.
 *
 * ولذلك `protect` وحدها بلا `requireInstitute`: من لا دارَ له يشترك
 * ويستعمل. وهذا هو الفرق بينه وبين كل ما سواه في هذا الخادم.
 */
router.use(protect);

// حالُ اشتراكي — تُقرأ بلا حارسِ الاشتراك، فهي التي تُخبر أنه لا اشتراك
router.get('/status', getStatus);

/**
 * ولا مسارَ `/consume` بعد اليوم.
 *
 * كان يُبلّغ العميلُ فيه بمدّة جلسته فتُخصَم، وكتبتُ في شيفرته حينها:
 * «العلاجُ نقلُ العدّ إلى الجسر حين يُبنى، فإذا جاء ذلك اليوم أُغلق
 * هذا المسار في وجه العميل». **وقد جاء اليوم في هذا الطلب نفسِه** —
 * فالجسرُ يقيس ويخصم بنفسه، ولم يبقَ لهذا المسار نداءٌ واحد في
 * التطبيق. فأُغلق كما وُعد، ولا يُترك مفتوحاً يُملي فيه العميلُ كم
 * يُخصَم منه.
 */

// منحُ رصيدٍ أو اشتراك — لمطوّر المنصة وحده، وهو بابُ الدخول الوحيد
router.post(
  '/grant',
  requirePlatformAdmin,
  [
    body('userId').isMongoId().withMessage('معرف العضو غير صحيح'),
    body('minutes').optional().isInt({ min: -100000, max: 100000 })
      .withMessage('الدقائق رقمٌ صحيح'),
    body('months').optional().isInt({ min: -60, max: 60 })
      .withMessage('الأشهر رقمٌ صحيح')
  ],
  validate,
  grant
);

/**
 * حدُّ المقابلة — لكلِّ عضوٍ على حدة.
 *
 * **والمقابلةُ لا تُخصَم عليها، فليس فيها ما يوقف المُلحّ.** وكلفتُها
 * حاصلُ ضربِ الطولين: أسوأُ نصٍّ مشروع يستغرق نحوَ خُمس ثانية، وNode
 * خيطٌ واحد — فعشرةُ طلباتٍ متلاحقة (تطبيقٌ عالق يُعيد المحاولة، أو
 * مشتركٌ يكتب حلقةً) تصطفّ فيقف من ينتظر خلفها.
 *
 * وحارسُ القناة الحيّة كان لهذا بعينه، ونسيتُ هذا الطريق.
 *
 * والعدُّ بالعضو لا بالعنوان: الدارُ كلُّها قد تخرج من عنوانٍ واحد،
 * فالحدُّ بالعنوان يُحرم حلقةً لأن واحداً فيها أكثر.
 */
const recitationLimiter = rateLimit({
  windowMs: 60 * 1000,
  // والصفرُ عددٌ لا غياب: من ضبطه صفراً أراد إغلاقَ المسار، فلا
  // يُبتلَع صفرُه ويُعطى عشرين
  max: (() => {
    const raw = parseInt(process.env.RECITATION_RATE_LIMIT_MAX, 10);
    return Number.isFinite(raw) ? Math.max(0, raw) : 20;
  })(),
  keyGenerator: (req) => String(req.user?._id || req.ip),
  message: {
    success: false,
    message: 'تمهّلْ قليلاً — أكثرتَ من المقابلة في دقيقة'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test'
});

/**
 * مقابلةُ التلاوة بنصّها — حسابٌ قاطع لا نموذجَ فيه.
 *
 * **وبمهلةِ خمس دقائق بعد آخر جلسة**: من أنفق آخرَ رصيده في تسميعٍ
 * يجب أن يرى نتيجته. الجلسةُ الصوتية هي المدفوعة، وهذه المقابلةُ
 * ثمرتُها ولا تُنفق على أحد — فردُّه عنها بعد لحظةٍ من دفعه ثمنَها
 * يُريه شاشةَ الاشتراك مكانَ نتيجته.
 */
router.post(
  '/check-recitation',
  recitationLimiter,
  requireAiAccess.withGrace(5 * 60 * 1000),
  [
    body('expected').isString().isLength({ min: 1, max: 8000 })
      .withMessage('النصّ المطلوب مطلوب'),
    // `values: 'null'` تجعل `actual: null` غياباً لا قيمةً خاطئة. ولولاها
    // لَردّ الخادمُ على من أرسلها «النصّ المتلوّ طويلٌ جداً» وهو فارغ —
    // ورسالةٌ تقول غيرَ ما وقع أسوأُ من رسالةٍ لا تقول شيئاً
    body('actual').optional({ values: 'null' })
      .isString().isLength({ max: 8000 })
      .withMessage('النصّ المتلوّ طويلٌ جداً')
  ],
  validate,
  checkRecitation
);

/**
 * استهلاكُ الذكاء — لمطوّر المنصة وحده.
 *
 * ولا يراه العضو: فيه أسماءُ من أسرف وما أنفقه كلُّ واحد، وهذا شأنُ
 * صاحب الفاتورة لا شأنُ الناس.
 */
router.get('/usage', requirePlatformAdmin, aiUsage.getUsage);
router.get('/tajweed-service', requirePlatformAdmin, aiUsage.checkTajweedService);

/**
 * إقرارُ العضو أنه لا يستطيع الدفع — **بلا تحقّقٍ ولا سؤال.**
 *
 * رخصةُ نموذج التجويد تشترط سبيلاً «بسيطاً داخل الواجهة، بلا تحقّقٍ
 * متطفّلٍ ولا اختبارِ حالٍ ولا حاجةٍ إلى مراجعة الدعم». فمن ضغط فُتح
 * له، ولا يُسأل عن سببٍ ولا يُراجَع إقرارُه.
 *
 * وبلا `requireAiAccess`: من لا رصيدَ له هو المقصودُ بهذا الباب.
 */
router.patch(
  '/free-access',
  [body('cannotAfford').isBoolean().withMessage('إقرارٌ نعم أو لا')],
  validate,
  declareCannotAfford
);

// ===== تحليلُ التجويد =====

/**
 * حدُّ التحليل — **أضيقُ من حدّ المقابلة بكثير، والفرقُ أنّ هذا يكلّف
 * مالاً.**
 *
 * فالمقابلةُ حسابٌ في الخادم لا ثمنَ له، وهذا يُرسل تسجيلاً إلى نموذجٍ
 * يُحاسِب على كل ثانيةِ صوت. فمن ضغط الزرَّ عشرين مرّةً في دقيقةٍ
 * أنفق من مال صاحب التطبيق لا من رصيدِ نفسه، والاشتراكُ شهريٌّ لا
 * بالدقيقة. فستٌّ في الدقيقة: تكفي من أعاد التحليلَ بعد تلاوةٍ ثانية،
 * ولا تكفي حلقةً تُرسل بلا توقّف.
 */
const tajweedLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: (() => {
    const raw = parseInt(process.env.TAJWEED_RATE_LIMIT_MAX, 10);
    return Number.isFinite(raw) ? Math.max(0, raw) : 6;
  })(),
  keyGenerator: (req) => String(req.user?._id || req.ip),
  message: {
    success: false,
    message: 'تمهّلْ — أكثرتَ من طلب التحليل في دقيقة'
  },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test'
});

/**
 * محلّلٌ أوسعُ لهذا المسار وحده — وهو مستثنىً في `server.js` من العام.
 *
 * والتسجيلُ يُرسَل بترميز base64 فيزيد ثلثاً: عشرةُ ميغابايتٍ من
 * الصوت تصير ثلاثةَ عشرَ ونصفاً في الطلب.
 */
router.post(
  '/tajweed',
  express.json({ limit: '14mb' }),
  tajweedLimiter,
  requireTajweedAccess,
  [
    body('surah').isInt({ min: 1, max: 114 }).withMessage('رقم السورة'),
    body('from').isInt({ min: 1, max: 286 }).withMessage('أول آية'),
    body('to').isInt({ min: 1, max: 286 }).withMessage('آخر آية'),
    body('audio').isString().isLength({ min: 1 })
      .withMessage('تسجيلُ التلاوة مطلوب'),
    body('mimeType').optional().isString().isLength({ max: 60 })
      .withMessage('نوع الملفّ غير مفهوم'),
    // رمزُ البلد من الجهاز — به يُعرَف مستحقُّ المجّان بحكم الرخصة
    body('regionCode').optional().isString().isLength({ max: 2 })
      .withMessage('رمزُ البلد حرفان')
  ],
  validate,
  tajweed.analyze
);

// ===== الهدفُ اليومي وأيامُ المواظبة =====

/**
 * بلا `requireAiAccess` — وهو الفرقُ كلُّه.
 *
 * عدُّ الآيات وحفظُ يومٍ في جدولٍ لا يكلّف تشغيلاً، والمدفوعُ ما
 * يُستهلَك بالثانية. فمن لا اشتراكَ له يضع هدفَه ويُواظب: يقرأ من
 * المصحف المرفق مع صوت القارئ، وكلاهما مجّاني.
 */
router.get('/recite-days', reciteDays.getSummary);

router.post(
  '/recite-days',
  [
    body('surah').isInt({ min: 1, max: 114 }).withMessage('رقم السورة'),
    body('from').isInt({ min: 1, max: 286 }).withMessage('أول آية'),
    body('to').isInt({ min: 1, max: 286 }).withMessage('آخر آية'),
    // و٢٨٦ سقفٌ لأنها أطولُ سورة — وما جاوزها فليس مدىً في سورة
    body('source').optional().isIn(ReciteDay.SOURCES)
      .withMessage('مصدر غير معروف'),
    body('utcOffsetMinutes').optional().isInt({ min: -840, max: 840 })
      .withMessage('فارق التوقيت غير صحيح')
  ],
  validate,
  reciteDays.record
);

router.patch(
  '/recite-days/goal',
  [
    // ثلاثُ مئةٍ سقفٌ لا هدف: أطولُ سورةٍ ٢٨٦ آية، ومن جاوزها في يومٍ
    // فهو يختم لا يُواظب
    body('goal').isInt({ min: 1, max: 300 })
      .withMessage('الهدف من ١ إلى ٣٠٠ آية'),
    body('utcOffsetMinutes').optional().isInt({ min: -840, max: 840 })
      .withMessage('فارق التوقيت غير صحيح')
  ],
  validate,
  reciteDays.setGoal
);

// ===== منبّه الصلاة بالاتصال =====

// القراءةُ والتعطيلُ والحذف بلا حارس الاشتراك: من انقضى اشتراكه يرى
// منبّهاته ويُطفئها — ولا يُحبَس عنها لأنه لم يدفع
router.get('/wake-calls', wakeCalls.list);

// المدنُ والطرائق — قبل `/:id` فلا يُقرأ «options» معرّفاً
router.get('/wake-calls/options', wakeCalls.options);

/**
 * قواعدُ الحساب التلقائي — تُكتب مرّةً وتُستعمل في الإنشاء والتعديل.
 *
 * والساعةُ مطلوبةٌ في وجه `fixed` وحده: منبّهُ الصلاة لا ساعةَ له
 * تُكتب، فلو طُلبت لَلزم التطبيقَ أن يخترع ساعةً وهميّةً يُرسلها.
 */
const prayerModeRules = [
  body('mode').optional().isIn(WakeCall.MODES)
    .withMessage('وجه المنبّه غير معروف'),
  body('label').optional().isLength({ max: 40 })
    .withMessage('اسم المنبّه لا يزيد على ٤٠ حرفاً'),
  body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 })
    .withMessage('خطّ العرض غير صحيح'),
  body('longitude').optional({ nullable: true })
    .isFloat({ min: -180, max: 180 })
    .withMessage('خطّ الطول غير صحيح'),
  body('cityLabel').optional().isLength({ max: 60 })
    .withMessage('اسم المدينة طويل'),
  body('method').optional().isString().withMessage('طريقة الحساب غير معروفة'),
  body('madhab').optional().isIn(['shafi', 'hanafi'])
    .withMessage('المذهب غير معروف'),
  // ساعتان قبل الأذان أو بعده — وما زاد فليس منبّهَ تلك الصلاة
  body('offsetMinutes').optional().isInt({ min: -120, max: 120 })
    .withMessage('الإزاحة من -١٢٠ إلى ١٢٠ دقيقة')
];

router.post(
  '/wake-calls',
  requireAiAccess,
  [
    body('phoneNumber').matches(/^\+[1-9]\d{6,14}$/)
      .withMessage('الرقم بصيغة دولية تبدأ بـ+'),
    body('time')
      .if(body('mode').not().equals('prayer'))
      .matches(/^([01]?\d|2[0-3]):[0-5]\d$/)
      .withMessage('الوقت بصيغة HH:MM'),
    body('prayer').optional().isIn(WakeCall.PRAYERS)
      .withMessage('الصلاة غير معروفة'),
    ...prayerModeRules,
    body('days').optional().isArray().withMessage('الأيام قائمة'),
    body('utcOffsetMinutes').optional().isInt({ min: -840, max: 840 })
      .withMessage('فارق التوقيت غير صحيح'),
    // عشرُ دقائق حدٌّ أدنى — والإلحاحُ دون ذلك لا يُوقظ نائماً
    body('retryMinutes').optional().isInt({ min: 10, max: 60 })
      .withMessage('مدّة الإلحاح من ١٠ إلى ٦٠ دقيقة'),
    body('retryEveryMinutes').optional().isInt({ min: 1, max: 15 })
      .withMessage('الفاصل بين المحاولات من ١ إلى ١٥ دقيقة')
  ],
  validate,
  wakeCalls.create
);

router.patch(
  '/wake-calls/:id',
  idRule,
  [
    body('time').optional().matches(/^([01]?\d|2[0-3]):[0-5]\d$/)
      .withMessage('الوقت بصيغة HH:MM'),
    body('prayer').optional().isIn(WakeCall.PRAYERS)
      .withMessage('الصلاة غير معروفة'),
    ...prayerModeRules
  ],
  validate,
  wakeCalls.update
);
router.post('/wake-calls/:id/awake', idRule, validate, wakeCalls.markAwake);
router.delete('/wake-calls/:id', idRule, validate, wakeCalls.remove);

module.exports = router;
