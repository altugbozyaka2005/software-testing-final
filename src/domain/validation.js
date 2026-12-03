'use strict';

/**
 * Input validation for everything that arrives from outside the system.
 * Each function returns a list of problems: an empty list means "valid".
 * Keeping these pure (no database, no HTTP) makes them ideal for
 * category-partition and boundary-value testing.
 *
 * Boundaries (from docs/REQUIREMENTS.md):
 *   name            1..100 characters, letters / spaces / hyphen / apostrophe
 *   dateOfBirth     ISO date YYYY-MM-DD, not in the future, age <= 120 years
 *   weightKg        0.3 .. 350 (inclusive)
 *   eGFR            0 .. 200 (inclusive) or null (= unknown)
 *   allergies       array of known allergy codes, at most 20, no duplicates
 *   password        10..64 characters, at least one letter and one digit
 *   username        3..30 characters, lowercase letters, digits, dot, underscore
 */

const KNOWN_ALLERGIES = ['penicillin', 'nsaid', 'opioid', 'paracetamol', 'aminoglycoside', 'latex'];

const LIMITS = {
  nameMax: 100,
  weightMin: 0.3,
  weightMax: 350,
  egfrMin: 0,
  egfrMax: 200,
  maxAgeYears: 120,
  maxAllergies: 20,
  passwordMin: 10,
  passwordMax: 64,
};

const NAME_RE = /^[A-Za-z][A-Za-z '-]*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME_RE = /^[a-z0-9._]{3,30}$/;

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Parses YYYY-MM-DD strictly (rejects 2025-02-30). Returns a Date or null. */
function parseIsoDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

/**
 * The ward's calendar date for an instant, as a Date at UTC midnight.
 * Dates of birth are calendar dates on the ward, so "today" must be the ward's
 * local date (Europe/London), not the UTC date: at 00:30 BST it is already the
 * next day on the ward but still the previous day in UTC (defect D3).
 */
const WARD_TIME_ZONE = 'Europe/London';
const wardDateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: WARD_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

function wardCalendarDate(instant) {
  const parts = Object.fromEntries(wardDateFormat.formatToParts(instant).map((p) => [p.type, p.value]));
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)));
}

/**
 * Age in whole completed years on the ward's calendar date of `onInstant`.
 * Someone born on 29 Feb has their birthday on 1 Mar in non-leap years.
 */
function ageInYears(dateOfBirth, onInstant) {
  const dob = typeof dateOfBirth === 'string' ? parseIsoDate(dateOfBirth) : dateOfBirth;
  if (!dob) return null;
  const onDate = wardCalendarDate(onInstant);
  let age = onDate.getUTCFullYear() - dob.getUTCFullYear();
  const hadBirthdayThisYear =
    onDate.getUTCMonth() > dob.getUTCMonth() ||
    (onDate.getUTCMonth() === dob.getUTCMonth() && onDate.getUTCDate() >= dob.getUTCDate());
  if (!hadBirthdayThisYear) age -= 1;
  return age;
}

function validateName(name) {
  if (typeof name !== 'string') return ['name is required'];
  const trimmed = name.trim();
  if (trimmed.length === 0) return ['name is required'];
  if (trimmed.length > LIMITS.nameMax) return [`name must be at most ${LIMITS.nameMax} characters`];
  if (!NAME_RE.test(trimmed)) return ['name may only contain letters, spaces, hyphens and apostrophes'];
  return [];
}

function validateDateOfBirth(dateOfBirth, today) {
  const dob = parseIsoDate(dateOfBirth);
  if (!dob) return ['dateOfBirth must be a real date in the format YYYY-MM-DD'];
  if (dob.getTime() > wardCalendarDate(today).getTime()) return ['dateOfBirth cannot be in the future'];
  if (ageInYears(dob, today) > LIMITS.maxAgeYears) return [`age cannot exceed ${LIMITS.maxAgeYears} years`];
  return [];
}

function validateWeight(weightKg) {
  if (!isFiniteNumber(weightKg)) return ['weightKg must be a number'];
  if (weightKg < LIMITS.weightMin || weightKg > LIMITS.weightMax) {
    return [`weightKg must be between ${LIMITS.weightMin} and ${LIMITS.weightMax}`];
  }
  return [];
}

