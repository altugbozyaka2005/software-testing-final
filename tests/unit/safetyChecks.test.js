'use strict';

/**
 * UNIT TESTS - src/domain/safetyChecks.js   (SAF-1, SAF-2, SAF-4..SAF-8)
 *
 * This is the most safety-critical file, so it is one of my coverage + mutation targets.
 * Techniques:
 *   - boundary value analysis on time (minimum interval, 24 h window)
 *   - a decision table for the controlled-drug witness rule
 *   - one test per BLOCK / WARN rule, checking the *rule name* so a test cannot
 *     pass because a different rule happened to fire
 */

const { checkPrescription, checkAdministration, smallestGapHours, hasBlock, hasWarn } = require('../../src/domain/safetyChecks');
const { DRUGS } = require('../../src/db/seed');

const drug = (code) => DRUGS.find((d) => d.code === code);
const PARA = drug('PARA'); // max 1000 mg single, 4000 mg/day, every >= 4 h
const MORPH = drug('MORPH'); // controlled drug
const rules = (violations) => violations.map((v) => v.rule);

const NOW = new Date('2026-01-15T12:00:00Z');
const hoursAgo = (h) => new Date(NOW.getTime() - h * 3600 * 1000).toISOString();

// ------------------------------------------------------------------ prescribing
describe('checkPrescription - one test per rule', () => {
  const adult = { ageYears: 40, allergies: [], eGFR: 90 };
  const base = { drug: PARA, patient: adult, doseMg: 1000, frequencyHours: 6, recommended: { doseMg: 1000, contraindicated: false } };

  test('a normal adult prescription has no violations', () => {
    expect(checkPrescription(base)).toEqual([]);
  });

  test.each([
    ['ALLERGY', { patient: { ...adult, allergies: ['paracetamol'] } }],
    ['MIN_AGE', { drug: drug('IBU'), patient: { ...adult, ageYears: 0 }, doseMg: 50, recommended: { doseMg: 50, contraindicated: false } }],
    ['RENAL_CONTRAINDICATION', { recommended: { doseMg: 0, contraindicated: true } }],
    ['MAX_SINGLE_DOSE', { doseMg: 1001, recommended: { doseMg: 1001, contraindicated: false } }],
    ['MIN_INTERVAL', { frequencyHours: 3 }],
  ])('%s is a BLOCK', (rule, change) => {
    const violations = checkPrescription({ ...base, ...change });
    expect(rules(violations)).toContain(rule);
    expect(hasBlock(violations)).toBe(true);
  });

  // SAF-6 boundary: planned daily total = dose x ceil(24 / frequency)
  test.each([
    [6, false], // 1000 x 4 = 4000 -> exactly the max, allowed
    [5, true], // 1000 x ceil(4.8)=5 = 5000 -> over (defect D5: floor() gave 4)
  ])('every %i h at 1000 mg -> MAX_DAILY_DOSE blocked: %p', (frequencyHours, blocked) => {
    expect(rules(checkPrescription({ ...base, frequencyHours })).includes('MAX_DAILY_DOSE')).toBe(blocked);
  });

  test.each([
    ['ABOVE_RECOMMENDED', { doseMg: 600, recommended: { doseMg: 500, contraindicated: false } }],
    ['RENAL_UNKNOWN', { drug: drug('AMOX'), doseMg: 500, frequencyHours: 8, patient: { ...adult, eGFR: null }, recommended: { doseMg: 500, contraindicated: false } }],
    ['DUPLICATE_THERAPY', { activePrescriptions: [{ drugCode: 'PARA' }] }],
  ])('%s is only a WARN (doctor can override with a reason)', (rule, change) => {
    const violations = checkPrescription({ ...base, ...change });
    expect(rules(violations)).toEqual([rule]);
    expect(hasWarn(violations)).toBe(true);
    expect(hasBlock(violations)).toBe(false);
  });

  test('ABOVE_RECOMMENDED boundary: exactly +10 % is fine, just above is a warning', () => {
    const rec = { doseMg: 500, contraindicated: false };
    expect(checkPrescription({ ...base, doseMg: 550, recommended: rec })).toEqual([]);
    expect(rules(checkPrescription({ ...base, doseMg: 551, recommended: rec }))).toEqual(['ABOVE_RECOMMENDED']);
  });
});

