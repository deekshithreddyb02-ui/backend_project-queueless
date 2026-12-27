const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const validateObjectId = require('../middleware/validateObjectIdMiddleware');
const {
  requestLeave,
  getMyLeaves,
  listLeaves,
  reviewLeave,
} = require('../controllers/leaveController');

const router = express.Router();

// Doctor leave requests
router.post('/doctor/leaves', authMiddleware, roleMiddleware('doctor'), requestLeave);
router.get('/doctor/leaves/my', authMiddleware, roleMiddleware('doctor'), getMyLeaves);

// Staff & Admin view; Admin approve/reject
router.get('/staff/leaves', authMiddleware, roleMiddleware('staff', 'admin'), listLeaves);
router.put('/admin/leaves/:id/review', authMiddleware, roleMiddleware('admin'), validateObjectId('id'), reviewLeave);

module.exports = router;
