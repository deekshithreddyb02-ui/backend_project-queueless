const mongoose = require('mongoose');

// Module 8: Mongoose schema for doctor leave requests (helps staff & admin plan availability).
const doctorLeaveSchema = new mongoose.Schema(
  {
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    leaveDate: {
      type: String,
      required: true,
      trim: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

doctorLeaveSchema.index({ doctorId: 1, leaveDate: 1 }, { unique: true });

module.exports = mongoose.model('DoctorLeave', doctorLeaveSchema);
