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

// Customer routes (/my must stay before /:id)
router.post('/appointments', authMiddleware, roleMiddleware('customer'), bookAppointment);
router.get('/appointments/my', authMiddleware, roleMiddleware('customer'), getMyAppointments);
router.get('/appointments/:id/pass', authMiddleware, getAppointmentPass);
router.get('/appointments/:id', authMiddleware, getAppointmentById);
router.put('/appointments/:id/cancel', authMiddleware, roleMiddleware('customer'), cancelAppointment);

// Doctor queue routes
router.get('/doctor/appointments', authMiddleware, roleMiddleware('doctor', 'admin'), getDoctorAppointments);
router.put('/doctor/appointments/:id/status', authMiddleware, roleMiddleware('doctor', 'admin'), updateAppointmentStatus);

// Staff & Admin queue + check-in routes
router.get('/staff/queue', authMiddleware, roleMiddleware('staff', 'admin'), getStaffQueue);
router.put('/staff/queue/next', authMiddleware, roleMiddleware('staff', 'admin'), callNextToken);
router.put('/staff/appointments/:id/check-in', authMiddleware, roleMiddleware('staff', 'admin'), checkInAppointment);
router.put('/staff/appointments/:id/assign-doctor', authMiddleware, roleMiddleware('staff', 'admin'), assignAppointmentDoctor);
router.put('/staff/appointments/:id/status', authMiddleware, roleMiddleware('staff', 'admin'), updateAppointmentStatus);

// Admin empty slots & walk-in spot OP booking
router.get('/admin/slots', authMiddleware, roleMiddleware('staff', 'admin'), getAvailableSlots);
router.post('/admin/appointments/spot', authMiddleware, roleMiddleware('staff', 'admin'), bookSpotAppointment);

module.exports = router;
