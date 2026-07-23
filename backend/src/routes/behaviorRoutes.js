const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  addBehavior,
  getStudentBehavior
} = require('../controllers/behaviorController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

router.post(
  '/',
  authorize('super_admin', 'admin', 'teacher'),
  [
    body('studentId').isMongoId().withMessage('معرف الطالب غير صحيح'),
    body('category')
      .isIn(['excellent', 'good', 'warning', 'violation'])
      .withMessage('تصنيف السلوك غير صحيح'),
    body('points').optional().isInt({ min: -50, max: 50 }).withMessage('النقاط غير صحيحة'),
    body('note').optional().isString()
  ],
  validate,
  addBehavior
);

router.get(
  '/student/:id',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getStudentBehavior
);

module.exports = router;
