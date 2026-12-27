const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'queueless.db');

let db = null;

const getDb = () => {
  if (!db) {
    throw new Error('SQLite database is not initialized.');
  }
  return db;
};

// Module 2: Initialize SQLite database, enable foreign keys, and create relational schema with constraints.
const initSqlite = () => {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      building TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS counters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      counter_code TEXT NOT NULL UNIQUE,
      department_id INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  console.log(`SQLite connected: ${DB_PATH}`);
  return db;
};

// Parameterized query helpers (Module 2: SQL query writing & parameterized queries).
const run = (sql, params = []) => getDb().prepare(sql).run(...params);
const get = (sql, params = []) => getDb().prepare(sql).get(...params);
const all = (sql, params = []) => getDb().prepare(sql).all(...params);

const logAuditEvent = ({ actorId = null, actorRole = null, action, targetType, targetId = null, details = '' }) => {
  try {
    if (!db || !action || !targetType) return;
    run(
      'INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, details) VALUES (?, ?, ?, ?, ?, ?)',
      [actorId ? String(actorId) : null, actorRole ? String(actorRole) : null, String(action), String(targetType), targetId ? String(targetId) : null, String(details)]
    );
  } catch (err) {
    console.error(`[AUDIT LOG ERROR] ${err.message}`);
  }
};

const getAuditLogs = ({ action = '', limit = 50 } = {}) => {
  const safeLimit = Math.max(1, Math.min(parseInt(limit, 10) || 50, 200));
  if (action) {
    return all(
      'SELECT * FROM audit_logs WHERE action = ? ORDER BY id DESC LIMIT ?',
      [String(action), safeLimit]
    );
  }
  return all('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?', [safeLimit]);
};

module.exports = { DB_PATH, initSqlite, run, get, all, logAuditEvent, getAuditLogs };
