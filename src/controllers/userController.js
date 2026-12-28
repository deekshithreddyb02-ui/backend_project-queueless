const mongoose = require('mongoose');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const Notification = require('../models/Notification');

const ALLOWED_ROLES = ['customer', 'doctor', 'admin'];
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.userId).select('-passwordHash');
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }
    return res.status(200).json({ user });
  } catch (error) {
    return next(error);
  }
};

const updateMe = async (req, res, next) => {
  try {
    const { name, phone } = req.body;
    const updates = {};

    if (name !== undefined) {
      const trimmedName = String(name).trim();
      if (!trimmedName) {
        return res.status(400).json({ message: 'name cannot be empty.' });
      }
      updates.name = trimmedName;
    }

    if (phone !== undefined) {
      const trimmedPhone = String(phone).trim();
      if (!trimmedPhone) {
        return res.status(400).json({ message: 'phone cannot be empty.' });
      }
      updates.phone = trimmedPhone;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'Provide at least name or phone to update.' });
    }

    const user = await User.findByIdAndUpdate(
      req.user.userId,
      updates,
      { new: true, runValidators: true }
    ).select('-passwordHash');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    return res.status(200).json({
      message: 'Profile updated successfully.',
      user,
    });
  } catch (error) {
    return next(error);
  }
};

const listUsers = async (req, res, next) => {
  try {
    const { role, search_q, limit = 20, offset = 0 } = req.query;
    const filter = {};

    if (role) {
      if (!ALLOWED_ROLES.includes(String(role))) {
        return res.status(400).json({ message: `role must be one of: ${ALLOWED_ROLES.join(', ')}.` });
      }
      filter.role = String(role);
    }

    if (search_q) {
      const regex = new RegExp(escapeRegex(search_q), 'i');
      filter.$or = [{ name: regex }, { email: regex }];
    }

    const parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 20, 100));
    const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);

    const [users, total] = await Promise.all([
      User.find(filter)
        .select('-passwordHash')
        .sort({ createdAt: -1 })
        .skip(parsedOffset)
        .limit(parsedLimit)
        .lean(),
      User.countDocuments(filter),
    ]);

    return res.status(200).json({ total, count: users.length, users });
  } catch (error) {
    return next(error);
  }
};

const deactivateUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }

    const user = await User.findByIdAndUpdate(
      id,
      { isActive: false },
      { new: true }
    ).select('-passwordHash');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    return res.status(200).json({
      message: 'User account deactivated successfully.',
      user,
    });
  } catch (error) {
    return next(error);
  }
};

const updateUserRole = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }
    if (!role || !ALLOWED_ROLES.includes(String(role))) {
      return res.status(400).json({ message: `role must be one of: ${ALLOWED_ROLES.join(', ')}.` });
    }

    const user = await User.findByIdAndUpdate(
      id,
      { role: String(role) },
      { new: true, runValidators: true }
    ).select('-passwordHash');

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    return res.status(200).json({ message: 'User role updated successfully.', user });
  } catch (error) {
    return next(error);
  }
};

const getDoctorsAvailability = async (req, res, next) => {
  try {
    const filter = { role: 'doctor', isActive: true };
    if (req.user.role === 'doctor') {
      filter._id = req.user.userId;
    }
    const doctors = await User.find(filter)
      .select('name email phone isAvailableNow nextAvailableAt availabilityNote availabilitySchedule')
      .sort({ name: 1 })
      .lean();

    return res.status(200).json({ count: doctors.length, doctors });
  } catch (error) {
    return next(error);
  }
};