function validateEgfr(eGFR) {
  if (eGFR === null || eGFR === undefined) return [];
  if (!isFiniteNumber(eGFR)) return ['eGFR must be a number or null'];
  if (eGFR < LIMITS.egfrMin || eGFR > LIMITS.egfrMax) {
    return [`eGFR must be between ${LIMITS.egfrMin} and ${LIMITS.egfrMax}`];
  }
  return [];
}

function validateAllergies(allergies) {
  if (allergies === undefined) return [];
  if (!Array.isArray(allergies)) return ['allergies must be a list'];
  if (allergies.length > LIMITS.maxAllergies) return [`at most ${LIMITS.maxAllergies} allergies`];
  const problems = [];
  const seen = new Set();
  for (const a of allergies) {
    if (!KNOWN_ALLERGIES.includes(a)) problems.push(`unknown allergy code: ${String(a)}`);
    if (seen.has(a)) problems.push(`duplicate allergy: ${String(a)}`);
    seen.add(a);
  }
  return problems;
}

/** Validates the body of POST /api/patients. */
function validatePatientInput(input, today) {
  if (!input || typeof input !== 'object') return ['request body must be a JSON object'];
  return [
    ...validateName(input.name),
    ...validateDateOfBirth(input.dateOfBirth, today),
    ...validateWeight(input.weightKg),
    ...validateEgfr(input.eGFR),
    ...validateAllergies(input.allergies),
  ];
}

/** Validates the body of PATCH /api/patients/:id/clinical (weight / eGFR update). */
function validateClinicalUpdate(input) {
  if (!input || typeof input !== 'object') return ['request body must be a JSON object'];
  const problems = [];
  if (input.weightKg === undefined && input.eGFR === undefined) problems.push('nothing to update');
  if (input.weightKg !== undefined) problems.push(...validateWeight(input.weightKg));
  if (input.eGFR !== undefined) problems.push(...validateEgfr(input.eGFR));
  return problems;
}

function validatePassword(password) {
  if (typeof password !== 'string') return ['password is required'];
  const problems = [];
  if (password.length < LIMITS.passwordMin || password.length > LIMITS.passwordMax) {
    problems.push(`password must be ${LIMITS.passwordMin}-${LIMITS.passwordMax} characters`);
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    problems.push('password must contain at least one letter and one digit');
  }
  return problems;
}

function validateUsername(username) {
  if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
    return ['username must be 3-30 characters: lowercase letters, digits, "." or "_"'];
  }
  return [];
}

const isWholeIn = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isGiven = (v) => v !== undefined && v !== null;

// One check per field (split up for MNT-2: the single function had complexity 22).
const PRESCRIPTION_FIELD_CHECKS = [
  (i) => (Number.isInteger(i.patientId) && i.patientId > 0 ? null : 'patientId must be a positive integer'),
  (i) => (typeof i.drugCode === 'string' && i.drugCode.length > 0 ? null : 'drugCode is required'),
  (i) => (isFiniteNumber(i.doseMg) && i.doseMg > 0 ? null : 'doseMg must be a positive number'),
  (i) => (isWholeIn(i.frequencyHours, 1, 72) ? null : 'frequencyHours must be a whole number between 1 and 72'),
  (i) => (!isGiven(i.totalDoses) || isWholeIn(i.totalDoses, 1, 100) ? null : 'totalDoses must be a whole number between 1 and 100, or omitted'),
  (i) => (!isGiven(i.overrideReason) || isValidOverrideReason(i.overrideReason) ? null : 'overrideReason must be 10-500 characters'),
];

function isValidOverrideReason(reason) {
  return typeof reason === 'string' && reason.trim().length >= 10 && reason.length <= 500;
}

/** Validates the body of POST /api/prescriptions. */
function validatePrescriptionInput(input) {
  if (!input || typeof input !== 'object') return ['request body must be a JSON object'];
  return PRESCRIPTION_FIELD_CHECKS.map((check) => check(input)).filter(Boolean);
}

module.exports = {
  KNOWN_ALLERGIES,
  LIMITS,
  WARD_TIME_ZONE,
  parseIsoDate,
  wardCalendarDate,
  ageInYears,
  validateName,
  validateDateOfBirth,
  validateWeight,
  validateEgfr,
  validateAllergies,
  validatePatientInput,
  validateClinicalUpdate,
  validatePassword,
  validateUsername,
  validatePrescriptionInput,
};
