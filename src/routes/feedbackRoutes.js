const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  submitFeedback,
  getMyFeedback,
  getDoctorFeedback,
} = require('../controllers/feedbackController');

const router = express.Router();

router.post('/feedback', authMiddleware, roleMiddleware('customer'), submitFeedback);
router.get('/feedback/my', authMiddleware, roleMiddleware('customer'), getMyFeedback);
router.get('/doctor/feedback', authMiddleware, roleMiddleware('doctor', 'admin'), getDoctorFeedback);

module.exports = router;
