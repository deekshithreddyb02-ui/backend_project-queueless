const fs = require('fs');
const { Transform } = require('stream');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Medicine = require('../models/Medicine');
const Prescription = require('../models/Prescription');
const { getLogFilePath } = require('../utils/fileLogger');
const { getAuditLogs } = require('../config/sqlite');

const escapeCsvField = (value) => {
  const str = value === undefined || value === null ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
};

// Module 7: Streamed CSV export using Mongoose Readable cursor + Transform stream + piping.
const exportAppointmentsCsv = async (req, res, next) => {
  try {
    const { serviceId, appointmentDate, status, visitType } = req.query;
    const filter = {};

    if (serviceId) {
      if (!mongoose.Types.ObjectId.isValid(serviceId)) {
        return res.status(400).json({ message: 'Invalid serviceId.' });
      }
      filter.serviceId = serviceId;
    }

    if (appointmentDate) {
      filter.appointmentDate = String(appointmentDate).trim();
    }

    if (status) {
      filter.status = status;
    }

    if (visitType && ['OP', 'IP'].includes(String(visitType).toUpperCase())) {
      filter.visitType = String(visitType).toUpperCase();
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="appointments.csv"');

    // Write CSV header row first.
    res.write('tokenNumber,visitType,appointmentDate,timeSlot,status,serviceName,department,customerName,customerEmail\n');

    const cursorStream = Appointment.find(filter)
      .populate('customerId', 'name email')
      .populate('serviceId', 'serviceName department')
      .sort({ appointmentDate: 1, tokenNumber: 1 })
      .cursor();

    const csvTransform = new Transform({
      objectMode: true,
      transform(doc, _encoding, callback) {
        try {
          const row = [
            doc.tokenNumber,
            doc.visitType || 'OP',
            doc.appointmentDate,
            doc.timeSlot,
            doc.status,
            doc.serviceId ? doc.serviceId.serviceName : '',
            doc.serviceId ? doc.serviceId.department : '',
            doc.customerId ? doc.customerId.name : '',
            doc.customerId ? doc.customerId.email : '',
          ]
            .map(escapeCsvField)
            .join(',');

          callback(null, `${row}\n`);
        } catch (err) {
          callback(err);
        }
      },
    });

    const handleStreamError = (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        console.error(`[STREAM ERROR] ${err.message}`);
        res.destroy(err);
      }
    };

    cursorStream.on('error', handleStreamError);
    csvTransform.on('error', handleStreamError);

    cursorStream.pipe(csvTransform).pipe(res);
  } catch (error) {
    return next(error);
  }
};

// Module 6 & 7: Stream log file contents to admin using fs.createReadStream + piping.
const streamLogs = (req, res, next) => {
  const { type } = req.params;
  const filePath = getLogFilePath(type);

  if (!filePath) {
    return res.status(400).json({ message: 'Invalid log type. Use "requests" or "errors".' });
  }

  fs.access(filePath, fs.constants.R_OK, (accessErr) => {
    if (accessErr) {
      return res.status(404).json({ message: `Log file "${type}" not found yet.` });
    }

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    const readStream = fs.createReadStream(filePath, { encoding: 'utf8' });

    readStream.on('error', (err) => {
      if (!res.headersSent) {
        next(err);
      } else {
        console.error(`[LOG STREAM ERROR] ${err.message}`);
        res.destroy(err);
      }
    });

    readStream.pipe(res);
  });
};

// Module 2: Return SQLite audit log records (admin only).
const listAuditLogs = (req, res, next) => {
  try {
    const { action = '', limit = 50 } = req.query;
    const logs = getAuditLogs({ action: String(action).trim(), limit });
    return res.status(200).json({ count: logs.length, logs });
  } catch (error) {
    return next(error);
  }
};

// Module 9: Admin analytics summary using MongoDB aggregation pipelines (minimal data transfer).
const getAdminAnalytics = async (req, res, next) => {
  try {
    const dateStr = req.query.date
      ? String(req.query.date).trim()
      : new Date().toISOString().slice(0, 10);

    const [apptAgg, doctorAgg, rxAgg, lowStockMedicines] = await Promise.all([
      Appointment.aggregate([
        { $match: { appointmentDate: dateStr } },
        {
          $group: {
            _id: { status: '$status', visitType: { $ifNull: ['$visitType', 'OP'] } },
            count: { $sum: 1 },
          },
        },
      ]),
      User.aggregate([
        { $match: { role: 'doctor', isActive: true } },
        {
          $group: {
            _id: { $cond: ['$isAvailableNow', 'available', 'unavailable'] },
            count: { $sum: 1 },
          },
        },
      ]),
      Prescription.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Medicine.find({ stock: { $lte: 10 } })
        .select('name category stock price')
        .sort({ stock: 1 })
        .limit(10)
        .lean(),
    ]);

    const appointmentStats = {
      date: dateStr,
      total: 0,
      waiting: 0,
      serving: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0,
      opCount: 0,
      ipCount: 0,
    };

    for (const row of apptAgg) {
      const c = row.count;
      appointmentStats.total += c;
      if (row._id.status === 'waiting') appointmentStats.waiting += c;
      else if (row._id.status === 'serving') appointmentStats.serving += c;
      else if (row._id.status === 'completed') appointmentStats.completed += c;
      else if (row._id.status === 'cancelled') appointmentStats.cancelled += c;
      else if (row._id.status === 'no-show') appointmentStats.noShow += c;

      if (row._id.visitType === 'IP') appointmentStats.ipCount += c;
      else appointmentStats.opCount += c;
    }

    const doctors = { total: 0, availableNow: 0, unavailable: 0 };
    for (const row of doctorAgg) {
      doctors.total += row.count;
      if (row._id === 'available') doctors.availableNow = row.count;
      else doctors.unavailable = row.count;
    }

    const prescriptions = { draft: 0, issued: 0, dispensed: 0 };
    for (const row of rxAgg) {
      if (row._id === 'draft') prescriptions.draft = row.count;
      else if (row._id === 'issued') prescriptions.issued = row.count;
      else if (row._id === 'dispensed') prescriptions.dispensed = row.count;
    }

    return res.status(200).json({
      appointments: appointmentStats,
      doctors,
      prescriptions,
      lowStockMedicines,
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = { exportAppointmentsCsv, streamLogs, listAuditLogs, getAdminAnalytics };
