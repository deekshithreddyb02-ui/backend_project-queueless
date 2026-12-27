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
} = require('../controllers/userController');

const router = express.Router();

router.get('/users/me', authMiddleware, getMe);
router.put('/users/me', authMiddleware, updateMe);

router.get('/doctors/availability', authMiddleware, roleMiddleware('staff', 'admin', 'doctor'), getDoctorsAvailability);
router.put('/doctors/:id/availability', authMiddleware, roleMiddleware('staff', 'admin', 'doctor'), updateDoctorAvailability);

router.get('/admin/users', authMiddleware, roleMiddleware('admin'), listUsers);
router.put('/admin/users/:id/role', authMiddleware, roleMiddleware('admin'), updateUserRole);
router.delete('/admin/users/:id', authMiddleware, roleMiddleware('admin'), deactivateUser);

module.exports = router;
