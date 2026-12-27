const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  getServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
} = require('../controllers/serviceController');

const router = express.Router();

router.get('/services', getServices);
router.get('/services/:id', getServiceById);

router.post('/admin/services', authMiddleware, roleMiddleware('admin'), createService);
router.put('/admin/services/:id', authMiddleware, roleMiddleware('admin'), updateService);
router.delete('/admin/services/:id', authMiddleware, roleMiddleware('admin'), deleteService);

module.exports = router;
