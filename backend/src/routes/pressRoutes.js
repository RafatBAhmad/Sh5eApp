const express = require('express');
const router = express.Router();
const {
  createPress,
  getMyPress,
  regeneratePressLink,
  getLinkedDars,
  unlinkDarFromPress,
  getPressOrders,
  updateOrderStatus,
  getDarPress,
  linkDarToPress,
  unlinkDar,
  sendCertificateToPress
} = require('../controllers/pressController');
const { protect, authorize, requireInstitute } = require('../middlewares/auth');

router.use(protect);

// ---------- جانب المطبعة (مالك المطبعة) — لا يتطلب عضوية دار ----------
router.post('/', createPress);
router.get('/me', getMyPress);
router.post('/me/regenerate-link', regeneratePressLink);
router.get('/me/dars', getLinkedDars);
router.delete('/me/dars/:instituteId', unlinkDarFromPress);
router.get('/me/orders', getPressOrders);
router.patch('/me/orders/:orderId', updateOrderStatus);

// ---------- جانب الدار (مدير/مشرف الدار) ----------
const darGuard = [requireInstitute, authorize('super_admin', 'admin')];
router.get('/my-dar', ...darGuard, getDarPress);
router.post('/link', ...darGuard, linkDarToPress);
router.delete('/link', ...darGuard, unlinkDar);
router.post('/orders', ...darGuard, sendCertificateToPress);

module.exports = router;
