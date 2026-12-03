'use strict';

/**
 * UNIT TESTS - src/domain/prescriptionStateMachine.js   (FR-5, FR-7)
 *
 * Technique: model-based testing. The TRANSITIONS table *is* the model, so I:
 *   1. check every valid transition (8 of them) with the right role  -> transition coverage
 *   2. check every invalid (state, event) pair is refused ("sneak paths")
 *   3. check every valid transition with every wrong role
 * The loops generate the cases, so if someone adds a state the tests grow with it.
 */

const { STATES, EVENTS, TRANSITIONS, nextState, allowedEvents } = require('../../src/domain/prescriptionStateMachine');

const ALL_ROLES = ['DOCTOR', 'PHARMACIST', 'NURSE', 'ADMIN'];
const validPairs = [];
const sneakPaths = [];
for (const state of Object.values(STATES)) {
  for (const event of Object.values(EVENTS)) {
    if (TRANSITIONS[state][event]) validPairs.push([state, event, TRANSITIONS[state][event]]);
    else sneakPaths.push([state, event]);
  }
}

test('the model has 8 valid transitions and 22 sneak paths (5 states x 6 events = 30)', () => {
  expect(validPairs).toHaveLength(8);
  expect(sneakPaths).toHaveLength(22);
});

describe('every valid transition works for an allowed role', () => {
  test.each(validPairs.map(([s, e, t]) => [s, e, t.roles[0], t.to]))('%s --%s (%s)--> %s', (state, event, role, to) => {
    expect(nextState(state, event, { role })).toEqual({ ok: true, to });
  });
});

describe('every valid transition is refused for a wrong role', () => {
  const cases = [];
  for (const [s, e, t] of validPairs) for (const role of ALL_ROLES.filter((r) => !t.roles.includes(r))) cases.push([s, e, role]);
  test.each(cases)('%s --%s by %s -> ROLE_NOT_ALLOWED', (state, event, role) => {
    expect(nextState(state, event, { role })).toEqual({ ok: false, reason: 'ROLE_NOT_ALLOWED' });
  });
});

describe('sneak paths: every other (state, event) pair is invalid', () => {
  test.each(sneakPaths)('%s --%s--> rejected', (state, event) => {
    // use DOCTOR so a refusal can only come from the model, not from the role check
    expect(nextState(state, event, { role: 'DOCTOR' })).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });
  });

  test.each(['constructor', 'toString', '__proto__'])('inherited name "%s" is not a transition (v1 defect D7)', (name) => {
    expect(nextState('VERIFIED', name, { role: 'NURSE' }).ok).toBe(false);
    expect(nextState(name, 'verify', { role: 'PHARMACIST' }).ok).toBe(false);
  });

  test('no context at all means no role, so it is refused', () => {
    expect(nextState('VERIFIED', 'administer')).toEqual({ ok: false, reason: 'ROLE_NOT_ALLOWED' });
  });

  test('an unknown state is refused, not a crash (added after mutation round 1)', () => {
    expect(nextState('NOT_A_STATE', 'verify', { role: 'PHARMACIST' })).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });
  });
});

describe('FR-7 the last planned dose completes the prescription (boundary on totalDoses)', () => {
  test.each([
    [0, 3, 'VERIFIED'], // 1st of 3
    [1, 3, 'VERIFIED'], // 2nd of 3
    [2, 3, 'COMPLETED'], // 3rd of 3 -> done
    [5, null, 'VERIFIED'], // no planned total -> never auto-completes
  ])('after %i given, totalDoses %p -> %s', (administeredCount, totalDoses, to) => {
    expect(nextState('VERIFIED', 'administer', { role: 'NURSE', administeredCount, totalDoses })).toEqual({ ok: true, to });
  });
});

test('allowedEvents tells the UI which buttons to show', () => {
  expect(allowedEvents('VERIFIED', 'DOCTOR').sort()).toEqual(['cancel', 'complete', 'suspend']);
  expect(allowedEvents('VERIFIED', 'NURSE')).toEqual(['administer']);
  expect(allowedEvents('COMPLETED', 'DOCTOR')).toEqual([]);
  expect(allowedEvents('NOT_A_STATE', 'DOCTOR')).toEqual([]);
});
