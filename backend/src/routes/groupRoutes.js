const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getGroups,
  createGroup,
  getGroup,
  updateGroup,
  assignStudents,
  removeStudent,
  deleteGroup,
  cancelSession,
  getCancellations,
  getMySessions
} = require('../controllers/groupController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

const groupValidation = [
  body('name').trim().notEmpty().withMessage('اسم الحلقة مطلوب'),
  body('teacherId').isMongoId().withMessage('معرف الشيخ غير صحيح'),
  body('maxStudents').optional().isInt({ min: 1, max: 500 }),
  body('schedule').optional().isArray(),
  body('schedule.*.day')
    .optional()
    .isIn(['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'])
];

const mongoIdValidation = [
  param('id').isMongoId().withMessage('معرف غير صحيح')
];

router
  .route('/')
  .get(getGroups)
  .post(authorize('super_admin', 'admin'), groupValidation, validate, createGroup);

// مواعيد حلقات العضو القادمة — منها يُبنى عدّاد «كم بقي للحلقة».
// قبل '/:id' لزاماً: وإلا ابتلعه فحصُ المعرّف فردّ «معرف غير صحيح»
router.get('/my-sessions', getMySessions);

router
  .route('/:id')
  .get(mongoIdValidation, validate, getGroup)
  // الشيخ يضبط مواعيد حلقته وتواريخ فصلها؛ والحدود مفروضة في updateGroup
  .put(
    authorize('super_admin', 'admin', 'teacher'),
    [
      param('id').isMongoId(),
      body('teacherId').optional().isMongoId(),
      body('term.startDate').optional({ nullable: true }).isISO8601(),
      body('term.endDate').optional({ nullable: true }).isISO8601(),
      body('image').optional({ nullable: true }).isString()
    ],
    validate,
    updateGroup
  )
  // الحذف: المدير والمشرف لأي حلقة، والشيخ لحلقته هو فقط
  // (الفحص داخل deleteGroup لأن الملكية لا تُعرف من الدور وحده)
  .delete(
    authorize('super_admin', 'admin', 'teacher'),
    mongoIdValidation,
    validate,
    deleteGroup
  );

// ضمّ الأعضاء وإخراجهم: المدير والمشرف لأي حلقة، والشيخ لحلقته هو
// (فحص الملكية داخل الكنترولر)
router.post(
  '/:id/students',
  authorize('super_admin', 'admin', 'teacher'),
  [
    ...mongoIdValidation,
    body('studentIds').isArray({ min: 1 }).withMessage('يجب تحديد طالب واحد على الأقل'),
    body('studentIds.*').isMongoId().withMessage('معرف الطالب غير صحيح')
  ],
  validate,
  assignStudents
);

router.delete(
  '/:id/students/:studentId',
  authorize('super_admin', 'admin', 'teacher'),
  [
    param('id').isMongoId(),
    param('studentId').isMongoId()
  ],
  validate,
  removeStudent
);

// إلغاء لقاء الحلقة في تاريخ محدد (الشيخ/المشرف/المدير) + قائمة الملغاة
router.post(
  '/:id/cancel',
  authorize('super_admin', 'admin', 'teacher'),
  [
    ...mongoIdValidation,
    body('date').notEmpty().withMessage('التاريخ مطلوب'),
    // ويومُ النقل تاريخٌ كامل — والتحقّقُ من معقوليته في المتحكّم:
    // لا يُنقَل إلى ما مضى، ولا إلى اليوم نفسِه (فذاك تأجيلُ ساعة)
    body('postponedDate').optional({ nullable: true, checkFalsy: true })
      .isISO8601().withMessage('تاريخ التأجيل غير صحيح')
  ],
  validate,
  cancelSession
);
router.get('/:id/cancellations', mongoIdValidation, validate, getCancellations);

module.exports = router;
