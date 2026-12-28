const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  bookAppointment,
  getMyAppointments,
  getAppointmentById,
  getAppointmentPass,
  cancelAppointment,
  getStaffQueue,
  callNextToken,
  checkInAppointment,
  getDoctorAppointments,
  updateAppointmentStatus,
  assignAppointmentDoctor,
  getAvailableSlots,
  bookSpotAppointment,
} = require('../controllers/appointmentController');

const router = express.Router();

// Customer routes (/my and /slots must stay before /:id)
router.get('/appointments/slots', authMiddleware, getAvailableSlots);
router.post('/appointments', authMiddleware, roleMiddleware('customer'), bookAppointment);
router.get('/appointments/my', authMiddleware, roleMiddleware('customer'), getMyAppointments);
router.get('/appointments/:id/pass', authMiddleware, getAppointmentPass);
router.get('/appointments/:id', authMiddleware, getAppointmentById);
router.put('/appointments/:id/cancel', authMiddleware, roleMiddleware('customer'), cancelAppointment);

// Doctor queue routes
router.get('/doctor/appointments', authMiddleware, roleMiddleware('doctor', 'admin'), getDoctorAppointments);
router.put('/doctor/appointments/:id/status', authMiddleware, roleMiddleware('doctor', 'admin'), updateAppointmentStatus);

// Admin queue + check-in routes
router.get('/staff/queue', authMiddleware, roleMiddleware('admin'), getStaffQueue);
router.put('/staff/queue/next', authMiddleware, roleMiddleware('admin'), callNextToken);
router.put('/staff/appointments/:id/check-in', authMiddleware, roleMiddleware('admin'), checkInAppointment);
router.put('/staff/appointments/:id/assign-doctor', authMiddleware, roleMiddleware('admin'), assignAppointmentDoctor);
router.put('/staff/appointments/:id/status', authMiddleware, roleMiddleware('admin'), updateAppointmentStatus);

// Admin empty slots & walk-in spot OP booking
router.get('/admin/slots', authMiddleware, roleMiddleware('admin'), getAvailableSlots);
router.post('/admin/appointments/spot', authMiddleware, roleMiddleware('admin'), bookSpotAppointment);

module.exports = router;
