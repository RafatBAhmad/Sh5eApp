const express = require('express');
const router = express.Router();
const { body, query } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  markAttendance,
  getAttendance,
  getAttendanceSheet,
  getMyAssignment,
  submitExcuse,
  getExcuses
} = require('../controllers/attendanceController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

router.get('/', getAttendance);

// واجب الحلقة القادمة للعضو الحالي — قبل '/sheet' كي لا يبتلعه أي مسار عام
router.get('/my-assignment', getMyAssignment);

// اعتذارات لقاءٍ — يقرؤها الشيخ عند تسجيل الحضور، قبل '/sheet' في الترتيب
// لا يهم: كلاهما مسار ثابت لا يبتلع الآخر
router.get(
  '/excuses',
  authorize('super_admin', 'admin', 'teacher'),
  [
    query('groupId').isMongoId().withMessage('معرف الحلقة غير صحيح'),
    query('date').isISO8601().withMessage('تاريخ غير صحيح')
  ],
  validate,
  getExcuses
);

// اعتذار الطالب عن لقاءٍ قبل وقوعه — بلا `authorize`: يعتذر عن نفسه،
// ووليُّ الأمر عن ابنه، والتحقق من ذلك في المتحكّم لأنه يقرأ `parentId`
router.post(
  '/excuse',
  [
    body('groupId').isMongoId().withMessage('معرف الحلقة غير صحيح'),
    body('date').isISO8601().withMessage('تاريخ غير صحيح'),
    body('reason').isIn(['sick', 'occasion', 'travel', 'other'])
      .withMessage('اختر سبب الاعتذار'),
    body('note').optional().trim().isLength({ max: 300 }),
    body('studentId').optional().isMongoId().withMessage('معرف الطالب غير صحيح')
  ],
  validate,
  submitExcuse
);

router.get(
  '/sheet',
  authorize('super_admin', 'admin', 'teacher'),
  [
    query('groupId').isMongoId().withMessage('معرف الحلقة غير صحيح'),
    query('date').optional().isISO8601().withMessage('تاريخ غير صحيح')
  ],
  validate,
  getAttendanceSheet
);

router.post(
  '/',
  authorize('super_admin', 'admin', 'teacher'),
  [
    body('groupId').isMongoId().withMessage('معرف الحلقة غير صحيح'),
    body('date').isISO8601().withMessage('تاريخ غير صحيح'),
    body('records').isArray({ min: 1 }).withMessage('يجب تحديد سجل حضور واحد على الأقل'),
    body('records.*.studentId').isMongoId().withMessage('معرف الطالب غير صحيح'),
    body('records.*.status')
      .isIn(['present', 'absent', 'late', 'excused'])
      .withMessage('حالة الحضور غير صحيحة'),
    body('records.*.notes').optional().trim().isLength({ max: 300 }),
    // تقييم الجلسة بالنجوم (1..5) — null لمسحه
    body('records.*.rating')
      .optional({ nullable: true })
      .isInt({ min: 1, max: 5 })
      .withMessage('التقييم من نجمة إلى خمس'),
    // مقدار الحفظ والمراجعة في هذه الجلسة وعلامتاهما.
    // العلامة من 100: صارت كذلك في النموذج والواجهة، وبقي هذا الفحص على
    // العشرة القديمة فيردّ كشفاً صحيحاً بخطأٍ لا سبب له
    body('records.*.memorization.amount').optional().trim().isLength({ max: 120 }),
    body('records.*.memorization.grade')
      .optional({ nullable: true })
      .isFloat({ min: 0, max: 100 })
      .withMessage('العلامة من 0 إلى 100'),
    body('records.*.review.amount').optional().trim().isLength({ max: 120 }),
    body('records.*.review.grade')
      .optional({ nullable: true })
      .isFloat({ min: 0, max: 100 })
      .withMessage('العلامة من 0 إلى 100'),
    // عدد ما وقع في التسميع — منه تُحتسب العلامة بأوزان الدار
    body('records.*.memorization.errors').optional({ nullable: true }).isObject(),
    body('records.*.memorization.errors.open')
      .optional({ nullable: true }).isInt({ min: 0, max: 999 }),
    body('records.*.memorization.errors.hesitation')
      .optional({ nullable: true }).isInt({ min: 0, max: 999 }),
    body('records.*.memorization.errors.prompt')
      .optional({ nullable: true }).isInt({ min: 0, max: 999 }),
    body('records.*.review.errors').optional({ nullable: true }).isObject(),
    body('records.*.review.errors.open')
      .optional({ nullable: true }).isInt({ min: 0, max: 999 }),
    body('records.*.review.errors.hesitation')
      .optional({ nullable: true }).isInt({ min: 0, max: 999 }),
    body('records.*.review.errors.prompt')
      .optional({ nullable: true }).isInt({ min: 0, max: 999 }),
    // واجب الحلقة القادمة
    body('records.*.nextMemorization').optional().trim().isLength({ max: 120 }),
    body('records.*.nextReview').optional().trim().isLength({ max: 120 })
  ],
  validate,
  markAttendance
);

module.exports = router;
