const { logRequest } = require('../utils/fileLogger');

const SENSITIVE_QUERY_KEYS = ['token', 'password', 'secret', 'qr', 'code', 'pass'];

const sanitizeQuery = (query) => {
  const safe = {};
  for (const [key, value] of Object.entries(query || {})) {
    safe[key] = SENSITIVE_QUERY_KEYS.some((k) => key.toLowerCase().includes(k))
      ? '[REDACTED]'
      : value;
  }
  return safe;
};

const loggerMiddleware = (req, res, next) => {
  const timestamp = new Date().toISOString();
  const entry = `[${timestamp}] ${req.method} ${req.path} query=${JSON.stringify(sanitizeQuery(req.query))}`;
  console.log(entry);
  logRequest(entry);
  next();
};

module.exports = loggerMiddleware;
