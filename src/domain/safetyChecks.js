'use strict';

/**
 * Medication safety rules (pure functions).
 *
 * Every check returns a list of violations:
 *   { rule: 'ALLERGY', severity: 'BLOCK' | 'WARN', message: '...' }
 *
 *  - BLOCK  -> the action is refused, no matter who asks (safety interlock).
 *  - WARN   -> the action needs an explicit overrideReason from the prescriber.
 *
 * See docs/REQUIREMENTS.md, requirements SAF-1 .. SAF-8.
 */

const BLOCK = 'BLOCK';
const WARN = 'WARN';
const HOUR_MS = 60 * 60 * 1000;

// A prescribed dose more than 10 % above the recommended dose needs an override.
const ABOVE_RECOMMENDED_TOLERANCE = 1.1;

function v(rule, severity, message) {
  return { rule, severity, message };
}

/** BLOCK rules at prescribing time: SAF-1 .. SAF-6. */
function prescriptionBlocks({ drug, patient, doseMg, frequencyHours, recommended }) {
  const out = [];

  // SAF-1 allergy interlock
  const allergies = patient.allergies || [];
  if (drug.allergyClass && allergies.includes(drug.allergyClass)) {
    out.push(v('ALLERGY', BLOCK, `Patient is allergic to ${drug.allergyClass} (${drug.name})`));
  }

  // SAF-2 minimum age
  if (patient.ageYears < drug.minAgeYears) {
    out.push(v('MIN_AGE', BLOCK, `${drug.name} is not allowed under ${drug.minAgeYears} years`));
  }

  // SAF-3 renal contraindication
  if (recommended && recommended.contraindicated) {
    out.push(v('RENAL_CONTRAINDICATION', BLOCK, `${drug.name} is contraindicated at this kidney function`));
  }

  // SAF-4 single dose ceiling
  if (doseMg > drug.maxSingleDoseMg) {
    out.push(v('MAX_SINGLE_DOSE', BLOCK, `Dose ${doseMg} mg exceeds the maximum single dose of ${drug.maxSingleDoseMg} mg`));
  }

  // SAF-5 frequency vs minimum interval
  if (frequencyHours < drug.minIntervalHours) {
    out.push(v('MIN_INTERVAL', BLOCK, `${drug.name} must be at least ${drug.minIntervalHours} hours apart`));
  }

  // SAF-6 planned daily total. A dose every f hours puts ceil(24 / f) doses into
  // some rolling 24 h window (every 5 h -> 0, 5, 10, 15, 20 h = 5 doses).
  // floor() here under-counted and accepted unsafe schedules (defect D5).
  const dosesPerDay = Math.floor(24 / frequencyHours);
  const plannedDaily = doseMg * dosesPerDay;
  if (plannedDaily > drug.maxDailyMg) {
    out.push(v('MAX_DAILY_DOSE', BLOCK, `Planned ${plannedDaily} mg/day exceeds the maximum of ${drug.maxDailyMg} mg/day`));
  }
  return out;
}

/** WARN rules at prescribing time (need an override reason, FR-4). */
function prescriptionWarnings({ drug, patient, doseMg, recommended, activePrescriptions = [] }) {
  const out = [];

  // WARN: above recommended
  if (recommended && !recommended.contraindicated && doseMg > recommended.doseMg * ABOVE_RECOMMENDED_TOLERANCE) {
    out.push(v('ABOVE_RECOMMENDED', WARN, `Dose ${doseMg} mg is more than 10% above the recommended ${recommended.doseMg} mg`));
  }

  // WARN: unknown renal function for a renally-handled drug
  if (drug.renalPolicy !== 'none' && (patient.eGFR === null || patient.eGFR === undefined)) {
    out.push(v('RENAL_UNKNOWN', WARN, 'Kidney function (eGFR) is unknown for a renally-cleared drug'));
  }

  // WARN: duplicate therapy
  if (activePrescriptions.some((p) => p.drugCode === drug.code)) {
    out.push(v('DUPLICATE_THERAPY', WARN, `Patient already has an active prescription for ${drug.name}`));
  }
  return out;
}

