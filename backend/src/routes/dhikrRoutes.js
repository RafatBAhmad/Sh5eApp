const express = require('express');
const router = express.Router();
const { query } = require('express-validator');
const validate = require('../middlewares/validate');
const { getCategories, getItems } = require('../controllers/dhikrController');

/**
 * الأذكار — بلا `protect` ولا `requireInstitute`.
 *
 * وهذا هو الفرق بينها وبين كل مسارٍ سواها في هذا الخادم: الذكر ليس
 * درساً في حلقةٍ يُشترط لها انتساب، بل مفتوحٌ لمن فتح التطبيق ولو لم
 * يدخل فيه. ومن أضاف هنا حارساً بعدُ فقد أغلق الباب على الناس.
 *
 * ويبقى `apiLimiter` عليها كما على غيرها (يُركَّب على `/api/` كلِّها):
 * الفتحُ للناس لا يعني الفتحَ لمن يستنزف.
 */

const sinceRule = query('since').optional().isISO8601()
  .withMessage('تاريخ المزامنة غير صحيح');

router.get('/categories', [sinceRule], validate, getCategories);

router.get(
  '/items',
  [
    sinceRule,
    query('category').optional().isString().trim()
      .isLength({ min: 2, max: 40 }).withMessage('مفتاح الباب غير صحيح')
  ],
  validate,
  getItems
);

module.exports = router;
