const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const mongoose = require('mongoose');
const Prescription = require('../models/Prescription');
const Appointment = require('../models/Appointment');
const Medicine = require('../models/Medicine');
const { logAuditEvent } = require('../config/sqlite');

const PRESCRIPTION_DIR = path.join(__dirname, '..', '..', 'prescriptions');
const ALLOWED_STATUSES = ['draft', 'issued', 'dispensed'];

const validateMedicines = (medicines) => {
  if (!Array.isArray(medicines) || medicines.length === 0) {
    return 'medicines must be a non-empty array.';
  }
  for (const m of medicines) {
    if (!m.medicineName || !m.dosage || !m.frequency || !m.duration || !m.quantity) {
      return 'Each medicine requires medicineName, dosage, frequency, duration, and quantity.';
    }
    if (m.medicineId && !mongoose.Types.ObjectId.isValid(m.medicineId)) {
      return 'Invalid medicineId in medicines list.';
    }
    const qty = Number(m.quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      return 'Each medicine quantity must be a positive integer.';
    }
  }
  return null;
};

const populatePrescription = (query) =>
  query
    .populate('customerId', 'name email phone')
    .populate('doctorId', 'name email')
    .populate('appointmentId', 'appointmentDate timeSlot tokenNumber status visitType');

const createPrescription = async (req, res, next) => {
  try {
    const { appointmentId, diagnosis, consultationNotes = '', medicines, instructions = '' } = req.body;

    if (!appointmentId || !diagnosis || !medicines) {
      return res.status(400).json({ message: 'appointmentId, diagnosis, and medicines are required.' });
    }
    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({ message: 'Invalid appointmentId.' });
    }

    const medError = validateMedicines(medicines);
    if (medError) {
      return res.status(400).json({ message: medError });
    }

    const appointment = await Appointment.findById(appointmentId).populate('serviceId', 'doctorId serviceName');
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }

    if (req.user.role === 'doctor') {
      const effectiveDoctorId = appointment.assignedDoctorId
        ? String(appointment.assignedDoctorId)
        : (appointment.serviceId && appointment.serviceId.doctorId ? String(appointment.serviceId.doctorId) : null);
      if (effectiveDoctorId !== req.user.userId) {
        return res.status(403).json({ message: 'Forbidden: you are not assigned to this appointment.' });
      }
    }

    const prescription = await Prescription.create({
      appointmentId: appointment._id,
      customerId: appointment.customerId,
      doctorId: req.user.userId,
      diagnosis: String(diagnosis).trim(),
      consultationNotes: String(consultationNotes).trim(),
      medicines: medicines.map((m) => ({
        medicineId: m.medicineId || null,
        medicineName: String(m.medicineName).trim(),
        strength: String(m.strength || '').trim(),
        dosage: String(m.dosage).trim(),
        route: String(m.route || 'oral').trim(),
        frequency: String(m.frequency).trim(),
        duration: String(m.duration).trim(),
        quantity: Number(m.quantity),
        instructions: String(m.instructions || '').trim(),
      })),
      instructions: String(instructions).trim(),
      status: 'draft',
    });

    return res.status(201).json({
      message: 'Draft prescription created successfully.',
      prescription,
    });
  } catch (error) {
    return next(error);
  }
};

const getDoctorPrescriptions = async (req, res, next) => {
  try {
    const { status } = req.query;
    const filter = req.user.role === 'doctor' ? { doctorId: req.user.userId } : {};

    if (status) {
      if (!ALLOWED_STATUSES.includes(String(status))) {
        return res.status(400).json({ message: `status must be one of: ${ALLOWED_STATUSES.join(', ')}.` });
      }
      filter.status = String(status);
    }

    const prescriptions = await populatePrescription(Prescription.find(filter).sort({ createdAt: -1 }));
    return res.status(200).json({ count: prescriptions.length, prescriptions });
  } catch (error) {
    return next(error);
  }
};

const getMyPrescriptions = async (req, res, next) => {
  try {
    const { status } = req.query;
    const filter = { customerId: req.user.userId, status: { $in: ['issued', 'dispensed'] } };

    if (status && ['issued', 'dispensed'].includes(String(status))) {
      filter.status = String(status);
    }

    const prescriptions = await populatePrescription(Prescription.find(filter).sort({ createdAt: -1 }));
    return res.status(200).json({ count: prescriptions.length, prescriptions });
  } catch (error) {
    return next(error);
  }
};

