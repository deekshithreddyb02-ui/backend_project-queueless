const { logError } = require('../utils/fileLogger');

const errorMiddleware = (err, req, res, next) => {
  const timestamp = new Date().toISOString();
  const entry = `[${timestamp}] [ERROR] ${req.method} ${req.originalUrl} - ${err.message}`;
  console.error(entry);
  logError(entry);

  if (err.name === 'CastError') {
    return res.status(400).json({ message: 'Invalid ID format.' });
  }

  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    return res.status(409).json({ message: `Duplicate value for ${field}.` });
  }

  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message });
  }

  const statusCode = err.statusCode || 500;
  return res.status(statusCode).json({
    message: err.message || 'Internal server error.',
  });
};

module.exports = errorMiddleware;
