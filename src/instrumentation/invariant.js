'use strict';

/**
 * Runtime invariant checks ("assertions in production code").
 *
 * An invariant is something that must ALWAYS be true if the code is correct,
 * e.g. "after recording an administration, the 24h total never exceeds the
 * drug's maximum daily dose". If the check fails it means there is a bug.
 *
 * - In normal running: the violation is logged and counted (metric
 *   `invariant_violations_total`) but the server keeps going.
 * - With STRICT_INVARIANTS=1 (recommended in tests/CI): it throws, so the
 *   test that triggered it fails loudly.
 */

class InvariantError extends Error {
  constructor(name, details) {
    super(`Invariant violated: ${name}`);
    this.name = 'InvariantError';
    this.invariant = name;
    this.details = details;
  }
}

function createInvariantChecker({ logger, metrics, strict }) {
  return function invariant(condition, name, details = {}) {
    if (condition) return true;
    metrics.increment('invariant_violations_total', { invariant: name });
    logger.error('invariant_violation', { invariant: name, ...details });
    if (strict) throw new InvariantError(name, details);
    return false;
  };
}

module.exports = { createInvariantChecker, InvariantError };
