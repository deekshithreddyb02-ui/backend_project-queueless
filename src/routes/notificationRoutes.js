const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  getMyNotifications,
  createNotification,
  markNotificationRead,
  markAllNotificationsRead,
} = require('../controllers/notificationController');

const router = express.Router();

router.get('/notifications/my', authMiddleware, getMyNotifications);
router.put('/notifications/read-all', authMiddleware, markAllNotificationsRead);
router.put('/notifications/:id/read', authMiddleware, markNotificationRead);
router.post('/staff/notifications', authMiddleware, roleMiddleware('staff', 'admin'), createNotification);

module.exports = router;
