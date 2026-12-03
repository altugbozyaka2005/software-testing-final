'use strict';

const { badRequest, notFound } = require('../domain/errors');
const { validatePatientInput, validateClinicalUpdate, ageInYears } = require('../domain/validation');

function createPatientService({ repos, clock, audit }) {
  function withAge(patient) {
    return patient && { ...patient, ageYears: ageInYears(patient.dateOfBirth, clock.now()) };
  }

  function list(search) {
    const rows = typeof search === 'string' && search.trim() ? repos.patients.search(search.trim().slice(0, 100)) : repos.patients.list();
    return rows.map(withAge);
  }

  function get(id) {
    const patient = repos.patients.findById(id);
    if (!patient) throw notFound('Patient');
    return withAge(patient);
  }

  function create(actor, input) {
    const problems = validatePatientInput(input, clock.now());
    if (problems.length) throw badRequest('Invalid patient details', problems);
    const patient = repos.patients.create(
      {
        name: input.name.trim(),
        dateOfBirth: input.dateOfBirth,
        weightKg: input.weightKg,
        eGFR: input.eGFR ?? null,
        allergies: input.allergies || [],
        ward: typeof input.ward === 'string' && input.ward.trim() ? input.ward.trim().slice(0, 50) : 'Ward 1',
      },
      clock.now().toISOString(),
    );
    audit.record({ actor, action: 'patient.create', entity: 'patient', entityId: patient.id });
    return withAge(patient);
  }

  function updateClinical(actor, id, input) {
    const before = get(id);
    const problems = validateClinicalUpdate(input);
    if (problems.length) throw badRequest('Invalid clinical update', problems);
    const after = repos.patients.updateClinical(id, input, clock.now().toISOString());
    audit.record({
      actor,
      action: 'patient.updateClinical',
      entity: 'patient',
      entityId: id,
      details: { weightKg: [before.weightKg, after.weightKg], eGFR: [before.eGFR, after.eGFR] },
    });
    return withAge(after);
  }

  return { list, get, create, updateClinical };
}

module.exports = { createPatientService };
