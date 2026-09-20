const express = require('express');
const router = express.Router();
const { param, body } = require('express-validator');
const validate = require('../middlewares/validate');
const {
  previewSchedule,
  suggestPace,
  assignPlan,
  getStudentProgress,
  getMeetings,
  getNextItems,
  updateItem,
  regenerate,
  deleteProgress
} = require('../controllers/planProgressController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

// معاينة الجدول قبل إسناده — لا تكتب شيئاً، فيراها الشيخ ويجرّب
// الكميات (صفحة، صفحتان، ثلاث) قبل أن يُلزم بها طلابه
router.post(
  '/preview',
  authorize('super_admin', 'admin', 'teacher'),
  [
    // النمط الكمّي لا مدى له يُدخَل: بدايةٌ وكميةٌ وعددُ لقاءات، والنهاية
    // تُحسَب — فلا يُطلب `to` إلا في النمط المدَويّ
    body('mode').optional().isIn(['range', 'quantity'])
      .withMessage('نمط غير معروف'),
    body('from').if(body('mode').not().equals('quantity'))
      .isInt({ min: 1 }).withMessage('البداية مطلوبة'),
    body('to').if(body('mode').not().equals('quantity'))
      .isInt({ min: 1 }).withMessage('النهاية مطلوبة'),
    body('firstPage').optional().isInt({ min: 1, max: 604 })
      .withMessage('الصفحة من ١ إلى ٦٠٤'),
    body('amount').optional().isInt({ min: 1 })
      .withMessage('الكمية رقمٌ صحيح (١ فأكثر)'),
    body('amountUnit').optional().isIn(['page', 'part'])
      .withMessage('وحدة الكمية غير معروفة'),
    body('pagesPerMeeting').optional()
      .isFloat({ min: 0.5, max: 20 })
      // نصفاً نصفاً: `isFloat` وحدها تقبل ٠٫٣ وهي لا تُقال في الدرس
      .custom((v) => Number.isInteger(Number(v) * 2))
      .withMessage('الكمية أنصافُ صفحاتٍ من نصفٍ إلى عشرين'),
    body('testsPerPart').optional().isInt({ min: 0, max: 10 })
      .withMessage('اختبارات الجزء من صفر إلى عشرة'),
    body('meetings').optional().isInt({ min: 1 })
      .withMessage('عدد اللقاءات غير صحيح')
  ],
  validate,
  previewSchedule
);

// كميةُ اللقاء المحسوبة — تُملأ بها الاستمارةُ تلقائياً، ولا تكتب شيئاً
router.post(
  '/pace',
  authorize('super_admin', 'admin', 'teacher'),
  [
    body('unit').optional().isIn(['page', 'part', 'surah'])
      .withMessage('وحدة غير معروفة'),
    body('from').isInt({ min: 1 }).withMessage('البداية مطلوبة'),
    body('to').isInt({ min: 1 }).withMessage('النهاية مطلوبة'),
    body('testsPerPart').optional().isInt({ min: 0, max: 10 })
      .withMessage('اختبارات الجزء من صفر إلى عشرة'),
    body('meetings').isInt({ min: 1 })
      .withMessage('عدد اللقاءات مطلوب (١ فأكثر)'),
    body('maxPace').optional().isFloat({ min: 0.5, max: 20 })
      .custom((v) => Number.isInteger(Number(v) * 2))
      .withMessage('السقف أنصافُ صفحاتٍ من نصفٍ إلى عشرين'),
    // سلَّمُ الشاشة: ما تعرضه من كمياتٍ لا غير
    body('allowed').optional().isArray({ max: 64 })
      .withMessage('سلّم الكميات قائمةٌ لا تزيد على أربعٍ وستين'),
    body('allowed.*').isFloat({ min: 0.5, max: 20 })
      .withMessage('كمياتُ السلّم من نصفٍ إلى عشرين')
  ],
  validate,
  suggestPace
);

router.post(
  '/assign',
  authorize('super_admin', 'admin', 'teacher'),
  [
    body('planId').isMongoId().withMessage('معرف الخطة غير صحيح'),
    body('groupId').optional().isMongoId().withMessage('معرف الحلقة غير صحيح'),
    body('studentIds').optional().isArray().withMessage('قائمة الطلاب غير صحيحة')
  ],
  validate,
  assignPlan
);

// جداول طالب — يراها هو وأولياء أمره وشيخه والإدارة
router.get(
  '/student/:id',
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getStudentProgress
);

// لقاءات الطالب بطاقاتٍ — الحفظ والمراجعة مجموعان في كل لقاء
router.get(
  '/meetings/:studentId',
  [param('studentId').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getMeetings
);

// لقاء اليوم — تقرؤه شاشة التسميع فتملأ المادّة ويضع الشيخ العلامة
router.get(
  '/next/:studentId',
  authorize('super_admin', 'admin', 'teacher'),
  [param('studentId').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  getNextItems
);

// تعديل لقاء: مداه أو حاله أو علامته — باب التعديل الذي تشترطه الدار
router.patch(
  '/:id/items/:index',
  authorize('super_admin', 'admin', 'teacher'),
  [
    param('id').isMongoId().withMessage('معرف غير صحيح'),
    param('index').isInt({ min: 1 }).withMessage('رقم اللقاء غير صحيح'),
    body('fromPage').optional().isInt({ min: 1, max: 604 })
      .withMessage('الصفحة من ١ إلى ٦٠٤'),
    body('toPage').optional().isInt({ min: 1, max: 604 })
      .withMessage('الصفحة من ١ إلى ٦٠٤'),
    body('status').optional().isIn(['pending', 'done', 'absent'])
      .withMessage('حالة غير معروفة'),
    // isFloat لا isInt: العلامة قد تكون ٩٩٫٢٥ كما في بقيّة التطبيق
    body('score').optional({ nullable: true }).isFloat({ min: 0, max: 100 })
      .withMessage('العلامة من صفر إلى مئة')
  ],
  validate,
  updateItem
);

// إعادة توليد ما لم يُنفَّذ بسرعةٍ جديدة — يحفظ ما جرى ويبني ما بقي
router.post(
  '/:id/regenerate',
  authorize('super_admin', 'admin', 'teacher'),
  [
    param('id').isMongoId().withMessage('معرف غير صحيح'),
    body('pagesPerMeeting').optional()
      .isFloat({ min: 0.5, max: 20 })
      // نصفاً نصفاً: `isFloat` وحدها تقبل ٠٫٣ وهي لا تُقال في الدرس
      .custom((v) => Number.isInteger(Number(v) * 2))
      .withMessage('الكمية أنصافُ صفحاتٍ من نصفٍ إلى عشرين'),
    body('testsPerPart').optional().isInt({ min: 0, max: 10 })
      .withMessage('اختبارات الجزء من صفر إلى عشرة'),
    body('to').optional().isInt({ min: 1, max: 604 })
      .withMessage('الصفحة من ١ إلى ٦٠٤'),
    // في الجدول الكمّي تُعدَّل الكميةُ وعددُ اللقاءات بدل السرعة والمدى
    body('amount').optional().isInt({ min: 1 })
      .withMessage('الكمية رقمٌ صحيح (١ فأكثر)'),
    body('amountUnit').optional().isIn(['page', 'part'])
      .withMessage('وحدة الكمية غير معروفة')
  ],
  validate,
  regenerate
);

router.delete(
  '/:id',
  authorize('super_admin', 'admin'),
  [param('id').isMongoId().withMessage('معرف غير صحيح')],
  validate,
  deleteProgress
);

module.exports = router;
