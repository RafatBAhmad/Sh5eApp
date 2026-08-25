const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getPresets,
  getCompetitions,
  createCompetition,
  getCompetition,
  joinCompetition,
  recordProgress,
  updateCompetition,
  withdrawCompetition,
  deleteCompetition
} = require('../controllers/competitionController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');
const { MATN_PRESETS } = require('../utils/matnPresets');

const MATN_KEYS = MATN_PRESETS.map((p) => p.key);

router.use(protect, requireInstitute);

// المتون الجاهزة — قبل '/:id' كي لا يبتلعها
router.get('/presets', getPresets);

router
  .route('/')
  .get(getCompetitions)
  .post(
    authorize('super_admin', 'admin', 'teacher'),
    [
      body('title').trim().isLength({ min: 2, max: 80 })
        .withMessage('اسم المسابقة بين حرفين و80 حرفاً'),
      body('kind').optional().isIn(['matn', 'activity']),
      body('matnKey').optional().isIn(MATN_KEYS)
        .withMessage('متن غير معروف — اختر من القائمة أو «متن مخصّص»'),
      body('totalUnits').optional({ nullable: true }).isInt({ min: 1, max: 10000 }),
      body('startDate').optional({ nullable: true }).isISO8601(),
      body('endDate').optional({ nullable: true }).isISO8601(),
      body('groups').optional().isArray({ max: 50 }),
      body('groups.*').optional().isMongoId(),
      body('prizes').optional().isArray({ max: 10 }),
      body('image').optional({ nullable: true }).isString()
        .isLength({ max: 300000 }).withMessage('الصورة كبيرة — اخترها أصغر')
    ],
    validate,
    createCompetition
  );

router
  .route('/:id')
  .get([param('id').isMongoId()], validate, getCompetition)
  // النوع (متن/نشاط) والمتن لا يُعدَّلان: تحويل متنٍ فيه تقدّمٌ مسجَّل
  // إلى نشاطٍ بلا وحدات يُيتّم ما سُجّل
  .put(
    authorize('super_admin', 'admin', 'teacher'),
    [
      param('id').isMongoId(),
      body('title').optional().trim().isLength({ min: 2, max: 80 })
        .withMessage('اسم المسابقة بين حرفين و80 حرفاً'),
      body('description').optional().isString().isLength({ max: 1000 }),
      // ٣٠٠ ألف حرفٍ (نحو ٢٢٠ ك.ب) لا ١٫٤ مليون: قائمة المسابقات
      // تحمل صور الجميع وتُجلب بعد كل تسجيلٍ وانسحابٍ وتعديل، فصورةٌ
      // ثقيلةٌ لكلٍّ تُثقل كل تحديثٍ للشاشة على شبكة الهاتف. والبطاقة
      // تعرضها في دائرةٍ صغيرة، فلا تحتاج أكثر.
      body('image').optional({ nullable: true }).isString()
        .isLength({ max: 300000 }).withMessage('الصورة كبيرة — اخترها أصغر'),
      body('unit').optional().trim().isLength({ max: 20 }),
      body('totalUnits').optional({ nullable: true }).isInt({ min: 1, max: 10000 }),
      body('startDate').optional({ nullable: true }).isISO8601(),
      body('endDate').optional({ nullable: true }).isISO8601(),
      body('location').optional().isString().isLength({ max: 200 }),
      body('groups').optional().isArray({ max: 50 }),
      body('groups.*').optional().isMongoId(),
      body('prizes').optional().isArray({ max: 10 })
    ],
    validate,
    updateCompetition
  )
  .delete(
    authorize('super_admin', 'admin', 'teacher'),
    [param('id').isMongoId()],
    validate,
    deleteCompetition
  );

router.post(
  '/:id/join',
  [
    param('id').isMongoId(),
    body('studentIds').optional().isArray({ max: 200 }),
    body('studentIds.*').optional().isMongoId(),
    body('attending').optional().isBoolean()
  ],
  validate,
  joinCompetition
);

// الانسحاب — العضو عن نفسه، والإدارة عن غيره
router.delete(
  '/:id/join',
  [
    param('id').isMongoId(),
    query('studentId').optional().isMongoId()
  ],
  validate,
  withdrawCompetition
);

router.post(
  '/:id/progress',
  authorize('super_admin', 'admin', 'teacher'),
  [
    param('id').isMongoId(),
    body('studentId').isMongoId().withMessage('معرف الطالب غير صحيح'),
    body('from').isInt({ min: 1 }).withMessage('بداية النطاق غير صحيحة'),
    body('to').isInt({ min: 1 }).withMessage('نهاية النطاق غير صحيحة'),
    body('grade').optional({ nullable: true }).isFloat({ min: 0, max: 10 })
  ],
  validate,
  recordProgress
);

module.exports = router;
