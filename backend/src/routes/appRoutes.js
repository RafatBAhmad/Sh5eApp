const express = require('express');
const router = express.Router();
const { getAppVersion } = require('../controllers/appVersionController');

// بلا `protect`: نافذة التحديث تظهر لمن لم يدخل بعد كما تظهر لمن دخل،
// والجواب لا يحمل خصوصية أحد
router.get('/version', getAppVersion);

module.exports = router;
