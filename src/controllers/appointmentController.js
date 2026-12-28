const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const User = require('../models/User');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const SLOT_DURATION_MINUTES = 10;

const generateTenMinSlots = () => {
  const slots = [];
  const ranges = [
    [9 * 60, 13 * 60],  // 09:00 AM – 12:50 PM
    [14 * 60, 17 * 60], // 02:00 PM – 04:50 PM
  ];
  for (const [start, end] of ranges) {
    for (let m = start; m < end; m += SLOT_DURATION_MINUTES) {
      const h24 = Math.floor(m / 60);
      const mins = String(m % 60).padStart(2, '0');
      const period = h24 >= 12 ? 'PM' : 'AM';
      const h12 = String(h24 % 12 || 12).padStart(2, '0');
      slots.push(`${h12}:${mins} ${period}`);
    }
  }
  return slots;
};

const TIME_SLOTS = generateTenMinSlots();
const ALLOWED_STATUSES = ['waiting', 'serving', 'completed', 'cancelled', 'no-show'];
const STAFF_ALLOWED_STATUSES = ['serving', 'completed', 'no-show'];
const ALLOWED_VISIT_TYPES = ['OP', 'IP'];
const ALLOWED_SORT_FIELDS = ['tokenNumber', 'appointmentDate', 'createdAt', 'status'];

// Academic case-study token allocation using countDocuments() + 1.
// Limitation: under simultaneous bookings, two requests can read the same count; the unique compound index
// on Appointment (serviceId, appointmentDate, tokenNumber) rejects duplicates with MongoDB error 11000.
const calculateNextToken = async (serviceId, appointmentDate) => {
  const existingCount = await Appointment.countDocuments({ serviceId, appointmentDate });
  return existingCount + 1;
};

// Helper: checks whether a doctor user owns or has been assigned an appointment.
const isDoctorAuthorizedForAppointment = async (appointment, doctorUserId) => {
  if (appointment.assignedDoctorId) {
    const assignedId = appointment.assignedDoctorId._id
      ? appointment.assignedDoctorId._id.toString()
      : appointment.assignedDoctorId.toString();
    return assignedId === doctorUserId;
  }
  const serviceId = appointment.serviceId?._id || appointment.serviceId;
  if (!serviceId) return false;
  const service = await Service.findById(serviceId).select('doctorId');
  return Boolean(service && service.doctorId && service.doctorId.toString() === doctorUserId);
};

