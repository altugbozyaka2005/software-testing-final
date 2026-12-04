'use strict';

/**
 * Orchestrates the prescription workflow. This is the main INTEGRATION point:
 * validation -> dose calculation -> safety checks -> state machine ->
 * repositories -> audit + metrics + invariants.
 */

const { badRequest, notFound, forbidden, conflict, safetyBlock } = require('../domain/errors');
const { validatePrescriptionInput } = require('../domain/validation');
const { calculateRecommendedDose, suggestFrequencyHours } = require('../domain/doseCalculator');
const { checkPrescription, checkAdministration, smallestGapHours, hasBlock, hasWarn } = require('../domain/safetyChecks');
const { STATES, EVENTS, nextState, allowedEvents } = require('../domain/prescriptionStateMachine');
const { transaction } = require('../db/database');

const HOUR_MS = 60 * 60 * 1000;

function createPrescriptionService({ db, repos, clock, audit, metrics, invariant, patients, auth }) {
  function getDrug(code) {
    // The SQLite driver reads an array or object argument as NAMED parameters,
    // so an unchecked drugCode such as [0] reached the database and caused a
    // 500 (defect D9, found by the T-7 fuzzer).
    if (typeof code !== 'string') throw badRequest('Invalid request', ['drugCode must be a string']);
    const drug = repos.drugs.findByCode(code);
    if (!drug) throw badRequest('Unknown drug', [`drugCode ${String(code)} is not in the formulary`]);
    return drug;
  }

  function getPrescription(id) {
    const p = repos.prescriptions.findById(id);
    if (!p) throw notFound('Prescription');
    return p;
  }

  function decorate(p, role) {
    const drug = repos.drugs.findByCode(p.drugCode);
    return {
      ...p,
      drugName: drug ? drug.name : p.drugCode,
      controlled: drug ? drug.controlled : false,
      administeredCount: repos.administrations.countForPrescription(p.id),
      allowedActions: role ? allowedEvents(p.state, role) : [],
    };
  }

  function recordBlocks(actor, action, entity, entityId, violations) {
    for (const x of violations.filter((y) => y.severity === 'BLOCK')) metrics.increment('safety_blocks_total', { rule: x.rule });
    audit.record({ actor, action, entity, entityId, outcome: 'BLOCKED', details: { violations } });
  }

  /** Recommended dose + warnings for a patient/drug pair (used by the prescribing UI). */
  function previewDose(patientId, drugCode) {
    const patient = patients.get(patientId);
    const drug = getDrug(drugCode);
    const recommended = calculateRecommendedDose(drug, patient);
    const suggestedFrequencyHours = recommended.contraindicated ? null : suggestFrequencyHours(drug, recommended.doseMg);
    return { patientId: patient.id, drug, recommended, suggestedFrequencyHours };
  }

  function listForPatient(patientId, role) {
    patients.get(patientId); // 404 if missing
    return repos.prescriptions.listForPatient(patientId).map((p) => decorate(p, role));
  }

  function get(id, role) {
    return decorate(getPrescription(id), role);
  }

  /** Doctor creates a prescription. BLOCK violations refuse it; WARN violations need overrideReason. */
  function create(actor, input) {
    const problems = validatePrescriptionInput(input);
    if (problems.length) throw badRequest('Invalid prescription', problems);

    const patient = patients.get(input.patientId);
    const drug = getDrug(input.drugCode);
    const recommended = calculateRecommendedDose(drug, patient);
    const violations = checkPrescription({
      drug,
      patient,
      doseMg: input.doseMg,
      frequencyHours: input.frequencyHours,
      recommended,
      activePrescriptions: repos.prescriptions.listActiveForPatient(patient.id),
    });

    if (hasBlock(violations)) {
      recordBlocks(actor, 'prescription.create', 'patient', patient.id, violations);
      throw safetyBlock(violations);
    }
    const overrideReason = input.overrideReason ? input.overrideReason.trim() : null;
    const warnRules = violations.filter((x) => x.severity === 'WARN').map((x) => x.rule);
    if (warnRules.length && !overrideReason) {
      // I-1: count warnings per rule each time they are shown to the prescriber...
      for (const rule of warnRules) metrics.increment('safety_warnings_total', { rule });
      throw conflict('OVERRIDE_REQUIRED', 'Warnings must be acknowledged with an overrideReason', { violations });
    }

    const created = repos.prescriptions.create(
      {
        patientId: patient.id,
        drugCode: drug.code,
        doseMg: input.doseMg,
        frequencyHours: input.frequencyHours,
        totalDoses: input.totalDoses ?? null,
        state: STATES.PRESCRIBED,
        prescriberId: actor.id,
        overrideReason: hasWarn(violations) ? overrideReason : null,
        warnings: violations,
      },
      clock.now().toISOString(),
    );
    audit.record({ actor, action: 'prescription.create', entity: 'prescription', entityId: created.id, details: { drugCode: drug.code, doseMg: input.doseMg, warnings: violations.map((x) => x.rule) } });
    metrics.increment('prescriptions_created_total');
    // ...and each time one is overridden. overrides / warnings per rule is the
    // override rate: a rule that is almost always overridden causes alert fatigue.
    for (const rule of warnRules) metrics.increment('safety_overrides_total', { rule });
    return decorate(created, actor.role);
  }

  /** verify / suspend / resume / complete / cancel */
  function transition(actor, id, event) {
    if (![EVENTS.VERIFY, EVENTS.SUSPEND, EVENTS.RESUME, EVENTS.COMPLETE, EVENTS.CANCEL].includes(event)) {
      throw badRequest('Unknown action', [`${String(event)} is not a valid action`]);
    }
    const p = getPrescription(id);
    const result = nextState(p.state, event, { role: actor.role });
    if (!result.ok) {
      audit.record({ actor, action: `prescription.${event}`, entity: 'prescription', entityId: id, outcome: 'REJECTED', details: { from: p.state, reason: result.reason } });
      if (result.reason === 'ROLE_NOT_ALLOWED') throw forbidden(`A ${actor.role} cannot ${event} a prescription`);
      throw conflict('INVALID_TRANSITION', `Cannot ${event} a prescription that is ${p.state}`);
    }
    const verifierId = event === EVENTS.VERIFY ? actor.id : undefined;
    const updated = repos.prescriptions.updateState(id, result.to, clock.now().toISOString(), verifierId);
    audit.record({ actor, action: `prescription.${event}`, entity: 'prescription', entityId: id, details: { from: p.state, to: result.to } });
    return decorate(updated, actor.role);
  }

  /**
   * Nurse administers one dose.
   * body: { scannedPatientId, witnessUsername?, witnessPassword? }
   */
  function administer(actor, id, body = {}) {
    const p = getPrescription(id);
    const drug = getDrug(p.drugCode);
    const now = clock.now();

    const fsm = nextState(p.state, EVENTS.ADMINISTER, {
      role: actor.role,
      administeredCount: repos.administrations.countForPrescription(p.id),
      totalDoses: p.totalDoses,
    });
    if (!fsm.ok) {
      audit.record({ actor, action: 'prescription.administer', entity: 'prescription', entityId: id, outcome: 'REJECTED', details: { from: p.state, reason: fsm.reason } });
      if (fsm.reason === 'ROLE_NOT_ALLOWED') throw forbidden(`A ${actor.role} cannot administer medication`);
      throw conflict('INVALID_TRANSITION', `Cannot administer a prescription that is ${p.state}`);
    }

    // SAF-7 / defect D6: the wristband ID must be a real patient number. It used
    // to go through Number(), so true, [1], " 1 " and "1e0" all became 1 and
    // satisfied the right-patient check. Checked after the role/state check (so
    // other roles still get 403) and before the witness password is checked.
    const scannedPatientId = body.scannedPatientId;
    if (!Number.isInteger(scannedPatientId) || scannedPatientId < 1) {
      audit.record({ actor, action: 'prescription.administer', entity: 'prescription', entityId: id, outcome: 'REJECTED', details: { reason: 'invalid_wristband_id' } });
      throw badRequest('Invalid wristband scan', ['scannedPatientId must be a whole patient number (1 or more)']);
    }

    let witness = null;
    if (drug.controlled && body.witnessUsername) {
      witness = auth.verifyCredentials(body.witnessUsername, body.witnessPassword, 'witness');
    }

    const since = new Date(now.getTime() - 24 * HOUR_MS).toISOString();
    const recent = repos.administrations.listForPatientDrugSince(p.patientId, p.drugCode, since);
    const violations = checkAdministration({
      drug,
      prescription: p,
      now,
      scannedPatientId,
      recentAdministrations: recent,
      witness: witness && { id: witness.id, role: witness.role },
      nurseId: actor.id,
    });
    if (hasBlock(violations)) {
      recordBlocks(actor, 'prescription.administer', 'prescription', id, violations);
      throw safetyBlock(violations);
    }

    const record = transaction(db, () => {
      const admin = repos.administrations.create({
        prescriptionId: p.id,
        patientId: p.patientId,
        drugCode: p.drugCode,
        doseMg: p.doseMg,
        nurseId: actor.id,
        witnessId: witness ? witness.id : null,
        administeredAt: now.toISOString(),
      });
      if (fsm.to !== p.state) repos.prescriptions.updateState(p.id, fsm.to, now.toISOString());
      return admin;
    });

    // Instrumentation: runtime safety invariants re-checked on the stored data
    // AFTER recording the dose. If one fails, a safety check above has a bug
    // (or the history was written by some other path).
    const history = repos.administrations.listForPatientDrugSince(p.patientId, p.drugCode, since);
    const after = history
      .filter((a) => new Date(a.administeredAt).getTime() > now.getTime() - 24 * HOUR_MS)
      .reduce((sum, a) => sum + a.doseMg, 0);
    invariant(after <= drug.maxDailyMg, 'daily_dose_within_limit', { prescriptionId: p.id, totalMg: after, maxDailyMg: drug.maxDailyMg });
    // I-2 (SAF-5): no two doses of this drug in the last 24 h closer than the minimum interval.
    const gap = smallestGapHours(history);
    invariant(gap === null || gap >= drug.minIntervalHours, 'min_interval_respected', { prescriptionId: p.id, smallestGapHours: gap, minIntervalHours: drug.minIntervalHours });

    audit.record({ actor, action: 'prescription.administer', entity: 'prescription', entityId: id, details: { doseMg: p.doseMg, witnessId: record.witnessId, newState: fsm.to } });
    metrics.increment('administrations_total', { drug: drug.code });
    return { administration: record, prescription: get(id, actor.role) };
  }

  function administrationsForPatient(patientId) {
    patients.get(patientId);
    return repos.administrations.listForPatient(patientId);
  }

  return { previewDose, listForPatient, get, create, transition, administer, administrationsForPatient };
}

module.exports = { createPrescriptionService };
