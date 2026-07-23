const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getStudentProgress,
  getInstituteOverview,
  getStats
} = require('../controllers/reportController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

router.get('/overview', authorize('super_admin', 'admin'), getInstituteOverview);

// إحصائيات شاملة — متاحة لكل الأدوار (النتائج محصورة حسب الدور)
router.get('/stats', getStats);

router.get(
  '/students/:id',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getStudentProgress
);

module.exports = router;