const bookAppointment = async (req, res, next) => {
  try {
    const { serviceId, appointmentDate, timeSlot, visitType = 'OP' } = req.body;

    if (!serviceId || !appointmentDate || !timeSlot) {
      return res.status(400).json({ message: 'serviceId, appointmentDate, and timeSlot are required.' });
    }

    const normalizedVisitType = String(visitType).trim().toUpperCase();
    if (!ALLOWED_VISIT_TYPES.includes(normalizedVisitType)) {
      return res.status(400).json({ message: 'visitType must be either OP or IP.' });
    }

    if (!mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ message: 'Invalid serviceId.' });
    }

    if (!DATE_REGEX.test(String(appointmentDate).trim())) {
      return res.status(400).json({ message: 'appointmentDate must be in YYYY-MM-DD format.' });
    }

    const service = await Service.findOne({ _id: serviceId, isActive: true });
    if (!service) {
      return res.status(404).json({ message: 'Active service not found.' });
    }

    const dateStr = String(appointmentDate).trim();
    const slotStr = String(timeSlot).trim();

    if (!TIME_SLOTS.includes(slotStr)) {
      return res.status(400).json({ message: 'Please select a valid 10-minute OP time slot.' });
    }

    // Prevent the same patient from creating duplicate active bookings with the same doctor on the same date.
    const existingPatientBooking = await Appointment.findOne({
      customerId: req.user.userId,
      serviceId,
      appointmentDate: dateStr,
      status: { $in: ['waiting', 'serving'] },
    }).select('timeSlot tokenNumber').lean();

    if (existingPatientBooking) {
      return res.status(409).json({
        message: `Duplicate booking blocked: you already have an active OP (Token #${existingPatientBooking.tokenNumber} at ${existingPatientBooking.timeSlot}) with this doctor on ${dateStr}.`,
      });
    }

    // Reserve each 10-minute slot exclusively for one active patient booking.
    const existingBooking = await Appointment.findOne({
      serviceId,
      appointmentDate: dateStr,
      timeSlot: slotStr,
      status: { $in: ['waiting', 'serving', 'completed'] },
    }).select('_id').lean();

    if (existingBooking) {
      return res.status(409).json({
        message: `Slot ${slotStr} is already reserved for another patient. Please choose another 10-minute slot.`,
      });
    }

    const tokenNumber = await calculateNextToken(serviceId, dateStr);

    const appointment = await Appointment.create({
      customerId: req.user.userId,
      serviceId,
      assignedDoctorId: service.doctorId || null,
      appointmentDate: dateStr,
      timeSlot: slotStr,
      tokenNumber,
      visitType: normalizedVisitType,
      status: 'waiting',
    });

    // Return readable patientId derived from User ObjectId alongside appointment details.
    const obj = appointment.toObject();
    obj.patientId = `PAT-${String(req.user.userId).slice(-6).toUpperCase()}`;

    return res.status(201).json({
      message: 'Appointment booked successfully.',
      appointment: obj,
    });
  } catch (error) {
    return next(error);
  }
};

const getMyAppointments = async (req, res, next) => {
  try {
    const { status, visitType, order_by = 'createdAt', order = 'DESC', limit = 20, offset = 0 } = req.query;
    const filter = { customerId: req.user.userId };

    if (status) {
      if (!ALLOWED_STATUSES.includes(String(status))) {
        return res.status(400).json({ message: `status must be one of: ${ALLOWED_STATUSES.join(', ')}.` });
      }
      filter.status = String(status);
    }

    if (visitType && ALLOWED_VISIT_TYPES.includes(String(visitType).toUpperCase())) {
      filter.visitType = String(visitType).toUpperCase();
    }

    const sortField = ALLOWED_SORT_FIELDS.includes(order_by) ? order_by : 'createdAt';
    const sortDirection = String(order).toUpperCase() === 'ASC' ? 1 : -1;
    const parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 20, 100));
    const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);

    const [appointments, total] = await Promise.all([
      Appointment.find(filter)
        .populate('serviceId', 'serviceName department officeLocation estimatedTimeMinutes')
        .sort({ [sortField]: sortDirection })
        .skip(parsedOffset)
        .limit(parsedLimit)
        .lean(),
      Appointment.countDocuments(filter),
    ]);

    // Batch checked-in waiting token lookups into 1 query (eliminates N+1 DB calls).
    const waitingPairsMap = new Map();
    for (const appt of appointments) {
      if (appt.status === 'waiting' && appt.serviceId) {
        const key = `${appt.serviceId._id}|${appt.appointmentDate}`;
        if (!waitingPairsMap.has(key)) {
          waitingPairsMap.set(key, {
            serviceId: appt.serviceId._id,
            appointmentDate: appt.appointmentDate,
          });
        }
      }
    }

    const tokenBuckets = new Map();
    if (waitingPairsMap.size > 0) {
      const checkedInWaiting = await Appointment.find({
        status: 'waiting',
        isCheckedIn: true,
        $or: Array.from(waitingPairsMap.values()),
      })
        .select('serviceId appointmentDate tokenNumber')
        .lean();

      for (const row of checkedInWaiting) {
        const key = `${row.serviceId}|${row.appointmentDate}`;
        if (!tokenBuckets.has(key)) tokenBuckets.set(key, []);
        tokenBuckets.get(key).push(row.tokenNumber);
      }
    }

    const enrichedAppointments = appointments.map((obj) => {
      if (obj.status === 'waiting' && obj.serviceId) {
        const key = `${obj.serviceId._id}|${obj.appointmentDate}`;
        const bucket = tokenBuckets.get(key) || [];
        let waitingAhead = 0;
        for (const t of bucket) {
          if (t < obj.tokenNumber) waitingAhead += 1;
        }
        return {
          ...obj,
          waitingAhead,
          estimatedWaitMinutes: waitingAhead * (obj.serviceId.estimatedTimeMinutes || 0),
        };
      }
      return { ...obj, waitingAhead: 0, estimatedWaitMinutes: 0 };
    });

    return res.status(200).json({ total, count: enrichedAppointments.length, appointments: enrichedAppointments });
  } catch (error) {
    return next(error);
  }
};

