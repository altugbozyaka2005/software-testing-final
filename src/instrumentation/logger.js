'use strict';

/**
 * Minimal structured (JSON-lines) logger.
 *
 * Instrumentation purpose: every log line is machine-readable, carries a
 * timestamp, level and (when inside an HTTP request) a requestId, so a test
 * or a human can trace one request across components.
 *
 * Tests create a logger with `createLogger({ level: 'silent', capture: true })`
 * and then inspect `logger.records` to assert that something was logged.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function createLogger({ level = 'info', capture = false, sink = process.stdout } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;
  const records = [];

  function write(lvl, msg, fields = {}) {
    const record = { ts: new Date().toISOString(), level: lvl, msg, ...fields };
    if (capture) records.push(record);
    if (LEVELS[lvl] >= threshold) sink.write(JSON.stringify(record) + '\n');
  }

  function child(extraFields) {
    const parent = api;
    return {
      ...parent,
      debug: (m, f) => parent.debug(m, { ...extraFields, ...f }),
      info: (m, f) => parent.info(m, { ...extraFields, ...f }),
      warn: (m, f) => parent.warn(m, { ...extraFields, ...f }),
      error: (m, f) => parent.error(m, { ...extraFields, ...f }),
    };
  }

  const api = {
    records,
    debug: (m, f) => write('debug', m, f),
    info: (m, f) => write('info', m, f),
    warn: (m, f) => write('warn', m, f),
    error: (m, f) => write('error', m, f),
    child,
  };
  return api;
}

module.exports = { createLogger, LEVELS };
