require('dotenv').config();
const path = require('path');
const express = require('express');
const connectDB = require('./src/config/db');
const seedDefaultAdmin = require('./src/config/seedAdmin');
const { initSqlite } = require('./src/config/sqlite');
const securityHeadersMiddleware = require('./src/middleware/securityHeadersMiddleware');
const loggerMiddleware = require('./src/middleware/loggerMiddleware');
const errorMiddleware = require('./src/middleware/errorMiddleware');

const authRoutes = require('./src/routes/authRoutes');
const userRoutes = require('./src/routes/userRoutes');
const serviceRoutes = require('./src/routes/serviceRoutes');
const appointmentRoutes = require('./src/routes/appointmentRoutes');
const reportRoutes = require('./src/routes/reportRoutes');
const counterRoutes = require('./src/routes/counterRoutes');
const medicalRoutes = require('./src/routes/medicalRoutes');
const prescriptionRoutes = require('./src/routes/prescriptionRoutes');
const notificationRoutes = require('./src/routes/notificationRoutes');
const feedbackRoutes = require('./src/routes/feedbackRoutes');
const leaveRoutes = require('./src/routes/leaveRoutes');

const app = express();

// Global middleware
app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use(express.json());
app.use(loggerMiddleware);
app.use(express.static(path.join(__dirname, 'public')));

// Health check
app.get('/api/health', (req, res) => {
  res.status(200).json({ message: 'QueueLess API is running.' });
});

// Dedicated login page
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Modular API routes
app.use('/api/auth', authRoutes);
app.use('/api', userRoutes);
app.use('/api', serviceRoutes);
app.use('/api', appointmentRoutes);
app.use('/api', reportRoutes);
app.use('/api', counterRoutes);
app.use('/api', medicalRoutes);
app.use('/api', prescriptionRoutes);
app.use('/api', notificationRoutes);
app.use('/api', feedbackRoutes);
app.use('/api', leaveRoutes);

// 404 fallback for unknown routes
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found.' });
});

// Global error handler (must be registered last)
app.use(errorMiddleware);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  initSqlite();
  await connectDB();
  await seedDefaultAdmin();
  app.listen(PORT, () => {
    console.log(`QueueLess server listening on port ${PORT}`);
  });
};

if (require.main === module) {
  startServer();
}

module.exports = app;
