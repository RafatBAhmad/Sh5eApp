const express = require('express');
const router = express.Router();
const { getSupportContact } = require('../controllers/supportController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

// الدعم الفني لإدارة الدار وحدها — لا يراه الشيخ ولا الطالب
router.use(protect, requireInstitute, authorize('super_admin', 'admin'));

router.get('/contact', getSupportContact);

module.exports = router;