const canViewPrescription = (prescription, user) => {
  if (user.role === 'admin') return true;
  if (user.role === 'doctor') return String(prescription.doctorId._id || prescription.doctorId) === user.userId;
  if (user.role === 'customer') {
    return (
      String(prescription.customerId._id || prescription.customerId) === user.userId &&
      ['issued', 'dispensed'].includes(prescription.status)
    );
  }
  if (user.role === 'pharmacist') return ['issued', 'dispensed'].includes(prescription.status);
  return false;
};

const getPrescriptionById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid prescription ID.' });
    }

    const prescription = await populatePrescription(Prescription.findById(id));
    if (!prescription) {
      return res.status(404).json({ message: 'Prescription not found.' });
    }

    if (!canViewPrescription(prescription, req.user)) {
      return res.status(403).json({ message: 'Forbidden: you cannot access this prescription.' });
    }

    return res.status(200).json({ prescription });
  } catch (error) {
    return next(error);
  }
};

const updatePrescription = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid prescription ID.' });
    }

    const prescription = await Prescription.findById(id);
    if (!prescription) {
      return res.status(404).json({ message: 'Prescription not found.' });
    }
    if (req.user.role === 'doctor' && String(prescription.doctorId) !== req.user.userId) {
      return res.status(403).json({ message: 'Forbidden: you can only edit your own prescriptions.' });
    }
    if (prescription.status !== 'draft') {
      return res.status(400).json({ message: 'Only draft prescriptions can be modified.' });
    }

    const { diagnosis, consultationNotes, medicines, instructions } = req.body;
    if (diagnosis !== undefined) prescription.diagnosis = String(diagnosis).trim();
    if (consultationNotes !== undefined) prescription.consultationNotes = String(consultationNotes).trim();
    if (instructions !== undefined) prescription.instructions = String(instructions).trim();
    if (medicines !== undefined) {
      const medError = validateMedicines(medicines);
      if (medError) {
        return res.status(400).json({ message: medError });
      }
      prescription.medicines = medicines.map((m) => ({
        medicineId: m.medicineId || null,
        medicineName: String(m.medicineName).trim(),
        strength: String(m.strength || '').trim(),
        dosage: String(m.dosage).trim(),
        route: String(m.route || 'oral').trim(),
        frequency: String(m.frequency).trim(),
        duration: String(m.duration).trim(),
        quantity: Number(m.quantity),
        instructions: String(m.instructions || '').trim(),
      }));
    }

    await prescription.save();
    return res.status(200).json({ message: 'Draft prescription updated.', prescription });
  } catch (error) {
    return next(error);
  }
};

const issuePrescription = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid prescription ID.' });
    }

    const prescription = await Prescription.findById(id);
    if (!prescription) {
      return res.status(404).json({ message: 'Prescription not found.' });
    }
    if (req.user.role === 'doctor' && String(prescription.doctorId) !== req.user.userId) {
      return res.status(403).json({ message: 'Forbidden: you can only issue your own prescriptions.' });
    }
    if (prescription.status !== 'draft') {
      return res.status(409).json({ message: `Prescription is already "${prescription.status}".` });
    }

    prescription.status = 'issued';
    prescription.issuedAt = new Date();
    await prescription.save();

    return res.status(200).json({ message: 'Prescription approved and issued.', prescription });
  } catch (error) {
    return next(error);
  }
};

const deleteDraftPrescription = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid prescription ID.' });
    }

    const prescription = await Prescription.findById(id);
    if (!prescription) {
      return res.status(404).json({ message: 'Prescription not found.' });
    }
    if (req.user.role === 'doctor' && String(prescription.doctorId) !== req.user.userId) {
      return res.status(403).json({ message: 'Forbidden: you can only delete your own prescriptions.' });
    }
    if (prescription.status !== 'draft') {
      return res.status(400).json({ message: 'Issued or dispensed prescriptions cannot be deleted.' });
    }

    await prescription.deleteOne();
    return res.status(200).json({ message: 'Draft prescription deleted.' });
  } catch (error) {
    return next(error);
  }
};

