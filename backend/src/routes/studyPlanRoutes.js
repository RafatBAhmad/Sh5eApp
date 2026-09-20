const express = require('express');
const router = express.Router();
const { param, body } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  listPlans,
  createPlan,
  updatePlan,
  deletePlan,
  getStudentPlan,
  getPlanKpis,
  listSurahs
} = require('../controllers/studyPlanController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

// الخطط العامة — متاحة للقراءة لكل الأعضاء (الطالب يرى خطة داره)
router.get('/', listPlans);

// جدولُ السور لاستمارة الخطة — ثابتٌ لا يتبدّل، يُطلَب مرّةً ويُحفَظ.
// **ويسبق `/:id/kpis`**: «surahs» ليست معرّفاً، ولو تأخّر لَالتقطها
// مسارٌ ذو مُعامِل ثمّ ردّ «معرف غير صحيح»
router.get('/surahs', listSurahs);

// خطة طالب الفعّالة (فردية إن وُجدت، وإلا العامة حسب نوع فصله)
router.get(
  '/student/:id',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getStudentPlan
);

// مؤشرات أداء خطة — يقرؤها المدير والمشرف، والشيخ لخطة حلقته
router.get(
  '/:id/kpis',
  authorize('super_admin', 'admin', 'teacher'),
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getPlanKpis
);

// إنشاء/تعديل: المدير والمشرف والشيخ.
// الشيخ يضع خطة حلقته وخططاً فردية لطلابه — يتحقّق منه الـ controller.
router.post(
  '/',
  authorize('super_admin', 'admin', 'teacher'),
  [
    body('title').trim().notEmpty().withMessage('العنوان مطلوب'),
    body('period').isIn(['weekly', 'monthly', 'term'])
      .withMessage('نوع الخطة غير صحيح'),
    body('scope').optional().isIn(['institute', 'group', 'student'])
      .withMessage('نطاق الخطة غير صحيح'),
    body('group').optional().isMongoId().withMessage('معرف الحلقة غير صحيح'),
    body('student').optional().isMongoId().withMessage('معرف الطالب غير صحيح'),
    body('parent').optional().isMongoId().withMessage('معرف الخطة الأمّ غير صحيح')
  ],
  validate,
  createPlan
);

router.put(
  '/:id',
  authorize('super_admin', 'admin', 'teacher'),
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  updatePlan
);

// الحذف: المدير والمشرف لكل خطة، والشيخ لخطة حلقته وخطط طلابه —
// يتحقّق منه الـcontroller بالحارس نفسه الذي يحرس التعديل
router.delete(
  '/:id',
  authorize('super_admin', 'admin', 'teacher'),
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  deletePlan
);

module.exports = router;
