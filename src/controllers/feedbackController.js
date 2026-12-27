const mongoose = require('mongoose');
const Feedback = require('../models/Feedback');
const Appointment = require('../models/Appointment');

const submitFeedback = async (req, res, next) => {
  try {
    const { appointmentId, rating, comment = '' } = req.body;

    if (!appointmentId || rating === undefined) {
      return res.status(400).json({ message: 'appointmentId and rating are required.' });
    }
    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({ message: 'Invalid appointmentId.' });
    }

    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ message: 'rating must be an integer between 1 and 5.' });
    }

    const appointment = await Appointment.findById(appointmentId).populate('serviceId', 'doctorId');
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found.' });
    }
    if (String(appointment.customerId) !== req.user.userId) {
      return res.status(403).json({ message: 'Forbidden: you can only rate your own appointments.' });
    }
    if (appointment.status !== 'completed') {
      return res.status(400).json({ message: 'Feedback can only be submitted for completed appointments.' });
    }

    const doctorId = appointment.assignedDoctorId || (appointment.serviceId && appointment.serviceId.doctorId) || null;

    const feedback = await Feedback.create({
      customerId: req.user.userId,
      appointmentId: appointment._id,
      doctorId,
      rating: numericRating,
      comment: String(comment).trim(),
    });

    return res.status(201).json({ message: 'Feedback submitted successfully.', feedback });
  } catch (error) {
    return next(error);
  }
};

const getMyFeedback = async (req, res, next) => {
  try {
    const feedbacks = await Feedback.find({ customerId: req.user.userId })
      .populate('doctorId', 'name')
      .populate('appointmentId', 'appointmentDate timeSlot tokenNumber')
      .sort({ createdAt: -1 });

    return res.status(200).json({ count: feedbacks.length, feedbacks });
  } catch (error) {
    return next(error);
  }
};

const getDoctorFeedback = async (req, res, next) => {
  try {
    const filter = req.user.role === 'doctor' ? { doctorId: req.user.userId } : {};
    if (req.user.role !== 'doctor' && req.query.doctorId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.doctorId)) {
        return res.status(400).json({ message: 'Invalid doctorId.' });
      }
      filter.doctorId = req.query.doctorId;
    }

    const feedbacks = await Feedback.find(filter)
      .populate('customerId', 'name')
      .populate('doctorId', 'name')
      .populate('appointmentId', 'appointmentDate timeSlot tokenNumber')
      .sort({ createdAt: -1 });

    const averageRating = feedbacks.length
      ? Number((feedbacks.reduce((sum, f) => sum + f.rating, 0) / feedbacks.length).toFixed(2))
      : 0;

    return res.status(200).json({ count: feedbacks.length, averageRating, feedbacks });
  } catch (error) {
    return next(error);
  }
};

module.exports = { submitFeedback, getMyFeedback, getDoctorFeedback };
