const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  getCertificates,
  getCertificate,
  updateCertificateStatus,
  deleteCertificate,
  backfillShields
} = require('../controllers/certificateController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

const mongoIdValidation = [
  param('id').isMongoId().withMessage('معرف غير صحيح')
];

router.get('/', getCertificates);

// استدراك دروع السرد الفائتة (لجلسات سُجّلت قبل إضافة الدرع)
router.post(
  '/shields/backfill',
  authorize('super_admin', 'admin'),
  backfillShields
);

router.get('/:id', mongoIdValidation, validate, getCertificate);

router.put(
  '/:id/status',
  authorize('super_admin', 'admin'),
  [
    ...mongoIdValidation,
    body('status')
      .isIn(['requested', 'in_printing', 'printed', 'delivered'])
      .withMessage('حالة الشهادة غير صحيحة'),
    body('notes').optional().trim().isLength({ max: 500 })
  ],
  validate,
  updateCertificateStatus
);

// حذف شهادة أو درع في أيّ حال — ويُلغى طلب طباعته إن كان قائماً.
// (سجل التسميع وإحصاءاته تبقى)
router.delete(
  '/:id',
  authorize('super_admin', 'admin'),
  mongoIdValidation,
  validate,
  deleteCertificate
);

module.exports = router;
