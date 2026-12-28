const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
    },
    role: {
      type: String,
      enum: ['customer', 'doctor', 'admin'],
      default: 'customer',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isAvailableNow: {
      type: Boolean,
      default: false,
    },
    nextAvailableAt: {
      type: String,
      default: '',
      trim: true,
    },
    availabilityNote: {
      type: String,
      default: '',
      trim: true,
    },
    availabilitySchedule: {
      type: [
        new mongoose.Schema(
          {
            date: { type: String, required: true, trim: true },
            fromTime: { type: String, required: true, trim: true },
            toTime: { type: String, required: true, trim: true },
            status: { type: String, enum: ['available', 'unavailable'], default: 'unavailable' },
            note: { type: String, default: '', trim: true },
          },
          { _id: true }
        ),
      ],
      default: [],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
