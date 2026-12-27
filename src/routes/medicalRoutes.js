const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  listMedicines,
  createMedicine,
  updateMedicine,
  deleteMedicine,
} = require('../controllers/medicalController');

const router = express.Router();

router.get('/medical', listMedicines);

router.post('/admin/medical', authMiddleware, roleMiddleware('admin'), createMedicine);
router.put('/admin/medical/:id', authMiddleware, roleMiddleware('admin'), updateMedicine);
router.delete('/admin/medical/:id', authMiddleware, roleMiddleware('admin'), deleteMedicine);

module.exports = router;
