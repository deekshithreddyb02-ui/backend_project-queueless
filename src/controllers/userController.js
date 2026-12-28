const mongoose = require('mongoose');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Service = require('../models/Service');
const Notification = require('../models/Notification');
const { logAuditEvent } = require('../config/sqlite');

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

    logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: 'USER_ROLE_UPDATED',
      targetType: 'User',
      targetId: user._id,
      details: `${user.name} role changed to ${user.role}`,
    });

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
      .select('name email phone isAvailableNow nextAvailableAt availabilityNote')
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

    logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: 'DOCTOR_AVAILABILITY_UPDATED',
      targetType: 'User',
      targetId: doctor._id,
      details: `${doctor.name} available=${doctor.isAvailableNow}${doctor.nextAvailableAt ? ` next=${doctor.nextAvailableAt}` : ''}${cancelledCount ? ` autoCancelled=${cancelledCount}` : ''}`,
    });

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

module.exports = {
  getMe,
  updateMe,
  listUsers,
  deactivateUser,
  updateUserRole,
  getDoctorsAvailability,
  updateDoctorAvailability,
};
