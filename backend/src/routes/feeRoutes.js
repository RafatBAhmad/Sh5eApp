const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const validate = require('../middlewares/validate');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');
const {
  getStatus, pay, remove, remind, updateSettings, setStudentFee
} = require('../controllers/feeController');

router.use(protect, requireInstitute);

const monthQuery = [
  query('year').optional().isInt({ min: 2000, max: 2100 }),
  query('month').optional().isInt({ min: 1, max: 12 })
];

// حالُ الرسوم لشهر — **والنطاقُ يُقصَر في المناول**: الشيخُ يرى
// طلابَ حلقاته، والإدارةُ كلَّ الدار. فلا `authorize` ههنا
router.get('/status', monthQuery, validate, getStatus);

// تسجيلُ دفعة — «يفتح عند اسمه ويكبس زرّ دفع الرسوم»
router.post(
  '/pay',
  authorize('super_admin', 'admin', 'teacher'),
  [
    body('studentId').isMongoId().withMessage('معرف غير صحيح'),
    body('amount').optional({ nullable: true }).isFloat({ min: 0 }),
    body('year').optional().isInt({ min: 2000, max: 2100 }),
    body('month').optional().isInt({ min: 1, max: 12 }),
    body('note').optional().isLength({ max: 200 })
  ],
  validate,
  pay
);

// **والحذفُ للإدارة وحدَها**: مالٌ قُبض باليد، فلا يُمحى أثرُه بيد
// كلِّ من يقبض
router.delete(
  '/:id',
  authorize('super_admin', 'admin'),
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  remove
);

router.post(
  '/remind',
  authorize('super_admin', 'admin'),
  [
    body('year').optional().isInt({ min: 2000, max: 2100 }),
    body('month').optional().isInt({ min: 1, max: 12 }),
    body('studentIds').optional().isArray({ max: 500 })
  ],
  validate,
  remind
);

router.put(
  '/settings',
  authorize('super_admin', 'admin'),
  [
    body('enabled').optional().isBoolean(),
    body('amount').optional().isFloat({ min: 0 }),
    body('currency').optional().isLength({ max: 12 }),
    body('dueDay').optional().isInt({ min: 1, max: 31 })
  ],
  validate,
  updateSettings
);

// إعفاءُ طالبٍ أو تخصيصُ رسمه — `null` يرجعه إلى رسم الدار
router.put(
  '/student/:id',
  authorize('super_admin', 'admin'),
  [
    param('id').isMongoId().withMessage('معرف غير صحيح'),
    body('amount').optional({ nullable: true }).isFloat({ min: 0 })
  ],
  validate,
  setStudentFee
);

module.exports = router;
