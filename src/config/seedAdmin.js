const bcrypt = require('bcryptjs');
const User = require('../models/User');

// Ensures one admin account always exists (safe & idempotent for local dev and Render deploys).
const seedDefaultAdmin = async () => {
  const email = (process.env.ADMIN_EMAIL || 'admin@queueless.demo').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || 'DemoPass@123';
  const name = (process.env.ADMIN_NAME || 'QueueLess Admin').trim();
  const phone = (process.env.ADMIN_PHONE || '9999999999').trim();

  const existing = await User.findOne({ email });
  if (existing) {
    if (existing.role !== 'admin' || !existing.isActive) {
      existing.role = 'admin';
      existing.isActive = true;
      await existing.save();
    }
    return;
  }

  const passwordHash = await bcrypt.hash(String(password), 10);
  await User.create({
    name,
    email,
    phone,
    passwordHash,
    role: 'admin',
    isActive: true,
  });

  console.log(`Default admin account ready: ${email}`);
};

module.exports = seedDefaultAdmin;
