const mongoose = require('mongoose');

// Atomic per-doctor, per-date token counter to prevent duplicate token numbers under concurrent bookings.
const queueCounterSchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    appointmentDate: {
      type: String,
      required: true,
      trim: true,
    },
    seq: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

queueCounterSchema.index({ serviceId: 1, appointmentDate: 1 }, { unique: true });

module.exports = mongoose.model('QueueCounter', queueCounterSchema);