// --------------------------------------------------------------- administering
describe('checkAdministration - bedside checks', () => {
  const prescription = { patientId: 1, doseMg: 1000 };
  const ctx = (extra) => ({ drug: PARA, prescription, now: NOW, scannedPatientId: 1, recentAdministrations: [], nurseId: 10, ...extra });

  test('first dose to the right patient is allowed', () => {
    expect(checkAdministration(ctx())).toEqual([]);
  });

  test('SAF-7 wrong wristband is blocked', () => {
    expect(rules(checkAdministration(ctx({ scannedPatientId: 2 })))).toContain('WRONG_PATIENT');
  });

  // SAF-5 boundary on the minimum interval (4 h for paracetamol)
  test.each([
    [3.99, true],
    [4, false],
    [4.01, false],
  ])('last dose %f h ago -> MIN_INTERVAL blocked: %p', (h, blocked) => {
    const result = checkAdministration(ctx({ recentAdministrations: [{ administeredAt: hoursAgo(h), doseMg: 1000 }] }));
    expect(rules(result).includes('MIN_INTERVAL')).toBe(blocked);
  });

  test('uses the LATEST dose even if the history is not sorted', () => {
    const history = [{ administeredAt: hoursAgo(1), doseMg: 500 }, { administeredAt: hoursAgo(10), doseMg: 500 }];
    expect(rules(checkAdministration(ctx({ recentAdministrations: history })))).toContain('MIN_INTERVAL');
  });

  // SAF-6 boundary on the rolling window (now - 24h, now]
  test.each([
    [24, false], // exactly 24 h ago no longer counts
    [23.99, true], // still inside the window
  ])('3001 mg in history, oldest dose %f h ago, + 1000 mg now -> MAX_DAILY_DOSE blocked: %p', (h, blocked) => {
    const history = [
      { administeredAt: hoursAgo(h), doseMg: 1000 },
      { administeredAt: hoursAgo(12), doseMg: 1000 },
      { administeredAt: hoursAgo(6), doseMg: 1000 },
      { administeredAt: hoursAgo(5), doseMg: 1 }, // takes 24 h window to 3001 if the first dose counts
    ];
    expect(rules(checkAdministration(ctx({ recentAdministrations: history }))).includes('MAX_DAILY_DOSE')).toBe(blocked);
  });

  // SAF-8 decision table for controlled drugs
  //  witness given? | same person? | is nurse? | result
  test.each([
    ['no witness', null, 'WITNESS_REQUIRED'],
    ['same nurse as witness', { id: 10, role: 'NURSE' }, 'WITNESS_INVALID'],
    ['witness is a doctor', { id: 11, role: 'DOCTOR' }, 'WITNESS_INVALID'],
    ['different nurse', { id: 11, role: 'NURSE' }, null],
  ])('morphine with %s -> %p', (_label, witness, expectedRule) => {
    const result = checkAdministration(ctx({ drug: MORPH, prescription: { patientId: 1, doseMg: 10 }, witness }));
    if (expectedRule) expect(rules(result)).toEqual([expectedRule]);
    else expect(result).toEqual([]);
  });
});

describe('smallestGapHours (used by the runtime invariant)', () => {
  test('null for fewer than two doses, otherwise the smallest gap in any order', () => {
    expect(smallestGapHours([])).toBeNull();
    expect(smallestGapHours([{ administeredAt: hoursAgo(1) }])).toBeNull();
    expect(smallestGapHours([{ administeredAt: hoursAgo(1) }, { administeredAt: hoursAgo(9) }, { administeredAt: hoursAgo(5) }])).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// Added after mutation testing round 1 (see docs/LO3 and LO4). Each test below
// kills a mutant that survived, i.e. a gap in my tests that coverage did not show.
// ---------------------------------------------------------------------------
describe('gaps found by mutation testing', () => {
  const adult = { ageYears: 40, allergies: [], eGFR: 90 };

  test('MIN_AGE boundary: a child exactly the minimum age is allowed (mutant: < became <=)', () => {
    const ibu = { drug: drug('IBU'), patient: { ...adult, ageYears: 1 }, doseMg: 50, frequencyHours: 6, recommended: { doseMg: 50, contraindicated: false } };
    expect(checkPrescription(ibu)).toEqual([]);
  });

  test('renal drug with a KNOWN eGFR gives no RENAL_UNKNOWN warning', () => {
    const amox = { drug: drug('AMOX'), patient: adult, doseMg: 500, frequencyHours: 8, recommended: { doseMg: 500, contraindicated: false } };
    expect(checkPrescription(amox)).toEqual([]);
  });

  test('bedside 24 h total exactly AT the maximum is allowed (mutant: > became >=)', () => {
    const history = [8, 14, 20].map((h) => ({ administeredAt: hoursAgo(h), doseMg: 1000 }));
    const result = checkAdministration({ drug: PARA, prescription: { patientId: 1, doseMg: 1000 }, now: NOW, scannedPatientId: 1, recentAdministrations: history, nurseId: 10 });
    expect(result).toEqual([]); // 3000 + 1000 = 4000 = max
  });

  test('smallestGapHours with UNEQUAL gaps, in any order (my original test had two equal gaps)', () => {
    const at = (h) => ({ administeredAt: hoursAgo(h) });
    expect(smallestGapHours([at(1), at(10), at(6)])).toBe(4); // gaps 4 and 5
    expect(smallestGapHours([at(10), at(1), at(8)])).toBe(2); // gaps 2 and 7
  });

  // round 3
  test('a contraindicated drug gives ONLY the block, not an extra "above recommended" warning', () => {
    const ibu = { drug: drug('IBU'), patient: adult, doseMg: 400, frequencyHours: 8, recommended: { doseMg: 0, contraindicated: true } };
    expect(rules(checkPrescription(ibu))).toEqual(['RENAL_CONTRAINDICATION']);
  });

  test('unknown eGFR does not matter for a drug without a renal rule (e.g. paracetamol for Baby Noor)', () => {
    expect(checkPrescription({ drug: PARA, patient: { ...adult, eGFR: null }, doseMg: 1000, frequencyHours: 6, recommended: { doseMg: 1000, contraindicated: false } })).toEqual([]);
  });

  test('an active prescription for a DIFFERENT drug is not duplicate therapy', () => {
    expect(checkPrescription({ drug: PARA, patient: adult, doseMg: 1000, frequencyHours: 6, recommended: { doseMg: 1000, contraindicated: false }, activePrescriptions: [{ drugCode: 'IBU' }] })).toEqual([]);
  });

  test('smallestGapHours when the smallest gap is NOT the first one (round 2 still missed this)', () => {
    const at = (h) => ({ administeredAt: hoursAgo(h) });
    expect(smallestGapHours([at(10), at(2), at(1)])).toBe(1); // gaps 8 then 1
  });

  test('hasBlock / hasWarn on a mixed list', () => {
    const mixed = [{ severity: 'WARN' }, { severity: 'BLOCK' }];
    expect(hasWarn(mixed)).toBe(true);
    expect(hasBlock(mixed)).toBe(true);
    expect(hasWarn([{ severity: 'BLOCK' }])).toBe(false);
  });
});