const getAppointmentById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid appointment ID.' });
    }

    const appointment = await Appointment.findById(id)
      .populate('customerId', 'name email phone')
      .populate('serviceId', 'serviceName department officeLocation estimatedTimeMinutes')
      .populate('assignedDoctorId', 'name email');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }

    if (
      req.user.role === 'customer' &&
      appointment.customerId._id.toString() !== req.user.userId
    ) {
      return res.status(403).json({ message: 'Forbidden: you can only view your own appointments.' });
    }

    if (req.user.role === 'doctor') {
      const allowed = await isDoctorAuthorizedForAppointment(appointment, req.user.userId);
      if (!allowed) {
        return res.status(403).json({ message: 'Forbidden: this appointment is not assigned to you.' });
      }
    }

    return res.status(200).json({ appointment });
  } catch (error) {
    return next(error);
  }
};

const cancelAppointment = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid appointment ID.' });
    }

    const appointment = await Appointment.findById(id);
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }

    if (appointment.customerId.toString() !== req.user.userId) {
      return res.status(403).json({ message: 'Forbidden: you can only cancel your own appointments.' });
    }

    if (appointment.status !== 'waiting') {
      return res.status(400).json({ message: 'Only waiting appointments can be cancelled.' });
    }

    appointment.status = 'cancelled';
    await appointment.save();

    return res.status(200).json({
      message: 'Appointment cancelled successfully.',
      appointment,
    });
  } catch (error) {
    return next(error);
  }
};

