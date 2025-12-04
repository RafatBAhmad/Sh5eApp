const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  createRecitation,
  getRecitations,
  getRecitation,
  updateRecitationResult,
  updateRecitation,
  deleteRecitation
} = require('../controllers/recitationController');
const { protect, authorize } = require('../middlewares/auth');

// All routes require authentication
router.use(protect);

// Validation for creating recitation
const createRecitationValidation = [
  body('studentId')
    .isMongoId()
    .withMessage('معرف الطالب غير صحيح'),
  body('teacherId')
    .isMongoId()
    .withMessage('معرف الشيخ غير صحيح'),
  body('parts')
    .isArray({ min: 1 })
    .withMessage('يجب تحديد جزء واحد على الأقل'),
  body('parts.*')
    .isInt({ min: 1, max: 30 })
    .withMessage('رقم الجزء يجب أن يكون بين 1 و 30'),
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
const updateResultValidation = [
  param('id')
    .isMongoId()
    .withMessage('معرف التسميع غير صحيح'),
  body('passed')
    .isBoolean()
    .withMessage('حالة النجاح يجب أن تكون true أو false'),
  body('grade')
    .optional()
    .isIn(['ممتاز', 'جيد جداً', 'جيد', 'مقبول', 'ضعيف'])
    .withMessage('التقدير غير صحيح'),
  body('score')
    .optional()
    .isInt({ min: 0, max: 100 })
    .withMessage('الدرجة يجب أن تكون بين 0 و 100'),
  body('notes')
    .optional()
    .trim()
    .isLength({ max: 500 })
    .withMessage('الملاحظات يجب ألا تتجاوز 500 حرف'),
  body('mistakes')
    .optional()
    .isArray()
    .withMessage('الأخطاء يجب أن تكون مصفوفة')
];

// Validation for MongoDB ID params
const mongoIdValidation = [
  param('id')
    .isMongoId()
    .withMessage('معرف غير صحيح')
];

router
  .route('/')
  .get(getRecitations)
  .post(authorize('admin', 'teacher'), createRecitationValidation, validate, createRecitation);

router
  .route('/:id')
  .get(mongoIdValidation, validate, getRecitation)
  .put(authorize('admin', 'teacher'), mongoIdValidation, validate, updateRecitation)
  .delete(authorize('admin'), mongoIdValidation, validate, deleteRecitation);

router
  .route('/:id/result')
  .put(authorize('admin', 'teacher'), updateResultValidation, validate, updateRecitationResult);

module.exports = router;
