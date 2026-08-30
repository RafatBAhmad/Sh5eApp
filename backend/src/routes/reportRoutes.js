const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getStudentProgress,
  getInstituteOverview,
  getStats,
  getChildren,
  getMonthlyAwards,
  getStudentLog,
  getTermCertificate
} = require('../controllers/reportController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

router.get('/overview', authorize('super_admin', 'admin'), getInstituteOverview);

// إحصائيات شاملة — متاحة لكل الأدوار (النتائج محصورة حسب الدور)
router.get('/stats', getStats);

// جوائز الشهر (أوائل ثلاثة في الحفظ والكمية والحضور) — كلٌّ بنطاقه
router.get('/awards', getMonthlyAwards);

router.get(
  '/students/:id',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getStudentProgress
);

// كشف لقاءات الطالب بين تاريخين: علاماته وما طُلب منه في كل يوم
router.get(
  '/students/:id/log',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getStudentLog
);

// شهادة آخر الفصل — كشهادة المدرسة: تُحسب من السجلّ ولا تُخزَّن
router.get(
  '/students/:id/term-certificate',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getTermCertificate
);

// أبناء ولي أمر — لفتح تقرير التقدم لكل ابن
router.get(
  '/children/:parentId',
  [param('parentId').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getChildren
);

module.exports = router;
