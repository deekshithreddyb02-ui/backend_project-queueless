const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');
const REQUEST_LOG_FILE = path.join(LOG_DIR, 'requests.log');
const ERROR_LOG_FILE = path.join(LOG_DIR, 'errors.log');

// Ensure the logs directory exists (Module 6: synchronous directory check on startup).
const ensureLogDir = () => {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
};

// Append a formatted log entry asynchronously using a Buffer (Module 6: fs + Buffer + async error handling).
const appendLog = (filePath, message) => {
  ensureLogDir();
  const buffer = Buffer.from(`${message}\n`, 'utf8');

  fs.appendFile(filePath, buffer, (err) => {
    if (err) {
      console.error(`[LOG WRITE ERROR] ${err.message}`);
    }
  });
};

const logRequest = (message) => appendLog(REQUEST_LOG_FILE, message);
const logError = (message) => appendLog(ERROR_LOG_FILE, message);

const getLogFilePath = (type) => {
  if (type === 'requests') return REQUEST_LOG_FILE;
  if (type === 'errors') return ERROR_LOG_FILE;
  return null;
};

module.exports = {
  LOG_DIR,
  REQUEST_LOG_FILE,
  ERROR_LOG_FILE,
  ensureLogDir,
  logRequest,
  logError,
  getLogFilePath,
};