/**
 * Checks run when a doctor PRESCRIBES: all BLOCKs, then all WARNs.
 * (Split into two functions for MNT-2: the single function had complexity 18.)
 * @param {object} ctx { drug, patient:{ageYears, allergies, eGFR}, doseMg, frequencyHours,
 *                       recommended (output of calculateRecommendedDose), activePrescriptions }
 */
function checkPrescription(ctx) {
  return [...prescriptionBlocks(ctx), ...prescriptionWarnings(ctx)];
}

/**
 * Checks run when a nurse ADMINISTERS a dose.
 * @param {object} ctx {
 *   drug, prescription, now: Date, scannedPatientId,
 *   recentAdministrations: [{ administeredAt: ISO string, doseMg }]   (same patient + same drug)
 *   witness: null | { id, role }, nurseId
 * }
 */
function checkAdministration(ctx) {
  const { drug, prescription, now, scannedPatientId, recentAdministrations = [], witness, nurseId } = ctx;
  const out = [];

  // SAF-7 right patient: the scanned wristband must match the prescription
  if (scannedPatientId !== prescription.patientId) {
    out.push(v('WRONG_PATIENT', BLOCK, 'Scanned wristband does not match the patient on the prescription'));
  }

  // SAF-5 minimum interval since the last dose of this drug
  const nowMs = now.getTime();
  const times = recentAdministrations.map((a) => new Date(a.administeredAt).getTime());
  if (times.length > 0) {
    const last = Math.max(...times);
    const hoursSince = (nowMs - last) / HOUR_MS;
    if (hoursSince < drug.minIntervalHours) {
      out.push(
        v('MIN_INTERVAL', BLOCK, `Last dose was ${hoursSince.toFixed(1)} h ago; minimum interval is ${drug.minIntervalHours} h`),
      );
    }
  }

  // SAF-6 rolling 24 h maximum. Window is (now - 24h, now]: a dose given exactly
  // 24 hours ago no longer counts.
  const windowStart = nowMs - 24 * HOUR_MS;
  const givenIn24h = recentAdministrations
    .filter((a) => new Date(a.administeredAt).getTime() > windowStart)
    .reduce((sum, a) => sum + a.doseMg, 0);
  if (givenIn24h + prescription.doseMg > drug.maxDailyMg) {
    out.push(
      v('MAX_DAILY_DOSE', BLOCK, `${givenIn24h} mg given in last 24 h; another ${prescription.doseMg} mg would exceed ${drug.maxDailyMg} mg`),
    );
  }

  // SAF-8 controlled drugs need a second, different nurse as witness
  if (drug.controlled) {
    if (!witness) {
      out.push(v('WITNESS_REQUIRED', BLOCK, `${drug.name} is a controlled drug and needs a witness`));
    } else if (witness.id === nurseId) {
      out.push(v('WITNESS_INVALID', BLOCK, 'The witness must be a different person'));
    } else if (witness.role !== 'NURSE') {
      out.push(v('WITNESS_INVALID', BLOCK, 'The witness must be a registered nurse'));
    }
  }

  return out;
}

/**
 * Smallest time gap, in hours, between any two consecutive administrations
 * (order of the input does not matter). Returns null for fewer than two doses.
 * Used by the runtime invariant `min_interval_respected` (SAF-5).
 */
function smallestGapHours(administrations) {
  const times = administrations.map((a) => new Date(a.administeredAt).getTime()).sort((a, b) => a - b);
  let smallest = null;
  for (let i = 1; i < times.length; i += 1) {
    const gap = (times[i] - times[i - 1]) / HOUR_MS;
    if (smallest === null || gap < smallest) smallest = gap;
  }
  return smallest;
}

const hasBlock = (violations) => violations.some((x) => x.severity === BLOCK);
const hasWarn = (violations) => violations.some((x) => x.severity === WARN);

module.exports = { checkPrescription, checkAdministration, smallestGapHours, hasBlock, hasWarn, BLOCK, WARN, ABOVE_RECOMMENDED_TOLERANCE };