const getStaffQueue = async (req, res, next) => {
  try {
    const { serviceId, appointmentDate, status, visitType, order = 'ASC', limit = 50, offset = 0 } = req.query;
    const filter = {};

    if (serviceId) {
      if (!mongoose.Types.ObjectId.isValid(serviceId)) {
        return res.status(400).json({ message: 'Invalid serviceId.' });
      }
      filter.serviceId = serviceId;
    }

    if (appointmentDate) {
      filter.appointmentDate = String(appointmentDate).trim();
    }

    if (status) {
      if (!ALLOWED_STATUSES.includes(String(status))) {
        return res.status(400).json({ message: `status must be one of: ${ALLOWED_STATUSES.join(', ')}.` });
      }
      filter.status = String(status);
    }

    if (visitType && ALLOWED_VISIT_TYPES.includes(String(visitType).toUpperCase())) {
      filter.visitType = String(visitType).toUpperCase();
    }

    const sortDirection = String(order).toUpperCase() === 'DESC' ? -1 : 1;
    const parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 50, 100));
    const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);

    const matchFilter = { ...filter };
    if (matchFilter.serviceId) {
      matchFilter.serviceId = new mongoose.Types.ObjectId(matchFilter.serviceId);
    }

    const [queue, summaryAgg] = await Promise.all([
      Appointment.find(filter)
        .populate('customerId', 'name email phone')
        .populate('serviceId', 'serviceName department officeLocation estimatedTimeMinutes doctorId')
        .populate('assignedDoctorId', 'name email isAvailableNow nextAvailableAt')
        .sort({ tokenNumber: sortDirection })
        .skip(parsedOffset)
        .limit(parsedLimit)
        .lean(),
      Appointment.aggregate([
        { $match: matchFilter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const summary = { total: 0, waiting: 0, serving: 0, completed: 0, cancelled: 0, noShow: 0 };
    for (const row of summaryAgg) {
      summary.total += row.count;
      if (row._id === 'waiting') summary.waiting = row.count;
      else if (row._id === 'serving') summary.serving = row.count;
      else if (row._id === 'completed') summary.completed = row.count;
      else if (row._id === 'cancelled') summary.cancelled = row.count;
      else if (row._id === 'no-show') summary.noShow = row.count;
    }

    return res.status(200).json({ total: summary.total, count: queue.length, summary, queue });
  } catch (error) {
    return next(error);
  }
};

const callNextToken = async (req, res, next) => {
  try {
    const { serviceId, appointmentDate } = req.body;

    if (!serviceId || !appointmentDate) {
      return res.status(400).json({ message: 'serviceId and appointmentDate are required.' });
    }

    if (!mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ message: 'Invalid serviceId.' });
    }

    // Atomic findOneAndUpdate ensures only eligible checked-in waiting patients are called and prevents double-assignment.
    const nextAppointment = await Appointment.findOneAndUpdate(
      {
        serviceId,
        appointmentDate: String(appointmentDate).trim(),
        status: 'waiting',
        isCheckedIn: true,
      },
      { $set: { status: 'serving' } },
      { sort: { tokenNumber: 1 }, new: true }
    );

    if (!nextAppointment) {
      return res.status(404).json({ message: 'No checked-in waiting appointments found for this doctor and date.' });
    }

    return res.status(200).json({
      message: `Now serving token #${nextAppointment.tokenNumber}.`,
      appointment: nextAppointment,
    });
  } catch (error) {
    return next(error);
  }
};

const updateAppointmentStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid appointment ID.' });
    }

    if (!status || !STAFF_ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        message: `status must be one of: ${STAFF_ALLOWED_STATUSES.join(', ')}.`,
      });
    }

    const appointment = await Appointment.findById(id);
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }

    if (req.user.role === 'doctor') {
      const allowed = await isDoctorAuthorizedForAppointment(appointment, req.user.userId);
      if (!allowed) {
        return res.status(403).json({ message: 'Forbidden: this appointment is not assigned to you.' });
      }
    }

    appointment.status = status;
    await appointment.save();

    return res.status(200).json({
      message: 'Appointment status updated successfully.',
      appointment,
    });
  } catch (error) {
    return next(error);
  }
};

const getAvailableSlots = async (req, res, next) => {
  try {
    const { serviceId, appointmentDate } = req.query;

    if (!serviceId || !appointmentDate) {
      return res.status(400).json({ message: 'serviceId and appointmentDate are required.' });
    }
    if (!mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ message: 'Invalid serviceId.' });
    }
    const dateStr = String(appointmentDate).trim();
    if (!DATE_REGEX.test(dateStr)) {
      return res.status(400).json({ message: 'appointmentDate must be in YYYY-MM-DD format.' });
    }

    const appointments = await Appointment.find({
      serviceId,
      appointmentDate: dateStr,
      status: { $nin: ['cancelled', 'no-show'] },
    }).select('timeSlot');

    const counts = {};
    for (const appt of appointments) {
      counts[appt.timeSlot] = (counts[appt.timeSlot] || 0) + 1;
    }

    const slots = TIME_SLOTS.map((timeSlot) => ({
      timeSlot,
      booked: counts[timeSlot] || 0,
      available: (counts[timeSlot] || 0) === 0,
    }));

    return res.status(200).json({
      serviceId,
      appointmentDate: dateStr,
      totalSlots: slots.length,
      availableCount: slots.filter((s) => s.available).length,
      slots,
    });
  } catch (error) {
    return next(error);
  }
};

