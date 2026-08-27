const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  createRecitation,
  getPartners,
  getRecitations,
  getRecitation,
  updateRecitationResult,
  amendRecitationResult,
  clearRecitationResult,
  archiveRecitation,
  archiveRecitationsBulk,
  updateRecitation,
  deleteRecitation
} = require('../controllers/recitationController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

// All routes require an authenticated institute member
router.use(protect, requireInstitute);

// Validation for creating recitation
// parts is an array of { partNumber (1-30), partName? } — partName is
// auto-filled from the canonical juz names when omitted.
const createRecitationValidation = [
  body('studentId')
    .isMongoId()
    .withMessage('معرف الطالب غير صحيح'),
  body('teacherId')
    .isMongoId()
    .withMessage('معرف الشيخ غير صحيح'),
  body('substituteId')
    .optional({ nullable: true, checkFalsy: true })
    .isMongoId()
    .withMessage('معرف الشيخ البديل غير صحيح'),
  // parts اختياري (يُقبل التسميع بالأجزاء أو بالمقاطع) — يُفرض وجود أحدهما في الكنترولر
  body('parts')
    .optional()
    .isArray()
    .withMessage('صيغة الأجزاء غير صحيحة'),
  body('parts.*.partNumber')
    .optional()
    .isInt({ min: 1, max: 30 })
    .withMessage('رقم الجزء يجب أن يكون بين 1 و 30'),
  body('parts.*.partName')
    .optional()
    .trim()
    .isLength({ max: 100 })
    .withMessage('اسم الجزء طويل جداً'),
  // نوع الجلسة: حفظ أو سرد كتلة أو سرد تراكمي
  body('kind')
    .optional()
    .isIn(['memorization', 'block_review', 'cumulative_review'])
    .withMessage('نوع الجلسة غير صحيح'),
  body('reviewRange.from')
    .optional()
    .isInt({ min: 1, max: 30 })
    .withMessage('بداية نطاق السرد غير صحيحة'),
  body('reviewRange.to')
    .optional()
    .isInt({ min: 1, max: 30 })
    .withMessage('نهاية نطاق السرد غير صحيحة'),
  // مقاطع محددة: سورة من آية إلى آية
  body('passages')
    .optional()
    .isArray()
    .withMessage('صيغة المقاطع غير صحيحة'),
  body('passages.*.surah')
    .optional()
    .trim()
    .isLength({ min: 1, max: 60 })
    .withMessage('اسم السورة مطلوب'),
  body('passages.*.fromAyah')
    .optional()
    .isInt({ min: 1 })
    .withMessage('رقم الآية غير صحيح'),
  body('passages.*.toAyah')
    .optional()
    .isInt({ min: 1 })
    .withMessage('رقم الآية غير صحيح'),
  body('scheduledDate')
    .isISO8601()
    .withMessage('تاريخ غير صحيح'),
  body('scheduledTime')
    .matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
    .withMessage('وقت غير صحيح (استخدم صيغة HH:MM)'),
  body('notes')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('الملاحظات يجب ألا تتجاوز 500 حرف')
];

// Validation for updating recitation result
// Grades are stored in English (model enum); the app renders them in Arabic.
const updateResultValidation = [
  param('id')
    .isMongoId()
    .withMessage('معرف التسميع غير صحيح'),
  // النجاح يُحتسب من الأخطاء إن لم يُرسَل صراحةً
  body('passed')
    .optional()
    .isBoolean()
    .withMessage('حالة النجاح يجب أن تكون true أو false'),
  body('errors').optional().isObject().withMessage('الأخطاء يجب أن تكون كائناً'),
  body('errors.open').optional({ nullable: true }).isInt({ min: 0, max: 999 }),
  body('errors.hesitation').optional({ nullable: true }).isInt({ min: 0, max: 999 }),
  body('errors.prompt').optional({ nullable: true }).isInt({ min: 0, max: 999 }),
  body('grade')
    .optional()
    .isIn(['excellent', 'very_good', 'good', 'acceptable', 'fail'])
    .withMessage('التقدير غير صحيح'),
  // isFloat لا isInt: أوزان الدار قد تكون كسرية (رُبع درجة)، فالعلامة
  // المحسوبة تجيء ٩٩٫٢٥ — وisInt كانت تردّها ٤٠٠. والنموذج Number أصلاً.
  body('score')
    .optional()
    .isFloat({ min: 0, max: 100 })
    .withMessage('الدرجة يجب أن تكون بين 0 و 100'),
  body('notes')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('الملاحظات يجب ألا تتجاوز 500 حرف'),
  body('mistakes')
    .optional()
    .isArray()
    .withMessage('الأخطاء يجب أن تكون مصفوفة'),
  body('mistakes.*.type')
    .optional()
    .isIn(['tajweed', 'memorization', 'pronunciation'])
    .withMessage('نوع الخطأ غير صحيح')
];

const updateRecitationValidation = [
  param('id').isMongoId().withMessage('معرف التسميع غير صحيح'),
  body('scheduledDate').optional().isISO8601().withMessage('تاريخ غير صحيح'),
  body('scheduledTime')
    .optional()
    .matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
    .withMessage('وقت غير صحيح (استخدم صيغة HH:MM)'),
  body('status')
    .optional()
    .isIn(['scheduled', 'cancelled', 'rescheduled'])
    .withMessage('الحالة غير صحيحة'),
  body('notes').optional().trim().isLength({ max: 500 }),
  // المادّة والأطراف صارت تُعدَّل، فبقاؤها بلا فحصٍ يجعل التعديل باباً
  // أوسع من الحجز نفسه
  body('kind').optional()
    .isIn(['memorization', 'block_review', 'cumulative_review'])
    .withMessage('نوع الجلسة غير صحيح'),
  body('parts').optional().isArray().withMessage('الأجزاء قائمة'),
  body('parts.*.partNumber').optional().isInt({ min: 1, max: 30 })
    .withMessage('رقم الجزء بين ١ و٣٠'),
  body('passages').optional().isArray().withMessage('المقاطع قائمة'),
  body('reviewRange.from').optional().isInt({ min: 1, max: 30 })
    .withMessage('نطاق السرد بين ١ و٣٠'),
  body('reviewRange.to').optional().isInt({ min: 1, max: 30 })
    .withMessage('نطاق السرد بين ١ و٣٠'),
  body('teacherId').optional().isMongoId().withMessage('معرف الشيخ غير صحيح'),
  // البديل يُمحى بإرسال قيمةٍ فارغة، فيلزم قبول null صراحةً
  body('substituteId').optional({ nullable: true, checkFalsy: true })
    .isMongoId().withMessage('معرف الشيخ البديل غير صحيح'),
  body('pageFrom').optional({ nullable: true }).isInt({ min: 1, max: 604 })
    .withMessage('الصفحة بين ١ و٦٠٤'),
  body('pageTo').optional({ nullable: true }).isInt({ min: 1, max: 604 })
    .withMessage('الصفحة بين ١ و٦٠٤')
];

const mongoIdValidation = [
  param('id').isMongoId().withMessage('معرف غير صحيح')
];

// من يجوز حجز جلسة معهم — يقرؤها كل عضو لأن الطالب صار يحجز أيضاً
router.get('/partners', getPartners);

router
  .route('/')
  .get(getRecitations)
  // الحجز صار متاحاً لكل عضو: الطالب يسمّع لزميله أو لشيخه، والشيخ
  // يسمّع لشيخ. والتحقق من الأطراف والنطاق داخل createRecitation.
  .post(
    createRecitationValidation,
    validate,
    createRecitation
  );

router
  .route('/:id')
  .get(mongoIdValidation, validate, getRecitation)
  .put(
    authorize('super_admin', 'admin', 'teacher'),
    updateRecitationValidation,
    validate,
    updateRecitation
  )
  .delete(
    authorize('super_admin', 'admin'),
    mongoIdValidation,
    validate,
    deleteRecitation
  );

// النتيجة يسجّلها مستمع الجلسة أياً كان دوره (الطالب يستمع لزميله)
// أو إدارة الدار — والتحقق داخل المتحكم لأنه يقرأ الجلسة نفسها
router
  .route('/:id/result')
  .put(
    updateResultValidation,
    validate,
    updateRecitationResult
  )
  // تصحيح نتيجة سُجّلت بالخطأ (تعديلها أو التراجع عنها كلياً)
  .patch(
    [
      param('id').isMongoId(),
      body('passed').optional().isBoolean(),
      body('score').optional({ nullable: true }).isFloat({ min: 0, max: 100 }),
      body('notes').optional().trim().isLength({ max: 500 })
    ],
    validate,
    amendRecitationResult
  )
  .delete(
    mongoIdValidation,
    validate,
    clearRecitationResult
  );

// إخفاء المواعيد من القوائم دون حذف سجلّها (الإحصائيات لا تتأثر)
router.patch(
  '/:id/archive',
  authorize('super_admin', 'admin', 'teacher'),
  [...mongoIdValidation, body('archived').optional().isBoolean()],
  validate,
  archiveRecitation
);

router.post(
  '/archive',
  authorize('super_admin', 'admin', 'teacher'),
  [body('status').isString().withMessage('حدد الحالة المراد إخفاؤها')],
  validate,
  archiveRecitationsBulk
);

module.exports = router;
