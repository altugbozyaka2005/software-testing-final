'use strict';

/**
 * Central configuration. Every value can be overridden with an environment
 * variable so tests and CI can run the same code with different settings.
 */
function readInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isNaN(n) ? fallback : n;
}

const config = {
  port: readInt('PORT', 3000),
  // ':memory:' gives a fresh database every start (used by tests).
  dbFile: process.env.DB_FILE || 'wardrx.db',
  logLevel: process.env.LOG_LEVEL || 'info',

  auth: {
    // Session ends after this many minutes without activity.
    sessionIdleMinutes: readInt('SESSION_IDLE_MINUTES', 30),
    // Consecutive failed logins before the account is locked.
    maxFailedLogins: readInt('MAX_FAILED_LOGINS', 5),
    lockoutMinutes: readInt('LOCKOUT_MINUTES', 15),
  },

  // When true, a broken runtime invariant throws instead of only being logged.
  strictInvariants: process.env.STRICT_INVARIANTS === '1',

  // Which variant of the "administer dose" confirmation the UI shows by default
  // (used for A/B usability experiments, see docs/ACCEPTANCE_AND_USABILITY.md).
  defaultUiVariant: process.env.UI_VARIANT === 'B' ? 'B' : 'A',
};

module.exports = config;
