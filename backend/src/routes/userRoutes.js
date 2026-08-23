const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getUsers,
  setPriorMemorization,
  createUser,
  getUser,
  updateUser,
  updateUserRole,
  deactivateUser,
  updateMe,
  updateDues,
  updateStudentSemester
} = require('../controllers/userController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

const createUserValidation = [
  body('name').trim().notEmpty().withMessage('الاسم مطلوب'),
  body('phoneNumber')
    .matches(/^\+[1-9]\d{1,14}$/)
    .withMessage('رقم الهاتف يجب أن يكون بصيغة E.164 (مثال: +966501234567)'),
  body('role')
    .optional()
    .isIn(['admin', 'teacher', 'student', 'parent'])
    .withMessage('الدور غير صحيح'),
  body('groupId').optional().isMongoId().withMessage('معرف الحلقة غير صحيح')
];

const mongoIdValidation = [
  param('id').isMongoId().withMessage('معرف غير صحيح')
];

// تحديث الملف الشخصي للمستخدم الحالي (متاح لكل الأدوار) — قبل '/:id'
router.put('/me', updateMe);

router
  .route('/')
  .get(authorize('super_admin', 'admin', 'teacher'), getUsers)
  .post(authorize('super_admin', 'admin'), createUserValidation, validate, createUser);

router
  .route('/:id')
  .get(authorize('super_admin', 'admin', 'teacher'), mongoIdValidation, validate, getUser)
  .put(
    authorize('super_admin', 'admin'),
    [
      ...mongoIdValidation,
      body('name').optional().trim().isLength({ min: 2, max: 60 })
        .withMessage('الاسم بين حرفين و60 حرفاً'),
      body('groupIds').optional().isArray({ max: 20 }),
      body('groupIds.*').optional().isMongoId(),
      body('groupId').optional({ nullable: true }),
      body('parentId').optional({ nullable: true })
    ],
    validate,
    updateUser
  )
  .delete(authorize('super_admin', 'admin'), mongoIdValidation, validate, deactivateUser);

router.put(
  '/:id/role',
  authorize('super_admin', 'admin'),
  [
    ...mongoIdValidation,
    body('role')
      .isIn(['admin', 'teacher', 'student', 'parent'])
      .withMessage('الدور غير صحيح')
  ],
  validate,
  updateUserRole
);

// المستحقات المالية وتجميد العضوية
router.put(
  '/:id/dues',
  authorize('super_admin', 'admin'),
  [
    ...mongoIdValidation,
    body('amount').optional().isFloat({ min: 0 }).withMessage('المبلغ غير صحيح'),
    body('frozen').optional().isBoolean(),
    body('note').optional().isString()
  ],
  validate,
  updateDues
);

// تجاوز إعدادات الفصل لطالب محدد
router.put(
  '/:id/semester',
  authorize('super_admin', 'admin'),
  mongoIdValidation,
  validate,
  updateStudentSemester
);

// المحفوظ قبل الانضمام للتطبيق (رصيد الطالب السابق)
router.put(
  '/:id/prior-memorization',
  authorize('super_admin', 'admin', 'teacher'),
  [
    param('id').isMongoId().withMessage('معرف غير صحيح'),
    body('parts').isArray({ max: 30 }).withMessage('أرسل قائمة الأجزاء'),
    body('note').optional().trim().isLength({ max: 300 }),
    body('sardParts').optional().isArray({ max: 30 })
      .withMessage('أرسل قائمة أجزاء السرد السابق'),
    body('sardNote').optional().trim().isLength({ max: 300 })
  ],
  validate,
  setPriorMemorization
);

module.exports = router;
