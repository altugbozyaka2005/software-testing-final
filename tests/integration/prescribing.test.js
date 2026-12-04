'use strict';

/**
 * INTEGRATION TESTS - the prescribing workflow through HTTP + services + real (in-memory) DB.
 * Requirements: FR-4, FR-5, FR-6, SAF-1, SAF-5, SAF-7, SAF-8, AUD-1
 *
 * The unit tests already prove each rule in isolation. Here I check that the pieces are
 * WIRED together correctly: route -> permission -> validation -> dose calculator ->
 * safety checks -> state machine -> database -> audit log + metrics.
 */

const { buildTestApp } = require('../helpers');

const JOHN = 1; // adult, no allergies
const SAM = 4; // penicillin allergy
const para = { patientId: JOHN, drugCode: 'PARA', doseMg: 1000, frequencyHours: 6 };

let t, doctor, pharmacist, nurse;
beforeEach(async () => {
  t = buildTestApp();
  [doctor, pharmacist, nurse] = await Promise.all([t.login('dr.hassan'), t.login('ph.patel'), t.login('rn.okafor')]);
});

async function verifiedPrescription(body = para) {
  const created = await t.as(doctor).post('/api/prescriptions', body);
  expect(created.status).toBe(201);
  const verified = await t.as(pharmacist).post(`/api/prescriptions/${created.body.id}/verify`);
  expect(verified.body.state).toBe('VERIFIED');
  return created.body.id;
}

test('happy path: doctor prescribes, pharmacist verifies, nurse gives a dose, it shows in the record', async () => {
  const id = await verifiedPrescription();
  const given = await t.as(nurse).post(`/api/prescriptions/${id}/administer`, { scannedPatientId: JOHN });
  expect(given.status).toBe(201);

  const mar = await t.as(nurse).get(`/api/patients/${JOHN}/administrations`);
  expect(mar.body).toHaveLength(1);
  expect(mar.body[0]).toMatchObject({ doseMg: 1000, drugCode: 'PARA' });

  // AUD-1: each step left a trace in the audit log
  const actions = t.ctx.repos.audit.list({ limit: 50 }).map((a) => a.action);
  expect(actions).toEqual(expect.arrayContaining(['prescription.create', 'prescription.verify', 'prescription.administer']));
});

test('SAF-1 allergy BLOCK reaches the API as 422, is audited and counted', async () => {
  const res = await t.as(doctor).post('/api/prescriptions', { patientId: SAM, drugCode: 'AMOX', doseMg: 500, frequencyHours: 8 });
  expect(res.status).toBe(422);
  expect(res.body.details.violations[0].rule).toBe('ALLERGY');
  expect(t.ctx.metrics.getCounter('safety_blocks_total', { rule: 'ALLERGY' })).toBe(1);
  expect(t.ctx.repos.audit.list({ action: 'prescription.create' })[0].outcome).toBe('BLOCKED');
});

test('SAF-9 an override reason cannot get past a BLOCK', async () => {
  const res = await t.as(doctor).post('/api/prescriptions', { patientId: SAM, drugCode: 'AMOX', doseMg: 500, frequencyHours: 8, overrideReason: 'I really want to give this' });
  expect(res.status).toBe(422);
});

test('FR-4 a WARN needs an override reason (409 first, 201 with a reason)', async () => {
  const highDose = { ...para, doseMg: 1000, frequencyHours: 6 };
  await verifiedPrescription(highDose); // first paracetamol prescription
  const duplicate = await t.as(doctor).post('/api/prescriptions', highDose);
  expect(duplicate.status).toBe(409);
  expect(duplicate.body.error).toBe('OVERRIDE_REQUIRED');

  const withReason = await t.as(doctor).post('/api/prescriptions', { ...highDose, overrideReason: 'Replacing the old order' });
  expect(withReason.status).toBe(201);
  expect(withReason.body.overrideReason).toBe('Replacing the old order');
});

test('SAF-5 minimum interval is enforced in real time (FakeClock moves forward)', async () => {
  const id = await verifiedPrescription();
  // the nurse logs in again each time: after hours of idle time the session has expired (SEC-4)
  const give = async () => t.as(await t.login('rn.okafor')).post(`/api/prescriptions/${id}/administer`, { scannedPatientId: JOHN });
  expect((await give()).status).toBe(201);
  t.clock.advanceHours(3);
  expect((await give()).status).toBe(422); // 3 h later - too soon
  t.clock.advanceHours(1);
  expect((await give()).status).toBe(201); // 4 h later - allowed
});

test('SAF-7 wristband: wrong patient is a 422 BLOCK, a non-number is a 400 (no type coercion)', async () => {
  const id = await verifiedPrescription();
  const wrong = await t.as(nurse).post(`/api/prescriptions/${id}/administer`, { scannedPatientId: 2 });
  expect(wrong.status).toBe(422);
  for (const bad of ['1', true, [1], 1.5]) {
    const res = await t.as(nurse).post(`/api/prescriptions/${id}/administer`, { scannedPatientId: bad });
    expect(res.status).toBe(400);
  }
});

test('SAF-8 morphine needs a second nurse with a correct password', async () => {
  const id = await verifiedPrescription({ patientId: JOHN, drugCode: 'MORPH', doseMg: 10, frequencyHours: 4 });
  const url = `/api/prescriptions/${id}/administer`;
  expect((await t.as(nurse).post(url, { scannedPatientId: JOHN })).status).toBe(422);
  expect((await t.as(nurse).post(url, { scannedPatientId: JOHN, witnessUsername: 'rn.smith', witnessPassword: 'wrong-pass-1' })).status).toBe(401);
  const ok = await t.as(nurse).post(url, { scannedPatientId: JOHN, witnessUsername: 'rn.smith', witnessPassword: 'WardRx-demo-2026' });
  expect(ok.status).toBe(201);
  expect(ok.body.administration.witnessId).not.toBeNull();
});

test('FR-5 the state machine is enforced through the API (403 wrong role, 409 wrong state)', async () => {
  const created = await t.as(doctor).post('/api/prescriptions', para);
  const id = created.body.id;
  expect((await t.as(nurse).post(`/api/prescriptions/${id}/verify`)).status).toBe(403);
  expect((await t.as(nurse).post(`/api/prescriptions/${id}/administer`, { scannedPatientId: JOHN })).status).toBe(409);
  expect((await t.as(doctor).post(`/api/prescriptions/${id}/cancel`)).body.state).toBe('CANCELLED');
  expect((await t.as(pharmacist).post(`/api/prescriptions/${id}/verify`)).status).toBe(409);
});
