'use strict';

/**
 * Seed data: formulary, staff accounts and example patients.
 * The patients are chosen so that each one exercises a different rule
 * (child dosing, renal impairment, allergy, unknown eGFR, leap-day birthday...).
 *
 * DISCLAIMER: drug values are simplified teaching numbers, not clinical guidance.
 */

const { hashPassword } = require('../services/passwords');

// Demo password for every seeded account (local development only).
const DEMO_PASSWORD = 'WardRx-demo-2026';

const DRUGS = [
  { code: 'PARA', name: 'Paracetamol', adultDoseMg: 1000, mgPerKg: 15, maxSingleDoseMg: 1000, maxDailyMg: 4000, minIntervalHours: 4, doseIncrementMg: 10, renalPolicy: 'none', allergyClass: 'paracetamol', minAgeYears: 0, controlled: false },
  { code: 'IBU', name: 'Ibuprofen', adultDoseMg: 400, mgPerKg: 10, maxSingleDoseMg: 800, maxDailyMg: 2400, minIntervalHours: 6, doseIncrementMg: 10, renalPolicy: 'avoid', allergyClass: 'nsaid', minAgeYears: 1, controlled: false },
  { code: 'AMOX', name: 'Amoxicillin', adultDoseMg: 500, mgPerKg: 15, maxSingleDoseMg: 1000, maxDailyMg: 3000, minIntervalHours: 8, doseIncrementMg: 25, renalPolicy: 'reduce', allergyClass: 'penicillin', minAgeYears: 0, controlled: false },
  { code: 'MORPH', name: 'Morphine', adultDoseMg: 10, mgPerKg: 0.1, maxSingleDoseMg: 20, maxDailyMg: 120, minIntervalHours: 4, doseIncrementMg: 0.5, renalPolicy: 'reduce', allergyClass: 'opioid', minAgeYears: 1, controlled: true },
  { code: 'GENT', name: 'Gentamicin', adultDoseMg: 350, mgPerKg: 5, maxSingleDoseMg: 480, maxDailyMg: 480, minIntervalHours: 24, doseIncrementMg: 10, renalPolicy: 'avoid', allergyClass: 'aminoglycoside', minAgeYears: 0, controlled: false },
];

const USERS = [
  { username: 'dr.hassan', fullName: 'Dr Amira Hassan', role: 'DOCTOR' },
  { username: 'dr.reid', fullName: 'Dr Tom Reid', role: 'DOCTOR' },
  { username: 'ph.patel', fullName: 'Priya Patel (Pharmacist)', role: 'PHARMACIST' },
  { username: 'rn.okafor', fullName: 'Nurse Chidi Okafor', role: 'NURSE' },
  { username: 'rn.smith', fullName: 'Nurse Alex Smith', role: 'NURSE' },
  { username: 'admin', fullName: 'System Administrator', role: 'ADMIN' },
];

const PATIENTS = [
  { name: 'John Adult', dateOfBirth: '1980-05-14', weightKg: 80, eGFR: 95, allergies: [], ward: 'Ward 1' },
  { name: 'Lily Child', dateOfBirth: '2019-03-02', weightKg: 20, eGFR: 110, allergies: [], ward: 'Paediatrics' },
  { name: "Mary O'Brien", dateOfBirth: '1941-11-30', weightKg: 58, eGFR: 25, allergies: ['nsaid'], ward: 'Ward 1' },
  { name: 'Sam Penicillin', dateOfBirth: '1995-07-21', weightKg: 72, eGFR: 88, allergies: ['penicillin'], ward: 'Ward 2' },
  { name: 'Baby Noor', dateOfBirth: '2025-10-01', weightKg: 7.2, eGFR: null, allergies: [], ward: 'Paediatrics' },
  { name: 'Leap Day Lee', dateOfBirth: '2008-02-29', weightKg: 49.5, eGFR: 45, allergies: ['latex'], ward: 'Ward 2' },
];

/**
 * Inserts seed data into an empty database.
 * @param {object} repos  from createRepositories(db)
 * @param {Date} now
 * @param {object} options { password } lets tests use a different password
 */
function seed(repos, now = new Date(), { password = DEMO_PASSWORD } = {}) {
  const nowIso = now.toISOString();
  if (repos.drugs.list().length === 0) DRUGS.forEach((d) => repos.drugs.create(d));
  if (repos.users.list().length === 0) {
    // Hash once and reuse: scrypt is deliberately slow.
    const passwordHash = hashPassword(password);
    USERS.forEach((u) => repos.users.create({ ...u, passwordHash, createdAt: nowIso }));
  }
  if (repos.patients.list().length === 0) PATIENTS.forEach((p) => repos.patients.create(p, nowIso));
}

module.exports = { seed, DRUGS, USERS, PATIENTS, DEMO_PASSWORD };
