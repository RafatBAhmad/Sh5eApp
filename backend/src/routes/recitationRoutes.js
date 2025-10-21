const express = require('express');
const router = express.Router();
const {
  createRecitation,
  getRecitations,
  getRecitation,
  updateRecitationResult,
  updateRecitation,
  deleteRecitation
} = require('../controllers/recitationController');
const { protect, authorize } = require('../middlewares/auth');

// All routes require authentication
router.use(protect);

router
  .route('/')
  .get(getRecitations)
  .post(authorize('admin', 'teacher'), createRecitation);

router
  .route('/:id')
  .get(getRecitation)
  .put(authorize('admin', 'teacher'), updateRecitation)
  .delete(authorize('admin'), deleteRecitation);

router
  .route('/:id/result')
  .put(authorize('admin', 'teacher'), updateRecitationResult);

module.exports = router;
