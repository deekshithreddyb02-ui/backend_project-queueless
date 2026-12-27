const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const roleMiddleware = require('../middleware/roleMiddleware');
const {
  createPrescription,
  getDoctorPrescriptions,
  getMyPrescriptions,
  getPrescriptionById,
  updatePrescription,
  issuePrescription,
  deleteDraftPrescription,
  downloadPrescription,
  getPharmacyPrescriptions,
  dispensePrescription,
} = require('../controllers/prescriptionController');

const router = express.Router();

// Doctor routes
router.post('/doctor/prescriptions', authMiddleware, roleMiddleware('doctor', 'admin'), createPrescription);
router.get('/doctor/prescriptions', authMiddleware, roleMiddleware('doctor', 'admin'), getDoctorPrescriptions);
router.put('/doctor/prescriptions/:id', authMiddleware, roleMiddleware('doctor', 'admin'), updatePrescription);
router.put('/doctor/prescriptions/:id/issue', authMiddleware, roleMiddleware('doctor', 'admin'), issuePrescription);
router.delete('/doctor/prescriptions/:id', authMiddleware, roleMiddleware('doctor', 'admin'), deleteDraftPrescription);

// Patient route (/my must stay before /:id)
router.get('/prescriptions/my', authMiddleware, roleMiddleware('customer'), getMyPrescriptions);
router.get('/prescriptions/:id/download', authMiddleware, downloadPrescription);
router.get('/prescriptions/:id', authMiddleware, getPrescriptionById);

// Pharmacist routes
router.get('/pharmacist/prescriptions', authMiddleware, roleMiddleware('pharmacist', 'admin'), getPharmacyPrescriptions);
router.put('/pharmacist/prescriptions/:id/dispense', authMiddleware, roleMiddleware('pharmacist', 'admin'), dispensePrescription);

module.exports = router;
