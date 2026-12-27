const mongoose = require('mongoose');
const Medicine = require('../models/Medicine');

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const listMedicines = async (req, res, next) => {
  try {
    const { search_q, category, inStock, limit = 50, offset = 0 } = req.query;
    const filter = { isActive: true };

    if (category) {
      filter.category = new RegExp(`^${escapeRegex(category)}$`, 'i');
    }

    if (search_q) {
      const regex = new RegExp(escapeRegex(search_q), 'i');
      filter.$or = [{ name: regex }, { description: regex }, { dosage: regex }];
    }

    if (String(inStock).toLowerCase() === 'true') {
      filter.stock = { $gt: 0 };
    }

    const parsedLimit = Math.max(1, Math.min(parseInt(limit, 10) || 50, 100));
    const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);

    const [medicines, total] = await Promise.all([
      Medicine.find(filter).sort({ name: 1 }).skip(parsedOffset).limit(parsedLimit),
      Medicine.countDocuments(filter),
    ]);

    return res.status(200).json({ total, count: medicines.length, medicines });
  } catch (error) {
    return next(error);
  }
};

const createMedicine = async (req, res, next) => {
  try {
    const { name, category, dosage, price, stock, description = '' } = req.body;
    if (!name || !category || !dosage || price === undefined || stock === undefined) {
      return res.status(400).json({ message: 'name, category, dosage, price, and stock are required.' });
    }

    const parsedPrice = Number(price);
    const parsedStock = Number(stock);
    if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
      return res.status(400).json({ message: 'price must be a non-negative number.' });
    }
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      return res.status(400).json({ message: 'stock must be a non-negative integer.' });
    }

    const existing = await Medicine.findOne({ name: String(name).trim() });
    if (existing) {
      return res.status(409).json({ message: 'A medicine with this name already exists.' });
    }

    const medicine = await Medicine.create({
      name: String(name).trim(),
      category: String(category).trim(),
      dosage: String(dosage).trim(),
      price: parsedPrice,
      stock: parsedStock,
      description: String(description).trim(),
    });

    return res.status(201).json({ message: 'Medicine added successfully.', medicine });
  } catch (error) {
    return next(error);
  }
};

const updateMedicine = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid medicine ID.' });
    }

    const { name, category, dosage, price, stock, description, isActive } = req.body;
    const updates = {};

    if (name !== undefined) updates.name = String(name).trim();
    if (category !== undefined) updates.category = String(category).trim();
    if (dosage !== undefined) updates.dosage = String(dosage).trim();
    if (description !== undefined) updates.description = String(description).trim();
    if (typeof isActive === 'boolean') updates.isActive = isActive;

    if (price !== undefined) {
      const parsedPrice = Number(price);
      if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
        return res.status(400).json({ message: 'price must be a non-negative number.' });
      }
      updates.price = parsedPrice;
    }

    if (stock !== undefined) {
      const parsedStock = Number(stock);
      if (!Number.isInteger(parsedStock) || parsedStock < 0) {
        return res.status(400).json({ message: 'stock must be a non-negative integer.' });
      }
      updates.stock = parsedStock;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No valid fields provided for update.' });
    }

    const medicine = await Medicine.findByIdAndUpdate(id, updates, { new: true, runValidators: true });
    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found.' });
    }

    return res.status(200).json({ message: 'Medicine updated successfully.', medicine });
  } catch (error) {
    return next(error);
  }
};

const deleteMedicine = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid medicine ID.' });
    }

    const medicine = await Medicine.findByIdAndDelete(id);
    if (!medicine) {
      return res.status(404).json({ message: 'Medicine not found.' });
    }

    return res.status(200).json({ message: 'Medicine deleted successfully.' });
  } catch (error) {
    return next(error);
  }
};

module.exports = { listMedicines, createMedicine, updateMedicine, deleteMedicine };
