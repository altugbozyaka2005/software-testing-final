'use strict';

/**
 * Database access using Node's built-in SQLite (node:sqlite, no native build).
 *
 * SECURITY: every query uses `?` placeholders (prepared statements). User
 * input is never concatenated into SQL, which is what prevents SQL injection
 * (requirement SEC-5). That claim is something your tests should check!
 */

const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  full_name     TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('DOCTOR','PHARMACIST','NURSE','ADMIN')),
  password_hash TEXT NOT NULL,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until  TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS drugs (
  code               TEXT PRIMARY KEY,
  name               TEXT NOT NULL,
  adult_dose_mg      REAL NOT NULL,
  mg_per_kg          REAL NOT NULL,
  max_single_dose_mg REAL NOT NULL,
  max_daily_mg       REAL NOT NULL,
  min_interval_hours INTEGER NOT NULL,
  dose_increment_mg  REAL NOT NULL,
  renal_policy       TEXT NOT NULL CHECK (renal_policy IN ('none','reduce','avoid')),
  allergy_class      TEXT,
  min_age_years      INTEGER NOT NULL DEFAULT 0,
  controlled         INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS patients (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  date_of_birth  TEXT NOT NULL,
  weight_kg      REAL NOT NULL,
  egfr           REAL,
  allergies_json TEXT NOT NULL DEFAULT '[]',
  ward           TEXT NOT NULL DEFAULT 'Ward 1',
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS prescriptions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id      INTEGER NOT NULL REFERENCES patients(id),
  drug_code       TEXT NOT NULL REFERENCES drugs(code),
  dose_mg         REAL NOT NULL,
  frequency_hours INTEGER NOT NULL,
  total_doses     INTEGER,
  state           TEXT NOT NULL,
  prescriber_id   INTEGER NOT NULL REFERENCES users(id),
  verifier_id     INTEGER REFERENCES users(id),
  override_reason TEXT,
  warnings_json   TEXT NOT NULL DEFAULT '[]',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS administrations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  prescription_id INTEGER NOT NULL REFERENCES prescriptions(id),
  patient_id      INTEGER NOT NULL REFERENCES patients(id),
  drug_code       TEXT NOT NULL,
  dose_mg         REAL NOT NULL,
  nurse_id        INTEGER NOT NULL REFERENCES users(id),
  witness_id      INTEGER REFERENCES users(id),
  administered_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  ts             TEXT NOT NULL,
  actor_id       INTEGER,
  actor_username TEXT,
  action         TEXT NOT NULL,
  entity         TEXT,
  entity_id      TEXT,
  outcome        TEXT NOT NULL,
  details_json   TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS ux_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          TEXT NOT NULL,
  user_id     INTEGER,
  variant     TEXT NOT NULL,
  task        TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  success     INTEGER NOT NULL,
  error_count INTEGER NOT NULL DEFAULT 0,
  steps_json  TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_admin_patient_drug ON administrations (patient_id, drug_code, administered_at);
CREATE INDEX IF NOT EXISTS idx_presc_patient ON prescriptions (patient_id);
`;

function openDatabase(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Brings database files created by older versions up to the current schema. */
function migrate(db) {
  const uxColumns = db.prepare('PRAGMA table_info(ux_events)').all().map((c) => c.name);
  if (!uxColumns.includes('steps_json')) {
    db.exec("ALTER TABLE ux_events ADD COLUMN steps_json TEXT NOT NULL DEFAULT '[]'");
  }
}

/** Runs fn inside a transaction; rolls back if it throws. */
function transaction(db, fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { openDatabase, transaction, SCHEMA };
