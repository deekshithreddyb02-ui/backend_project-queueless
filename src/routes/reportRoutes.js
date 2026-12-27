const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const { exportAppointmentsCsv, streamLogs, listAuditLogs, getAdminAnalytics } = require('../controllers/reportController');

const router = express.Router();

// Module 7: Streamed CSV export for staff & admin
router.get('/staff/appointments/export', authMiddleware, roleMiddleware('staff', 'admin'), exportAppointmentsCsv);

// Module 6 & 7: Streamed log file viewer for admin only
router.get('/admin/logs/:type', authMiddleware, roleMiddleware('admin'), streamLogs);

// Module 2: SQLite audit logs for admin only
router.get('/admin/audit-logs', authMiddleware, roleMiddleware('admin'), listAuditLogs);

// Module 9: Admin analytics summary
router.get('/admin/analytics', authMiddleware, roleMiddleware('admin'), getAdminAnalytics);

module.exports = router;