const updateDoctorAvailability = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid doctor ID.' });
    }

    if (req.user.role === 'doctor' && req.user.userId !== id) {
      return res.status(403).json({ message: 'Forbidden: you can only update your own availability.' });
    }

    const { isAvailableNow, nextAvailableAt, availabilityNote } = req.body;
    const updates = {};

    if (typeof isAvailableNow === 'boolean') {
      updates.isAvailableNow = isAvailableNow;
    }
    if (nextAvailableAt !== undefined) {
      updates.nextAvailableAt = String(nextAvailableAt).trim();
    }
    if (availabilityNote !== undefined) {
      updates.availabilityNote = String(availabilityNote).trim();
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'Provide isAvailableNow, nextAvailableAt, or availabilityNote.' });
    }

    const doctor = await User.findOneAndUpdate(
      { _id: id, role: 'doctor', isActive: true },
      updates,
      { new: true, runValidators: true }
    ).select('name email phone isAvailableNow nextAvailableAt availabilityNote');

    if (!doctor) {
      return res.status(404).json({ message: 'Active doctor not found.' });
    }

    // If doctor is marked unavailable, automatically cancel their waiting OP appointments.
    let cancelledCount = 0;
    if (updates.isAvailableNow === false) {
      const doctorServices = await Service.find({ doctorId: doctor._id }).select('_id').lean();
      const serviceIds = doctorServices.map((s) => s._id);
      const cancelFilter = {
        status: 'waiting',
        $or: [{ assignedDoctorId: doctor._id }],
      };
      if (serviceIds.length) {
        cancelFilter.$or.push({ assignedDoctorId: null, serviceId: { $in: serviceIds } });
      }

      const waitingAppts = await Appointment.find(cancelFilter)
        .select('_id customerId tokenNumber appointmentDate timeSlot')
        .lean();

      if (waitingAppts.length) {
        const apptIds = waitingAppts.map((a) => a._id);
        const result = await Appointment.updateMany(
          { _id: { $in: apptIds } },
          { $set: { status: 'cancelled' } }
        );
        cancelledCount = result.modifiedCount || 0;

        const returnMsg = doctor.nextAvailableAt
          ? ` Next available: ${doctor.nextAvailableAt}.`
          : '';
        await Notification.insertMany(
          waitingAppts.map((a) => ({
            userId: a.customerId,
            title: 'OP Appointment Cancelled',
            message: `Your OP (Token #${a.tokenNumber} on ${a.appointmentDate} ${a.timeSlot}) was cancelled because ${doctor.name} is unavailable.${returnMsg}`,
            type: 'appointment',
            relatedId: String(a._id),
          }))
        );
      }
    }

    const msg = doctor.isAvailableNow
      ? `Dr. ${doctor.name} is now marked Available.`
      : cancelledCount > 0
        ? `Dr. ${doctor.name} marked unavailable. ${cancelledCount} waiting OP appointment(s) automatically cancelled.`
        : `Dr. ${doctor.name} availability updated.`;

    return res.status(200).json({
      message: msg,
      cancelledAppointmentsCount: cancelledCount,
      doctor,
    });
  } catch (error) {
    return next(error);
  }
};

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_24_REGEX = /^\d{2}:\d{2}$/;

const slotTo24Hour = (slotStr) => {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(String(slotStr || '').trim());
  if (!match) return null;
  let hours = parseInt(match[1], 10);
  const mins = match[2];
  const period = match[3].toUpperCase();
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return `${String(hours).padStart(2, '0')}:${mins}`;
};

