const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Service = require('../models/Service');

// Non-destructive startup bootstrap:
// 1. Never modifies, promotes, reactivates, or resets passwords for existing users.
// 2. Bootstraps the first admin ONLY when ADMIN_EMAIL & ADMIN_PASSWORD are explicitly set and no admin exists.
// 3. Seeds demo accounts/sample services ONLY when SEED_DEMO_DATA=true (and DEMO_PASSWORD is set for demo users).
const seedDefaultAdmin = async () => {
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const adminName = (process.env.ADMIN_NAME || 'QueueLess Admin').trim();
  const adminPhone = (process.env.ADMIN_PHONE || '0000000000').trim();

  if (adminEmail && adminPassword) {
    const [adminCount, existingByEmail] = await Promise.all([
      User.countDocuments({ role: 'admin' }),
      User.findOne({ email: adminEmail }).select('_id').lean(),
    ]);

    if (adminCount === 0 && !existingByEmail) {
      const passwordHash = await bcrypt.hash(String(adminPassword), 10);
      await User.create({
        name: adminName,
        email: adminEmail,
        phone: adminPhone,
        passwordHash,
        role: 'admin',
        isActive: true,
        isAvailableNow: false,
      });
      console.log(`Bootstrapped initial admin account: ${adminEmail}`);
    }
  }

  if (process.env.SEED_DEMO_DATA !== 'true') {
    return;
  }

  const demoPassword = process.env.DEMO_PASSWORD || '';
  if (demoPassword) {
    const demoAccounts = [
      {
        name: 'Dr. Ananya Rao',
        email: 'doctor@queueless.demo',
        phone: '9876500002',
        role: 'doctor',
        isAvailableNow: true,
      },
      {
        name: 'Demo Patient',
        email: 'patient@queueless.demo',
        phone: '9876500001',
        role: 'customer',
        isAvailableNow: false,
      },
    ];

    let demoPasswordHash = null;
    for (const acc of demoAccounts) {
      const existing = await User.findOne({ email: acc.email }).select('_id').lean();
      if (!existing) {
        if (!demoPasswordHash) {
          demoPasswordHash = await bcrypt.hash(String(demoPassword), 10);
        }
        await User.create({
          name: acc.name,
          email: acc.email,
          phone: acc.phone,
          passwordHash: demoPasswordHash,
          role: acc.role,
          isActive: true,
          isAvailableNow: acc.isAvailableNow,
        });
        console.log(`Seeded opt-in demo ${acc.role} account: ${acc.email}`);
      }
    }
  }

  const serviceCount = await Service.countDocuments();
  if (serviceCount === 0) {
    const doctorUser = await User.findOne({ email: 'doctor@queueless.demo', role: 'doctor' })
      .select('_id')
      .lean();
    await Service.insertMany([
      {
        serviceName: 'Dr. Ananya Rao — General OP',
        department: 'General Medicine',
        officeLocation: 'OP Block, Room 101',
        description: 'MBBS, MD — General consultations, fever, BP & follow-ups',
        estimatedTimeMinutes: 10,
        doctorId: doctorUser ? doctorUser._id : null,
        isActive: true,
      },
      {
        serviceName: 'Dr. Vikram Reddy — Cardiology OP',
        department: 'Cardiology',
        officeLocation: 'OP Block, Room 204',
        description: 'MBBS, DM (Cardiology) — ECG review & heart care',
        estimatedTimeMinutes: 15,
        doctorId: null,
        isActive: true,
      },
    ]);
    console.log('Seeded opt-in sample Doctor / OP clinics.');
  }
};

module.exports = seedDefaultAdmin;
