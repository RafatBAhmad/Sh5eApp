const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const validate = require('../middlewares/validate');
const { protect, requirePlatformAdmin } = require('../middlewares/auth');
const requireAiAccess = require('../middlewares/requireAiAccess');
const { getStatus, consume, grant } = require('../controllers/aiController');

/**
 * «شيخي AI» — ميزةٌ مدفوعة تخصّ الشخص لا الدار.
 *
 * ولذلك `protect` وحدها بلا `requireInstitute`: من لا دارَ له يشترك
 * ويستعمل. وهذا هو الفرق بينه وبين كل ما سواه في هذا الخادم.
 */
router.use(protect);

// حالُ اشتراكي — تُقرأ بلا حارسِ الاشتراك، فهي التي تُخبر أنه لا اشتراك
router.get('/status', getStatus);

// تسجيلُ ما استُهلك — خلف الحارس: من لا إذنَ له لا جلسةَ له أصلاً
router.post(
  '/consume',
  requireAiAccess,
  [
    body('seconds').isInt({ min: 1, max: 10800 })
      .withMessage('مدّة الجلسة بالثواني (١ فأكثر)')
  ],
  validate,
  consume
);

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

module.exports = router;
