const mongoose = require('mongoose');

const appointmentSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    assignedDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    appointmentDate: {
      type: String,
      required: true,
      trim: true,
    },
    timeSlot: {
      type: String,
      required: true,
      trim: true,
    },
    tokenNumber: {
      type: Number,
      required: true,
    },
    visitType: {
      type: String,
      enum: ['OP', 'IP'],
      default: 'OP',
    },
    status: {
      type: String,
      enum: ['waiting', 'serving', 'completed', 'cancelled', 'no-show'],
      default: 'waiting',
    },
    isCheckedIn: {
      type: Boolean,
      default: false,
    },
    checkInTime: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// Prevent duplicate tokens for the same doctor/clinic and date at the database level.
appointmentSchema.index({ serviceId: 1, appointmentDate: 1, tokenNumber: 1 }, { unique: true });
// Reserve each 10-minute time slot exclusively for one active patient booking (cancelled/no-show frees the slot).
appointmentSchema.index(
  { serviceId: 1, appointmentDate: 1, timeSlot: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['waiting', 'serving', 'completed'] } },
  }
);
// Prevent the same patient from holding duplicate active bookings with the same doctor on the same date.
appointmentSchema.index(
  { customerId: 1, serviceId: 1, appointmentDate: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['waiting', 'serving'] } },
  }
);
// Compound indexes for common query paths (customer history, doctor schedule, daily queue/analytics).
appointmentSchema.index({ customerId: 1, createdAt: -1 });
appointmentSchema.index({ assignedDoctorId: 1, appointmentDate: 1, tokenNumber: 1 });
appointmentSchema.index({ appointmentDate: 1, status: 1 });

module.exports = mongoose.model('Appointment', appointmentSchema);
