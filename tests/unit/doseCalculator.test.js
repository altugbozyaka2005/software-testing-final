'use strict';

/**
 * UNIT TESTS - src/domain/doseCalculator.js   (requirement FR-3, SAF-4)
 *
 * Technique: equivalence partitioning + boundary value analysis.
 * The two rules with sharp boundaries are:
 *   - adult vs weight-based dosing: age 18 AND weight 50 kg
 *   - renal bands: eGFR 60 and 30
 * For each boundary I test the value just below, on, and just above it.
 */

const { calculateRecommendedDose, suggestFrequencyHours, roundDownTo } = require('../../src/domain/doseCalculator');
const { DRUGS } = require('../../src/db/seed');

const drug = (code) => DRUGS.find((d) => d.code === code);
const PARA = drug('PARA'); // adult 1000 mg, 15 mg/kg, no renal rule
const AMOX = drug('AMOX'); // adult 500 mg, 15 mg/kg, renal "reduce", rounds to 25 mg
const IBU = drug('IBU'); // renal "avoid"

describe('FR-3 adult or weight-based dose (boundary: 18 years AND 50 kg)', () => {
  // [age, weight, expected basis, expected dose]
  test.each([
    [17, 80, 'weight', 1000], // just under adult age -> weight basis, 80*15=1200 capped at adult dose 1000
    [18, 80, 'adult', 1000], // on the age boundary -> adult
    [30, 49.9, 'weight', 740], // just under 50 kg -> 49.9*15 = 748.5, rounded DOWN to 740
    [30, 50, 'adult', 1000], // on the weight boundary -> adult
    [5, 20, 'weight', 300], // a normal child: 20*15 = 300
  ])('age %i, %f kg -> %s basis, %i mg', (ageYears, weightKg, basis, doseMg) => {
    const result = calculateRecommendedDose(PARA, { ageYears, weightKg, eGFR: 90 });
    expect(result.basis).toBe(basis);
    expect(result.doseMg).toBe(doseMg);
  });

  test('weight-based dose is never more than the adult dose (defect D11)', () => {
    const teen = calculateRecommendedDose(AMOX, { ageYears: 17, weightKg: 49, eGFR: 90 });
    expect(teen.doseMg).toBeLessThanOrEqual(AMOX.adultDoseMg);
  });
});

describe('FR-3 renal adjustment (boundaries: eGFR 60 and 30)', () => {
  const adult = { ageYears: 40, weightKg: 70 };

  test.each([
    [60, 500], // normal band, 100 %
    [59, 375], // moderate band, 75 % of 500
    [30, 375], // still moderate (lower edge)
    [29, 250], // severe band, 50 %
  ])('amoxicillin with eGFR %i -> %i mg', (eGFR, expected) => {
    expect(calculateRecommendedDose(AMOX, { ...adult, eGFR }).doseMg).toBe(expected);
  });

  test('"avoid" drug is contraindicated below eGFR 30 but fine at 30', () => {
    expect(calculateRecommendedDose(IBU, { ...adult, eGFR: 29 }).contraindicated).toBe(true);
    expect(calculateRecommendedDose(IBU, { ...adult, eGFR: 30 }).contraindicated).toBe(false);
  });

  test('unknown eGFR gives no reduction but adds a warning note', () => {
    const result = calculateRecommendedDose(AMOX, { ...adult, eGFR: null });
    expect(result.doseMg).toBe(500);
    expect(result.notes.join(' ')).toMatch(/Renal function unknown/);
  });

  test('drug without a renal rule ignores eGFR completely', () => {
    expect(calculateRecommendedDose(PARA, { ...adult, eGFR: 5 }).doseMg).toBe(1000);
  });
});

describe('SAF-4 cap and rounding', () => {
  test('dose is capped at the maximum single dose', () => {
    // A made-up formulary entry where the adult dose is above the max, to reach the cap branch.
    const badEntry = { ...PARA, adultDoseMg: 1500 };
    const result = calculateRecommendedDose(badEntry, { ageYears: 40, weightKg: 70, eGFR: 90 });
    expect(result.doseMg).toBe(1000);
    expect(result.capped).toBe(true);
  });

  test('rounding is always DOWN, never up (a safety choice)', () => {
    expect(roundDownTo(749, 25)).toBe(725);
    expect(roundDownTo(0.3, 0.1)).toBe(0.3); // floating point edge case 0.1*3
  });
});

describe('invalid input is rejected', () => {
  test.each([
    [null, { ageYears: 30, weightKg: 70 }],
    [PARA, null],
    [PARA, { ageYears: '30', weightKg: 70 }],
    [PARA, { ageYears: 30, weightKg: 0 }],
  ])('throws for drug=%p patient=%p', (d, p) => {
    expect(() => calculateRecommendedDose(d, p)).toThrow();
  });
});

describe('suggestFrequencyHours keeps the daily total under the max (defect D2)', () => {
  test.each([
    ['PARA', 1000, 6], // 4000/1000 = 4 doses a day -> every 6 h
    ['PARA', 500, 4], // could be 8 a day, but min interval is 4 h
    ['PARA', 5000, null], // one dose already over the daily max
    ['PARA', 0, null],
  ])('%s %i mg -> every %p h', (code, dose, expected) => {
    expect(suggestFrequencyHours(drug(code), dose)).toBe(expected);
  });
});

// Added after mutation testing round 1
describe('gaps found by mutation testing', () => {
  test('the renal note states the percentage (USA-2: reasons with numbers)', () => {
    const result = calculateRecommendedDose(AMOX, { ageYears: 40, weightKg: 70, eGFR: 45 });
    expect(result.notes).toEqual(['Dose reduced to 75% for moderate impairment (eGFR 45)']);
    expect(result.capped).toBe(false);
  });

  test('a contraindicated result has dose 0 and explains why', () => {
    expect(calculateRecommendedDose(IBU, { ageYears: 40, weightKg: 70, eGFR: 10 })).toEqual({
      doseMg: 0, basis: 'adult', contraindicated: true, capped: false, notes: ['Contraindicated: eGFR below 30'],
    });
  });

  test('a normal adult dose has no notes at all', () => {
    expect(calculateRecommendedDose(PARA, { ageYears: 40, weightKg: 70, eGFR: 90 }).notes).toEqual([]);
  });

  // round 3
  test('no renal note for a normal eGFR, or for a drug without a renal rule', () => {
    expect(calculateRecommendedDose(AMOX, { ageYears: 40, weightKg: 70, eGFR: 90 }).notes).toEqual([]);
    expect(calculateRecommendedDose(PARA, { ageYears: 40, weightKg: 70, eGFR: null }).notes).toEqual([]);
  });

  test('an "avoid" drug is given in full when eGFR is 30 or more (it is avoided, not reduced)', () => {
    expect(calculateRecommendedDose(IBU, { ageYears: 40, weightKg: 70, eGFR: 45 }).doseMg).toBe(400);
  });

  test('eGFR missing completely (undefined) is treated like unknown', () => {
    expect(calculateRecommendedDose(AMOX, { ageYears: 40, weightKg: 70 }).doseMg).toBe(500);
  });

  test('weight given as text is rejected, not silently converted', () => {
    expect(() => calculateRecommendedDose(PARA, { ageYears: 40, weightKg: '70' })).toThrow(TypeError);
  });

  test('suggestFrequencyHours: a dose equal to the daily max means once a day (boundary)', () => {
    expect(suggestFrequencyHours(drug('GENT'), 480)).toBe(24);
  });
});
