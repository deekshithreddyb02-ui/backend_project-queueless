const mongoose = require('mongoose');
const Service = require('../models/Service');

const ALLOWED_SORT_FIELDS = ['serviceName', 'department', 'estimatedTimeMinutes', 'createdAt'];
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getServices = async (req, res, next) => {
  try {
    const { search_q, department, order_by = 'serviceName', order = 'ASC', limit = 20, offset = 0 } = req.query;
    const filter = { isActive: true };

    if (department) {
      filter.department = new RegExp(`^${escapeRegex(department)}$`, 'i');
    }

    if (search_q) {
      const regex = new RegExp(escapeRegex(search_q), 'i');
      filter.$or = [{ serviceName: regex }, { description: regex }];
    }

    const sortField = ALLOWED_SORT_FIELDS.includes(order_by) ? order_by : 'serviceName';
    const sortDirection = String(order).toUpperCase() === 'DESC' ? -1 : 1;
    const parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 20, 100));
    const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);

    const [services, total] = await Promise.all([
      Service.find(filter)
        .populate('doctorId', 'name email')
        .sort({ [sortField]: sortDirection })
        .skip(parsedOffset)
        .limit(parsedLimit)
        .lean(),
      Service.countDocuments(filter),
    ]);

    return res.status(200).json({ total, count: services.length, services });
  } catch (error) {
    return next(error);
  }
};

const getServiceById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid service ID.' });
    }

    const service = await Service.findById(id);
    if (!service) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    return res.status(200).json({ service });
  } catch (error) {
    return next(error);
  }
};

const createService = async (req, res, next) => {
  try {
    const { serviceName, department, officeLocation, description, estimatedTimeMinutes, doctorId } = req.body;

    if (!serviceName || !department || !officeLocation || !description || estimatedTimeMinutes === undefined) {
      return res.status(400).json({
        message: 'serviceName, department, officeLocation, description, and estimatedTimeMinutes are required.',
      });
    }

    const minutes = Number(estimatedTimeMinutes);
    if (Number.isNaN(minutes) || minutes < 1) {
      return res.status(400).json({ message: 'estimatedTimeMinutes must be a positive number.' });
    }

    const existing = await Service.findOne({ serviceName: String(serviceName).trim() });
    if (existing) {
      return res.status(409).json({ message: 'A service with this name already exists.' });
    }

    if (doctorId && !mongoose.Types.ObjectId.isValid(doctorId)) {
      return res.status(400).json({ message: 'Invalid doctorId.' });
    }

    const service = await Service.create({
      serviceName: String(serviceName).trim(),
      department: String(department).trim(),
      officeLocation: String(officeLocation).trim(),
      description: String(description).trim(),
      estimatedTimeMinutes: minutes,
      doctorId: doctorId || null,
    });

    return res.status(201).json({
      message: 'Service created successfully.',
      service,
    });
  } catch (error) {
    return next(error);
  }
};

const updateService = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid service ID.' });
    }

    const { serviceName, department, officeLocation, description, estimatedTimeMinutes, isActive, doctorId } = req.body;
    const updates = {};

    if (serviceName !== undefined) updates.serviceName = String(serviceName).trim();
    if (department !== undefined) updates.department = String(department).trim();
    if (officeLocation !== undefined) updates.officeLocation = String(officeLocation).trim();
    if (description !== undefined) updates.description = String(description).trim();
    if (typeof isActive === 'boolean') updates.isActive = isActive;
    if (doctorId !== undefined) {
      if (doctorId && !mongoose.Types.ObjectId.isValid(doctorId)) {
        return res.status(400).json({ message: 'Invalid doctorId.' });
      }
      updates.doctorId = doctorId || null;
    }

    if (estimatedTimeMinutes !== undefined) {
      const minutes = Number(estimatedTimeMinutes);
      if (Number.isNaN(minutes) || minutes < 1) {
        return res.status(400).json({ message: 'estimatedTimeMinutes must be a positive number.' });
      }
      updates.estimatedTimeMinutes = minutes;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No valid fields provided for update.' });
    }

    const service = await Service.findByIdAndUpdate(id, updates, { new: true, runValidators: true });
    if (!service) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    return res.status(200).json({
      message: 'Service updated successfully.',
      service,
    });
  } catch (error) {
    return next(error);
  }
};

const deleteService = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid service ID.' });
    }

    const service = await Service.findByIdAndDelete(id);
    if (!service) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    return res.status(200).json({ message: 'Service deleted successfully.' });
  } catch (error) {
    return next(error);
  }
};

module.exports = { getServices, getServiceById, createService, updateService, deleteService };
