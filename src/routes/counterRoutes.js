const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  listDepartments,
  createDepartment,
  listCounters,
  getCounterById,
  createCounter,
  updateCounter,
  deleteCounter,
} = require('../controllers/counterController');

const router = express.Router();

// Module 2: SQLite relational CRUD & JOIN routes
router.get('/departments', listDepartments);
router.post('/admin/departments', authMiddleware, roleMiddleware('admin'), createDepartment);

router.get('/counters', listCounters);
router.get('/counters/:id', getCounterById);
router.post('/admin/counters', authMiddleware, roleMiddleware('admin'), createCounter);
router.put('/admin/counters/:id', authMiddleware, roleMiddleware('admin'), updateCounter);
router.delete('/admin/counters/:id', authMiddleware, roleMiddleware('admin'), deleteCounter);

module.exports = router;