const bookSpotAppointment = async (req, res, next) => {
  try {
    const { customerId, serviceId, appointmentDate, timeSlot, visitType = 'OP' } = req.body;

    if (!customerId || !serviceId || !appointmentDate || !timeSlot) {
      return res.status(400).json({ message: 'customerId, serviceId, appointmentDate, and timeSlot are required.' });
    }
    if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ message: 'Invalid customerId or serviceId.' });
    }

    const normalizedVisitType = String(visitType).trim().toUpperCase();
    if (!ALLOWED_VISIT_TYPES.includes(normalizedVisitType)) {
      return res.status(400).json({ message: 'visitType must be either OP or IP.' });
    }

    const dateStr = String(appointmentDate).trim();
    if (!DATE_REGEX.test(dateStr)) {
      return res.status(400).json({ message: 'appointmentDate must be in YYYY-MM-DD format.' });
    }

    const [customer, service] = await Promise.all([
      User.findOne({ _id: customerId, isActive: true }),
      Service.findOne({ _id: serviceId, isActive: true }),
    ]);

    if (!customer) {
      return res.status(404).json({ message: 'Active customer not found.' });
    }
    if (!service) {
      return res.status(404).json({ message: 'Active doctor/OP clinic not found.' });
    }

    const slotStr = String(timeSlot).trim();
    if (!TIME_SLOTS.includes(slotStr)) {
      return res.status(400).json({ message: 'Please select a valid 10-minute OP time slot.' });
    }

    const existingPatientBooking = await Appointment.findOne({
      customerId,
      serviceId,
      appointmentDate: dateStr,
      status: { $in: ['waiting', 'serving'] },
    }).select('timeSlot tokenNumber').lean();

    if (existingPatientBooking) {
      return res.status(409).json({
        message: `Duplicate booking blocked: this patient already has an active OP (Token #${existingPatientBooking.tokenNumber} at ${existingPatientBooking.timeSlot}) with this doctor on ${dateStr}.`,
      });
    }

    const existingBooking = await Appointment.findOne({
      serviceId,
      appointmentDate: dateStr,
      timeSlot: slotStr,
      status: { $in: ['waiting', 'serving', 'completed'] },
    }).select('_id').lean();

    if (existingBooking) {
      return res.status(409).json({
        message: `Slot ${slotStr} is already reserved for another patient. Please choose another 10-minute slot.`,
      });
    }

    const tokenNumber = await calculateNextToken(serviceId, dateStr);

    const appointment = await Appointment.create({
      customerId,
      serviceId,
      assignedDoctorId: service.doctorId || null,
      appointmentDate: dateStr,
      timeSlot: slotStr,
      tokenNumber,
      visitType: normalizedVisitType,
      status: 'waiting',
    });

    return res.status(201).json({
      message: `Spot appointment booked! Token #${appointment.tokenNumber}.`,
      appointment,
    });
  } catch (error) {
    return next(error);
  }
};

const getAppointmentPass = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid appointment ID.' });
    }

    const appointment = await Appointment.findById(id)
      .populate('customerId', 'name email phone')
      .populate('serviceId', 'serviceName department officeLocation estimatedTimeMinutes')
      .populate('assignedDoctorId', 'name email');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }

    if (
      req.user.role === 'customer' &&
      appointment.customerId._id.toString() !== req.user.userId
    ) {
      return res.status(403).json({ message: 'Forbidden: you can only view your own appointment pass.' });
    }

    if (req.user.role === 'doctor') {
      const allowed = await isDoctorAuthorizedForAppointment(appointment, req.user.userId);
      if (!allowed) {
        return res.status(403).json({ message: 'Forbidden: this appointment is not assigned to you.' });
      }
    }

    return res.status(200).json({
      pass: {
        appointmentId: appointment._id,
        patientId: `PAT-${String(appointment.customerId._id).slice(-6).toUpperCase()}`,
        patientName: appointment.customerId.name,
        doctorName: appointment.serviceId.serviceName,
        department: appointment.serviceId.department,
        consultationRoom: appointment.serviceId.officeLocation,
        appointmentDate: appointment.appointmentDate,
        appointmentTime: appointment.timeSlot,
        tokenNumber: appointment.tokenNumber,
        visitType: appointment.visitType || 'OP',
        status: appointment.status,
        isCheckedIn: Boolean(appointment.isCheckedIn),
        checkInTime: appointment.checkInTime || null,
      },
    });
  } catch (error) {
    return next(error);
  }
};

