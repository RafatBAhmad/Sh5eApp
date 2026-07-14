const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  createInstitute,
  joinInstitute,
  getMyInstitute,
  getInstituteByInviteCode,
  updateMyInstitute,
  regenerateInviteCode,
  getInstituteStats
} = require('../controllers/instituteController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

// Public route: preview an institute before joining
router.get('/invite/:code', getInstituteByInviteCode);

// Protected routes
router.use(protect);

const createInstituteValidation = [
  body('name').trim().notEmpty().withMessage('اسم الدار مطلوب')
    .isLength({ max: 100 }).withMessage('اسم الدار طويل جداً'),
  body('description').optional().trim().isLength({ max: 500 })
];

router.post('/', createInstituteValidation, validate, createInstitute);

router.post(
  '/join',
  [body('inviteCode').trim().notEmpty().withMessage('رمز الدعوة مطلوب')],
  validate,
  joinInstitute
);

router.get('/me', requireInstitute, getMyInstitute);
router.put('/me', requireInstitute, authorize('super_admin', 'admin'), updateMyInstitute);
router.post('/me/regenerate-invite', requireInstitute, authorize('super_admin'), regenerateInviteCode);
router.get('/me/stats', requireInstitute, authorize('super_admin', 'admin'), getInstituteStats);

module.exports = router;
