const express = require('express');
const router = express.Router();
const { getChatToken } = require('../controllers/chatController');
const { protect, requireInstitute } = require('../middlewares/auth');

router.use(protect, requireInstitute);

// رمز توثيق المحادثات (Firebase Custom Token)
router.post('/token', getChatToken);

module.exports = router;