const checkInAppointment = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid appointment ID.' });
    }

    const appointment = await Appointment.findById(id)
      .populate('customerId', 'name phone')
      .populate('serviceId', 'serviceName department officeLocation');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }

    if (['cancelled', 'completed', 'no-show'].includes(appointment.status)) {
      return res.status(400).json({ message: `Cannot check in an appointment with status "${appointment.status}".` });
    }

    if (appointment.isCheckedIn) {
      return res.status(409).json({ message: 'Patient is already checked in for this appointment.' });
    }

    appointment.isCheckedIn = true;
    appointment.checkInTime = new Date();
    await appointment.save();

    return res.status(200).json({
      message: `Check-in successful for token #${appointment.tokenNumber}.`,
      appointment,
    });
  } catch (error) {
    return next(error);
  }
};

const getDoctorAppointments = async (req, res, next) => {
  try {
    const { appointmentDate, status } = req.query;
    const filter = {};

    if (req.user.role === 'doctor') {
      const assignedServices = await Service.find({ doctorId: req.user.userId }).select('_id');
      const serviceIds = assignedServices.map((s) => s._id);
      const orConditions = [
        { assignedDoctorId: req.user.userId },
        { status: 'waiting' },
      ];
      if (serviceIds.length) {
        orConditions.push({ assignedDoctorId: null, serviceId: { $in: serviceIds } });
      }
      filter.$or = orConditions;
    }

    if (appointmentDate) {
      filter.appointmentDate = String(appointmentDate).trim();
    }

    if (status) {
      if (!ALLOWED_STATUSES.includes(String(status))) {
        return res.status(400).json({ message: `status must be one of: ${ALLOWED_STATUSES.join(', ')}.` });
      }
      filter.status = String(status);
    }

    const appointments = await Appointment.find(filter)
      .populate('customerId', 'name email phone')
      .populate('serviceId', 'serviceName department officeLocation estimatedTimeMinutes')
      .populate('assignedDoctorId', 'name email')
      .sort({ appointmentDate: 1, tokenNumber: 1 })
      .lean();

    return res.status(200).json({ count: appointments.length, appointments });
  } catch (error) {
    return next(error);
  }
};

const assignAppointmentDoctor = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { doctorId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid appointment ID.' });
    }

    let resolvedDoctorId = null;
    if (doctorId) {
      if (!mongoose.Types.ObjectId.isValid(doctorId)) {
        return res.status(400).json({ message: 'Invalid doctorId.' });
      }
      const doctor = await User.findOne({ _id: doctorId, role: 'doctor', isActive: true });
      if (!doctor) {
        return res.status(404).json({ message: 'Active doctor not found.' });
      }
      resolvedDoctorId = doctor._id;
    }

    const appointment = await Appointment.findByIdAndUpdate(
      id,
      { assignedDoctorId: resolvedDoctorId },
      { new: true }
    )
      .populate('customerId', 'name email phone')
      .populate('serviceId', 'serviceName department officeLocation estimatedTimeMinutes')
      .populate('assignedDoctorId', 'name email isAvailableNow nextAvailableAt');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }

    return res.status(200).json({
      message: appointment.assignedDoctorId
        ? `Appointment assigned to ${appointment.assignedDoctorId.name}.`
        : 'Appointment unassigned from doctor.',
      appointment,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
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
};
