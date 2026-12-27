const mongoose = require('mongoose');

// Module 8: Mongoose schema for diagnostic lab test orders & results.
const labTestSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    testName: {
      type: String,
      required: true,
      trim: true,
    },
    department: {
      type: String,
      default: 'Pathology',
      trim: true,
    },
    price: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['ordered', 'sample-collected', 'completed', 'cancelled'],
      default: 'ordered',
    },
    resultSummary: {
      type: String,
      default: '',
      trim: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

labTestSchema.index({ customerId: 1, createdAt: -1 });

module.exports = mongoose.model('LabTest', labTestSchema);
