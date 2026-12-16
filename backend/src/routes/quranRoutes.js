const express = require('express');

const router = express.Router();
const { getReciters } = require('../controllers/quranAudioController');

/**
 * المصحفُ المسموع — بلا `protect` ولا `requireInstitute`، كالأذكار.
 *
 * وصوتُ القارئ لا يُنفَق عليه من خادمنا: يُبثّ من شبكةٍ عامّة، فليس
 * فيه ما يُؤخَذ عليه ثمن. ومن أضاف هنا حارساً فقد أغلق على الناس باباً
 * لا كلفة في فتحه.
 *
 * ويبقى `apiLimiter` عليه كما على غيره — يُركَّب على `/api/` كلِّها.
 */
router.get('/reciters', getReciters);

module.exports = router;
