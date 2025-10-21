const express = require('express');
const router = express.Router();
const {
  createInstitute,
  getInstitute,
  getInstituteByInviteCode,
  updateInstitute,
  getInstituteStats
} = require('../controllers/instituteController');
const { protect, authorize } = require('../middlewares/auth');

// Public route for getting institute by invite code
router.get('/invite/:code', getInstituteByInviteCode);

// Protected routes
router.use(protect);

router
  .route('/')
  .post(createInstitute);

router
  .route('/:id')
  .get(getInstitute)
  .put(authorize('admin', 'super_admin'), updateInstitute);

router.get('/:id/stats', authorize('admin', 'super_admin'), getInstituteStats);

module.exports = router;
