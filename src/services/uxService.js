'use strict';

/**
 * Usability instrumentation. The web UI reports how long a task took, whether
 * it succeeded, and how many errors the user hit, tagged with the UI variant
 * (A or B). This is the raw data for the A/B usability experiment described in
 * docs/ACCEPTANCE_AND_USABILITY.md.
 */

const { badRequest } = require('../domain/errors');

const TASKS = ['login', 'find_patient', 'prescribe', 'verify', 'administer'];

// I-3: named moments inside a task, as milliseconds since the task started.
// For "administer": form_opened -> wristband_entered -> review_shown (variant B only)
//                   -> submitted -> (error -> submitted ...) -> done
const STEP_NAMES = ['form_opened', 'wristband_entered', 'review_shown', 'submitted', 'error', 'done'];
const MAX_STEPS = 30;

function validateSteps(steps, durationMs) {
  if (steps === undefined) return [];
  if (!Array.isArray(steps) || steps.length > MAX_STEPS) return [`steps must be a list of at most ${MAX_STEPS} entries`];
  const problems = [];
  let previous = 0;
  for (const s of steps) {
    if (!s || !STEP_NAMES.includes(s.name)) {
      problems.push(`step name must be one of ${STEP_NAMES.join(', ')}`);
      continue;
    }
    if (!Number.isInteger(s.atMs) || s.atMs < previous || s.atMs > durationMs) {
      problems.push('step atMs must be whole milliseconds, in order, and not after durationMs');
      continue;
    }
    previous = s.atMs;
  }
  return problems;
}

const isWholeIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

/** Split out of record() for MNT-2 (it had complexity 14). */
function validateEvent({ variant, task, durationMs, success, errorCount = 0, steps }) {
  const problems = [];
  if (!['A', 'B'].includes(variant)) problems.push('variant must be A or B');
  if (!TASKS.includes(task)) problems.push(`task must be one of ${TASKS.join(', ')}`);
  if (!isWholeIn(durationMs, 0, 3_600_000)) problems.push('durationMs must be 0..3600000');
  if (typeof success !== 'boolean') problems.push('success must be true or false');
  if (!isWholeIn(errorCount, 0, 100)) problems.push('errorCount must be 0..100');
  return problems.length ? problems : validateSteps(steps, durationMs);
}

function createUxService({ repos, clock }) {
  function record(user, body) {
    const { variant, task, durationMs, success, errorCount = 0, steps } = body;
    const problems = validateEvent(body);
    if (problems.length) throw badRequest('Invalid UX event', problems);
    const cleanSteps = (steps || []).map((s) => ({ name: s.name, atMs: s.atMs }));
    repos.ux.append({ ts: clock.now().toISOString(), userId: user.id, variant, task, durationMs, success, errorCount, steps: cleanSteps });
    return { recorded: true };
  }

  return { record, list: () => repos.ux.list(), TASKS, STEP_NAMES };
}

module.exports = { createUxService };
