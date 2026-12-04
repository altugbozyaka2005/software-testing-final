'use strict';

/**
 * Recommended-dose calculator (pure function, no I/O).
 *
 * DISCLAIMER: the drug values in this project are simplified, illustrative
 * numbers for a teaching system. They are NOT clinical guidance.
 *
 * Algorithm (requirement FR-3 in docs/REQUIREMENTS.md):
 *   1. Basis
 *        - ADULT  if ageYears >= 18 AND weightKg >= 50  -> drug.adultDoseMg
 *        - WEIGHT otherwise                             -> weightKg * drug.mgPerKg,
 *                                                          but never above adultDoseMg
 *   2. Renal adjustment (only if drug.renalPolicy === 'reduce'):
 *        eGFR >= 60          -> 100 %
 *        30 <= eGFR < 60     -> 75 %
 *        eGFR < 30           -> 50 %
 *      For drug.renalPolicy === 'avoid' and eGFR < 30 the drug is
 *      CONTRAINDICATED (dose 0). Unknown eGFR (null) -> no adjustment, but a
 *      warning is returned for drugs with a renal policy.
 *   3. Cap at drug.maxSingleDoseMg.
 *   4. Round DOWN to a multiple of drug.doseIncrementMg (never round up a dose).
 */

const ADULT_MIN_AGE = 18;
const ADULT_MIN_WEIGHT_KG = 50;

const RENAL_BANDS = [
  { minEgfr: 60, factor: 1.0, label: 'normal' },
  { minEgfr: 30, factor: 0.75, label: 'moderate impairment' },
  { minEgfr: 0, factor: 0.5, label: 'severe impairment' },
];

function renalBand(eGFR) {
  return RENAL_BANDS.find((band) => eGFR >= band.minEgfr);
}

/**
 * Step 2 of the algorithm (split out for MNT-2: calculateRecommendedDose had
 * complexity 17). Returns { factor, note, contraindicated }.
 */
function renalAdjustment(drug, eGFR) {
  if (drug.renalPolicy === 'none') return { factor: 1, note: null, contraindicated: false };
  if (eGFR === null || eGFR === undefined) {
    return { factor: 1, note: 'Renal function unknown - check eGFR before giving this drug', contraindicated: false };
  }
  if (drug.renalPolicy === 'avoid' && eGFR < 30) return { factor: 0, note: null, contraindicated: true };
  if (drug.renalPolicy === 'reduce') {
    const band = renalBand(eGFR);
    if (band.factor < 1) return { factor: band.factor, note: `Dose reduced to ${band.factor * 100}% for ${band.label} (eGFR ${eGFR})`, contraindicated: false };
  }
  return { factor: 1, note: null, contraindicated: false };
}

function roundDownTo(value, increment) {
  // Small epsilon protects against floating point (e.g. 0.1 * 3 = 0.30000000000000004).
  const steps = Math.floor(value / increment + 1e-9);
  return +(steps * increment).toFixed(4);
}

/**
 * @param {object} drug    formulary entry (see src/db/seed.js)
 * @param {object} patient { ageYears, weightKg, eGFR }
 * @returns {{ doseMg:number, basis:string, contraindicated:boolean, capped:boolean, notes:string[] }}
 */
function calculateRecommendedDose(drug, patient) {
  if (!drug) throw new TypeError('drug is required');
  if (!patient || typeof patient.ageYears !== 'number' || typeof patient.weightKg !== 'number') {
    throw new TypeError('patient.ageYears and patient.weightKg are required numbers');
  }
  if (patient.weightKg <= 0) throw new RangeError('weightKg must be positive');

  const notes = [];
  const isAdult = patient.ageYears >= ADULT_MIN_AGE && patient.weightKg >= ADULT_MIN_WEIGHT_KG;
  const basis = isAdult ? 'adult' : 'weight';
  // A weight-based dose never exceeds the adult dose. Without this cap a 49 kg
  // teenager got MORE amoxicillin than an adult, and less on reaching 50 kg
  // (defect D11, found by the weight-monotonicity property).
  let dose = isAdult ? drug.adultDoseMg : Math.min(patient.weightKg * drug.mgPerKg, drug.adultDoseMg);

  const renal = renalAdjustment(drug, patient.eGFR);
  if (renal.contraindicated) {
    return { doseMg: 0, basis, contraindicated: true, capped: false, notes: ['Contraindicated: eGFR below 30'] };
  }
  dose *= renal.factor;
  if (renal.note) notes.push(renal.note);

  let capped = false;
  if (dose > drug.maxSingleDoseMg) {
    dose = drug.maxSingleDoseMg;
    capped = true;
    notes.push(`Capped at maximum single dose ${drug.maxSingleDoseMg} mg`);
  }

  const rounded = roundDownTo(dose, drug.doseIncrementMg);
  return { doseMg: rounded, basis, contraindicated: false, capped, notes };
}

/**
 * Suggested dosing interval for the prescribing form: the shortest whole-hour
 * interval that is at least drug.minIntervalHours AND keeps the planned daily
 * total (doseMg x doses per day) within drug.maxDailyMg.
 * Returns null when even one dose a day would exceed the daily maximum.
 */
function suggestFrequencyHours(drug, doseMg) {
  if (!(doseMg > 0)) return null;
  const maxDosesPerDay = Math.floor(drug.maxDailyMg / doseMg + 1e-9);
  if (maxDosesPerDay < 1) return null;
  return Math.max(drug.minIntervalHours, Math.ceil(24 / maxDosesPerDay));
}

module.exports = { calculateRecommendedDose, suggestFrequencyHours, roundDownTo, renalBand, renalAdjustment, ADULT_MIN_AGE, ADULT_MIN_WEIGHT_KG };