// Modules 6 & 7: Generate prescription text file using Buffer + async fs, then stream with createReadStream + pipe.
const downloadPrescription = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid prescription ID.' });
    }

    const prescription = await populatePrescription(Prescription.findById(id));
    if (!prescription) {
      return res.status(404).json({ message: 'Prescription not found.' });
    }
    if (!canViewPrescription(prescription, req.user)) {
      return res.status(403).json({ message: 'Forbidden: you cannot download this prescription.' });
    }

    const lines = [
      '=== QUEUELESS DIGITAL PRESCRIPTION ===',
      `Prescription ID : ${prescription._id}`,
      `Status          : ${prescription.status.toUpperCase()}`,
      `Patient         : ${prescription.customerId.name} (PAT-${String(prescription.customerId._id).slice(-6).toUpperCase()})`,
      `Doctor          : ${prescription.doctorId.name}`,
      `Appointment     : ${prescription.appointmentId.appointmentDate} ${prescription.appointmentId.timeSlot} (Token #${prescription.appointmentId.tokenNumber})`,
      `Issued At       : ${prescription.issuedAt ? new Date(prescription.issuedAt).toISOString() : 'Draft'}`,
      '--------------------------------------',
      `Diagnosis       : ${prescription.diagnosis}`,
      `Notes           : ${prescription.consultationNotes || 'None'}`,
      '--------------------------------------',
      'Medicines:',
      ...prescription.medicines.map(
        (m, i) =>
          `  ${i + 1}. ${m.medicineName}${m.strength ? ` (${m.strength})` : ''} | ${m.dosage} | ${m.route} | ${m.frequency} | ${m.duration} | Qty: ${m.quantity}${m.instructions ? ` | ${m.instructions}` : ''}`
      ),
      '--------------------------------------',
      `Instructions    : ${prescription.instructions || 'Follow doctor advice.'}`,
      '======================================',
      '',
    ];

    await fsp.mkdir(PRESCRIPTION_DIR, { recursive: true });
    // Build safe server-controlled filename strictly from validated ObjectId.
    const safeFileName = `prescription-${String(prescription._id)}.txt`;
    const filePath = path.join(PRESCRIPTION_DIR, safeFileName);
    const buffer = Buffer.from(lines.join('\n'), 'utf8');
    await fsp.writeFile(filePath, buffer);

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);

    const readStream = fs.createReadStream(filePath, { encoding: 'utf8' });
    readStream.on('error', (err) => {
      if (!res.headersSent) next(err);
      else res.destroy(err);
    });
    readStream.pipe(res);
  } catch (error) {
    return next(error);
  }
};

const dispensePrescription = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid prescription ID.' });
    }

    const prescription = await Prescription.findById(id);
    if (!prescription) {
      return res.status(404).json({ message: 'Prescription not found.' });
    }
    if (prescription.status === 'dispensed') {
      return res.status(409).json({ message: 'Prescription has already been dispensed.' });
    }
    if (prescription.status !== 'issued') {
      return res.status(400).json({ message: 'Only issued prescriptions can be dispensed.' });
    }

    // Check stock availability first for all linked medicines to prevent negative stock.
    for (const item of prescription.medicines) {
      if (item.medicineId) {
        const med = await Medicine.findById(item.medicineId);
        if (!med) {
          return res.status(404).json({ message: `Medicine not found: ${item.medicineName}` });
        }
        if (med.stock < item.quantity) {
          return res.status(400).json({
            message: `Insufficient stock for ${med.name}. Available: ${med.stock}, Required: ${item.quantity}.`,
          });
        }
      }
    }

    // Decrement stock safely using conditional $gte filter.
    for (const item of prescription.medicines) {
      if (item.medicineId) {
        const updated = await Medicine.findOneAndUpdate(
          { _id: item.medicineId, stock: { $gte: item.quantity } },
          { $inc: { stock: -item.quantity } },
          { new: true }
        );
        if (!updated) {
          return res.status(409).json({ message: `Stock conflict while dispensing ${item.medicineName}.` });
        }
      }
    }

    prescription.status = 'dispensed';
    prescription.dispensedAt = new Date();
    prescription.dispensedBy = req.user.userId;
    await prescription.save();

    logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: 'PRESCRIPTION_DISPENSED',
      targetType: 'Prescription',
      targetId: prescription._id,
      details: `Dispensed ${prescription.medicines.length} medicine(s)`,
    });

    return res.status(200).json({
      message: 'Prescription medicines dispensed successfully.',
      prescription,
    });
  } catch (error) {
    return next(error);
  }
};

const getPharmacyPrescriptions = async (req, res, next) => {
  try {
    const { status } = req.query;
    const filter = { status: { $in: ['issued', 'dispensed'] } };

    if (status && ['issued', 'dispensed'].includes(String(status))) {
      filter.status = String(status);
    }

    const prescriptions = await populatePrescription(Prescription.find(filter).sort({ issuedAt: -1, createdAt: -1 }));
    return res.status(200).json({ count: prescriptions.length, prescriptions });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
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
};
