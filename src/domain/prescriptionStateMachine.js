'use strict';

/**
 * Prescription lifecycle as an explicit finite state machine (FSM).
 * This is the model for model-based testing (state & transition coverage,
 * "sneak path" testing of every invalid state/event pair).
 *
 *            verify (PHARMACIST)
 *  PRESCRIBED ------------------> VERIFIED <----------------+
 *      |                           |  |  \                  |
 *      | cancel                    |  |   \ administer      | resume (DOCTOR)
 *      | (DOCTOR|PHARMACIST)       |  |    \ (NURSE)        |
 *      v                           |  |     +--> VERIFIED   |
 *  CANCELLED <---------------------+  |         or COMPLETED (last planned dose)
 *      ^           cancel             | suspend (DOCTOR)    |
 *      |                              v                     |
 *      +------------------------- SUSPENDED ----------------+
 *                cancel
 *
 *  VERIFIED --complete (DOCTOR)--> COMPLETED
 *  COMPLETED and CANCELLED are final states: no event is accepted.
 */

const STATES = Object.freeze({
  PRESCRIBED: 'PRESCRIBED',
  VERIFIED: 'VERIFIED',
  SUSPENDED: 'SUSPENDED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
});

const EVENTS = Object.freeze({
  VERIFY: 'verify',
  ADMINISTER: 'administer',
  SUSPEND: 'suspend',
  RESUME: 'resume',
  COMPLETE: 'complete',
  CANCEL: 'cancel',
});

// TRANSITIONS[state][event] = { to, roles }
const TRANSITIONS = Object.freeze({
  PRESCRIBED: {
    verify: { to: 'VERIFIED', roles: ['PHARMACIST'] },
    cancel: { to: 'CANCELLED', roles: ['DOCTOR', 'PHARMACIST'] },
  },
  VERIFIED: {
    administer: { to: 'VERIFIED', roles: ['NURSE'] },
    suspend: { to: 'SUSPENDED', roles: ['DOCTOR'] },
    complete: { to: 'COMPLETED', roles: ['DOCTOR'] },
    cancel: { to: 'CANCELLED', roles: ['DOCTOR', 'PHARMACIST'] },
  },
  SUSPENDED: {
    resume: { to: 'VERIFIED', roles: ['DOCTOR'] },
    cancel: { to: 'CANCELLED', roles: ['DOCTOR', 'PHARMACIST'] },
  },
  COMPLETED: {},
  CANCELLED: {},
});

const FINAL_STATES = [STATES.COMPLETED, STATES.CANCELLED];

/**
 * Decide the next state.
 * @param {string} state   current state
 * @param {string} event   one of EVENTS
 * @param {object} context { role, administeredCount, totalDoses }
 * @returns {{ ok: true, to: string } | { ok: false, reason: 'INVALID_TRANSITION' | 'ROLE_NOT_ALLOWED' }}
 */
function nextState(state, event, context = {}) {
  // Object.hasOwn, not a plain lookup: names such as "constructor" or
  // "toString" exist on every object and used to be found as if they were
  // transitions, which then crashed on `.roles` (defect D7).
  if (!Object.hasOwn(TRANSITIONS, state)) return { ok: false, reason: 'INVALID_TRANSITION' };
  const fromState = TRANSITIONS[state];
  if (!Object.hasOwn(fromState, event)) return { ok: false, reason: 'INVALID_TRANSITION' };
  const transition = fromState[event];
  if (!transition.roles.includes(context.role)) return { ok: false, reason: 'ROLE_NOT_ALLOWED' };

  // Administering the last planned dose completes the prescription automatically.
  if (event === EVENTS.ADMINISTER && context.totalDoses) {
    const afterThisDose = (context.administeredCount || 0) + 1;
    if (afterThisDose >= context.totalDoses) return { ok: true, to: STATES.COMPLETED };
  }
  return { ok: true, to: transition.to };
}

function allowedEvents(state, role) {
  const fromState = Object.hasOwn(TRANSITIONS, state) ? TRANSITIONS[state] : {};
  return Object.keys(fromState).filter((event) => fromState[event].roles.includes(role));
}

module.exports = { STATES, EVENTS, TRANSITIONS, FINAL_STATES, nextState, allowedEvents };
