const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Service = require('../models/Service');

// Ensures Admin and Demo accounts (Patient, Doctor, Admin) always exist on local & Render deploys.
const seedDefaultAdmin = async () => {
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@queueless.demo').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'DemoPass@123';
  const adminName = (process.env.ADMIN_NAME || 'QueueLess Admin').trim();
  const adminPhone = (process.env.ADMIN_PHONE || '9999999999').trim();

  const demoPasswordHash = await bcrypt.hash('DemoPass@123', 10);

  const accounts = [
    {
      name: adminName,
      email: adminEmail,
      phone: adminPhone,
      passwordHash: await bcrypt.hash(String(adminPassword), 10),
      role: 'admin',
      isAvailableNow: false,
      resetPassword: false,
    },
    {
      name: 'Dr. Ananya Rao',
      email: 'doctor@queueless.demo',
      phone: '9876500002',
      passwordHash: demoPasswordHash,
      role: 'doctor',
      isAvailableNow: true,
      resetPassword: true,
    },
    {
      name: 'Demo Patient',
      email: 'patient@queueless.demo',
      phone: '9876500001',
      passwordHash: demoPasswordHash,
      role: 'customer',
      isAvailableNow: false,
      resetPassword: true,
    },
  ];

  for (const acc of accounts) {
    const existing = await User.findOne({ email: acc.email });
    if (!existing) {
      await User.create({
        name: acc.name,
        email: acc.email,
        phone: acc.phone,
        passwordHash: acc.passwordHash,
        role: acc.role,
        isActive: true,
        isAvailableNow: acc.isAvailableNow,
      });
      console.log(`Seeded ${acc.role} account: ${acc.email}`);
    } else {
      let dirty = false;
      if (existing.role !== acc.role) {
        existing.role = acc.role;
        dirty = true;
      }
      if (!existing.isActive) {
        existing.isActive = true;
        dirty = true;
      }
      if (acc.resetPassword) {
        const matches = await bcrypt.compare('DemoPass@123', existing.passwordHash);
        if (!matches) {
          existing.passwordHash = acc.passwordHash;
          dirty = true;
        }
      }
      if (dirty) {
        await existing.save();
        console.log(`Synced ${acc.role} account: ${acc.email}`);
      }
    }
  }

  // Ensure default Doctor / OP clinics exist if the database has no services yet.
  const serviceCount = await Service.countDocuments();
  if (serviceCount === 0) {
    const doctorUser = await User.findOne({ email: 'doctor@queueless.demo' }).select('_id');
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
    console.log('Seeded default Doctor / OP clinics.');
  }
};

module.exports = seedDefaultAdmin;
