const DoctorLeave = require('../models/DoctorLeave');
const { logAuditEvent } = require('../config/sqlite');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_STATUSES = ['pending', 'approved', 'rejected'];
const REVIEW_STATUSES = ['approved', 'rejected'];

const requestLeave = async (req, res, next) => {
  try {
    const { leaveDate, reason } = req.body;

    if (!leaveDate || !reason) {
      return res.status(400).json({ message: 'leaveDate and reason are required.' });
    }

    const dateStr = String(leaveDate).trim();
    if (!DATE_REGEX.test(dateStr)) {
      return res.status(400).json({ message: 'leaveDate must be in YYYY-MM-DD format.' });
    }

    const leave = await DoctorLeave.create({
      doctorId: req.user.userId,
      leaveDate: dateStr,
      reason: String(reason).trim(),
      status: 'pending',
    });

    return res.status(201).json({
      message: 'Leave request submitted successfully.',
      leave,
    });
  } catch (error) {
    return next(error);
  }
};

const getMyLeaves = async (req, res, next) => {
  try {
    const leaves = await DoctorLeave.find({ doctorId: req.user.userId })
      .populate('reviewedBy', 'name')
      .sort({ leaveDate: -1 });

    return res.status(200).json({ count: leaves.length, leaves });
  } catch (error) {
    return next(error);
  }
};

const listLeaves = async (req, res, next) => {
  try {
    const { status, leaveDate } = req.query;
    const filter = {};

    if (status) {
      if (!ALLOWED_STATUSES.includes(String(status))) {
        return res.status(400).json({ message: `status must be one of: ${ALLOWED_STATUSES.join(', ')}.` });
      }
      filter.status = String(status);
    }

    if (leaveDate) {
      filter.leaveDate = String(leaveDate).trim();
    }

    const leaves = await DoctorLeave.find(filter)
      .populate('doctorId', 'name email phone')
      .populate('reviewedBy', 'name')
      .sort({ leaveDate: 1 });

    return res.status(200).json({ count: leaves.length, leaves });
  } catch (error) {
    return next(error);
  }
};

const reviewLeave = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status || !REVIEW_STATUSES.includes(String(status))) {
      return res.status(400).json({ message: `status must be one of: ${REVIEW_STATUSES.join(', ')}.` });
    }

    const leave = await DoctorLeave.findByIdAndUpdate(
      id,
      {
        status: String(status),
        reviewedBy: req.user.userId,
        reviewedAt: new Date(),
      },
      { new: true }
    )
      .populate('doctorId', 'name email')
      .populate('reviewedBy', 'name');

    if (!leave) {
      return res.status(404).json({ message: 'Leave request not found.' });
    }

    logAuditEvent({
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: `DOCTOR_LEAVE_${String(status).toUpperCase()}`,
      targetType: 'DoctorLeave',
      targetId: leave._id,
      details: `${leave.doctorId?.name || 'Doctor'} leave on ${leave.leaveDate} marked ${status}`,
    });

    return res.status(200).json({
      message: `Leave request ${status}.`,
      leave,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = { requestLeave, getMyLeaves, listLeaves, reviewLeave };