const upsertDoctorSchedule = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid doctor ID.' });
    }
    if (req.user.role === 'doctor' && req.user.userId !== id) {
      return res.status(403).json({ message: 'Forbidden: you can only update your own schedule.' });
    }

    const { date, fromTime, toTime, status = 'unavailable', note = '' } = req.body;
    const dateStr = String(date || '').trim();
    const fromStr = String(fromTime || '').trim();
    const toStr = String(toTime || '').trim();
    const statusStr = String(status || '').trim().toLowerCase();

    if (!DATE_REGEX.test(dateStr)) {
      return res.status(400).json({ message: 'date must be in YYYY-MM-DD format.' });
    }
    if (!TIME_24_REGEX.test(fromStr) || !TIME_24_REGEX.test(toStr)) {
      return res.status(400).json({ message: 'fromTime and toTime must be in HH:MM format.' });
    }
    if (fromStr >= toStr) {
      return res.status(400).json({ message: 'toTime must be later than fromTime.' });
    }
    if (!['available', 'unavailable'].includes(statusStr)) {
      return res.status(400).json({ message: 'status must be either available or unavailable.' });
    }

    const doctor = await User.findOne({ _id: id, role: 'doctor', isActive: true });
    if (!doctor) {
      return res.status(404).json({ message: 'Active doctor not found.' });
    }

    const schedule = doctor.availabilitySchedule || [];
    const existingIdx = schedule.findIndex(
      (e) => e.date === dateStr && e.fromTime === fromStr && e.toTime === toStr
    );
    const entryData = {
      date: dateStr,
      fromTime: fromStr,
      toTime: toStr,
      status: statusStr,
      note: String(note || '').trim(),
    };
    if (existingIdx >= 0) {
      schedule[existingIdx].status = entryData.status;
      schedule[existingIdx].note = entryData.note;
    } else {
      schedule.push(entryData);
    }
    schedule.sort((a, b) => (a.date === b.date ? a.fromTime.localeCompare(b.fromTime) : a.date.localeCompare(b.date)));
    doctor.availabilitySchedule = schedule;

    // If this window covers the current local date & time, sync live status immediately.
    const now = new Date();
    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (dateStr === todayLocal && fromStr <= nowHHMM && nowHHMM <= toStr) {
      doctor.isAvailableNow = statusStr === 'available';
      if (statusStr === 'unavailable') {
        doctor.nextAvailableAt = toStr;
      }
      if (note && String(note).trim()) {
        doctor.availabilityNote = String(note).trim();
      }
    }

    await doctor.save();

    // Auto-cancel waiting appointments overlapping an unavailable date/time window.
    let cancelledCount = 0;
    if (statusStr === 'unavailable') {
      const doctorServices = await Service.find({ doctorId: doctor._id }).select('_id').lean();
      const serviceIds = doctorServices.map((s) => s._id);
      const cancelFilter = {
        status: 'waiting',
        appointmentDate: dateStr,
        $or: [{ assignedDoctorId: doctor._id }],
      };
      if (serviceIds.length) {
        cancelFilter.$or.push({ assignedDoctorId: null, serviceId: { $in: serviceIds } });
      }

      const candidates = await Appointment.find(cancelFilter)
        .select('_id customerId tokenNumber appointmentDate timeSlot')
        .lean();

      const overlapping = candidates.filter((a) => {
        const t24 = slotTo24Hour(a.timeSlot);
        return t24 && t24 >= fromStr && t24 <= toStr;
      });

      if (overlapping.length) {
        const result = await Appointment.updateMany(
          { _id: { $in: overlapping.map((a) => a._id) } },
          { $set: { status: 'cancelled' } }
        );
        cancelledCount = result.modifiedCount || 0;
        await Notification.insertMany(
          overlapping.map((a) => ({
            userId: a.customerId,
            title: 'OP Appointment Cancelled',
            message: `Your OP (Token #${a.tokenNumber} on ${a.appointmentDate} ${a.timeSlot}) was cancelled because ${doctor.name} is unavailable (${fromStr}–${toStr}).`,
            type: 'appointment',
            relatedId: String(a._id),
          }))
        );
      }
    }

    const message =
      statusStr === 'unavailable' && cancelledCount > 0
        ? `Schedule updated (${dateStr} ${fromStr}–${toStr} unavailable). ${cancelledCount} waiting OP(s) cancelled.`
        : `Schedule updated: ${dateStr} ${fromStr}–${toStr} marked ${statusStr}.`;

    return res.status(200).json({
      message,
      cancelledAppointmentsCount: cancelledCount,
      availabilitySchedule: doctor.availabilitySchedule,
      doctor: {
        _id: doctor._id,
        isAvailableNow: doctor.isAvailableNow,
        nextAvailableAt: doctor.nextAvailableAt,
        availabilityNote: doctor.availabilityNote,
        availabilitySchedule: doctor.availabilitySchedule,
      },
    });
  } catch (error) {
    return next(error);
  }
};

const deleteDoctorSchedule = async (req, res, next) => {
  try {
    const { id, entryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(entryId)) {
      return res.status(400).json({ message: 'Invalid doctor or schedule entry ID.' });
    }
    if (req.user.role === 'doctor' && req.user.userId !== id) {
      return res.status(403).json({ message: 'Forbidden: you can only update your own schedule.' });
    }

    const doctor = await User.findOneAndUpdate(
      { _id: id, role: 'doctor', isActive: true },
      { $pull: { availabilitySchedule: { _id: entryId } } },
      { new: true }
    ).select('availabilitySchedule');

    if (!doctor) {
      return res.status(404).json({ message: 'Active doctor not found.' });
    }

    return res.status(200).json({
      message: 'Schedule entry removed.',
      availabilitySchedule: doctor.availabilitySchedule,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getMe,
  updateMe,
  listUsers,
  deactivateUser,
  updateUserRole,
  getDoctorsAvailability,
  updateDoctorAvailability,
  upsertDoctorSchedule,
  deleteDoctorSchedule,
};
