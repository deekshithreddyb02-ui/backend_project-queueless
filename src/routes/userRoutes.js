const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  getMe,
  updateMe,
  listUsers,
  deactivateUser,
  updateUserRole,
  getDoctorsAvailability,
  updateDoctorAvailability,
  upsertDoctorSchedule,
  deleteDoctorSchedule,
} = require('../controllers/userController');

const router = express.Router();

router.get('/users/me', authMiddleware, getMe);
router.put('/users/me', authMiddleware, updateMe);

router.get('/doctors/availability', authMiddleware, roleMiddleware('admin', 'doctor'), getDoctorsAvailability);
router.put('/doctors/:id/availability', authMiddleware, roleMiddleware('admin', 'doctor'), updateDoctorAvailability);
router.put('/doctors/:id/schedule', authMiddleware, roleMiddleware('admin', 'doctor'), upsertDoctorSchedule);
router.delete('/doctors/:id/schedule/:entryId', authMiddleware, roleMiddleware('admin', 'doctor'), deleteDoctorSchedule);

router.get('/admin/users', authMiddleware, roleMiddleware('admin'), listUsers);
router.put('/admin/users/:id/role', authMiddleware, roleMiddleware('admin'), updateUserRole);
router.delete('/admin/users/:id', authMiddleware, roleMiddleware('admin'), deactivateUser);

module.exports = router;
