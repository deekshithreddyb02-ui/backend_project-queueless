const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const safeUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  isActive: user.isActive,
});

const register = async (req, res, next) => {
  try {
    const { name, email, phone, password } = req.body;

    if (!name || !email || !phone || !password) {
      return res.status(400).json({ message: 'name, email, phone, and password are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }

    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);

    // Public registration always assigns the customer role to prevent self-escalation.
    const user = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      phone: String(phone).trim(),
      passwordHash,
      role: 'customer',
    });

    return res.status(201).json({
      message: 'Customer registered successfully.',
      user: safeUser(user),
    });
  } catch (error) {
    return next(error);
  }
};

const ROLE_ALIASES = {
  patient: 'customer',
  customer: 'customer',
  staff: 'staff',
  receptionist: 'staff',
  doctor: 'doctor',
  medical: 'pharmacist',
  pharmacist: 'pharmacist',
  admin: 'admin',
};

const ROLE_REDIRECTS = {
  customer: '/?role=patient',
  staff: '/?role=staff',
  doctor: '/?role=doctor',
  pharmacist: '/?role=medical',
  admin: '/?role=admin',
};

const login = async (req, res, next) => {
  try {
    const { email, password, expectedRole } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'email and password are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail, isActive: true });

    if (!user) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(String(password), user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    // Optional single-module role portal enforcement (backward-compatible when expectedRole is omitted).
    if (expectedRole) {
      const normalizedRole = ROLE_ALIASES[String(expectedRole).trim().toLowerCase()];
      if (!normalizedRole) {
        return res.status(400).json({ message: 'Invalid expectedRole provided.' });
      }
      if (user.role !== normalizedRole) {
        return res.status(403).json({
          message: `Access denied for this portal. This account has role "${user.role}".`,
        });
      }
    }

    const token = jwt.sign(
      { userId: user._id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '1d' }
    );

    return res.status(200).json({
      message: 'Login successful.',
      token,
      user: safeUser(user),
      redirectTo: ROLE_REDIRECTS[user.role] || '/',
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = { register, login };
