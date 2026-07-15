const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getStudentProgress,
  getInstituteOverview
} = require('../controllers/reportController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

router.get('/overview', authorize('super_admin', 'admin'), getInstituteOverview);

router.get(
  '/students/:id',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getStudentProgress
);

module.exports = router;
