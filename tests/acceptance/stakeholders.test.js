'use strict';

/**
 * ACCEPTANCE TESTS - one user story per stakeholder, written as Given / When / Then.
 * These check the system does what each stakeholder NEEDS, in their language,
 * rather than checking a single function. (The UI version for the nurse is in nurse-ui.spec.js.)
 */

const { buildTestApp } = require('../helpers');

let t;
beforeEach(() => {
  t = buildTestApp();
});

async function verifiedPara(patientId = 1) {
  const doctor = await t.login('dr.hassan');
  const pharmacist = await t.login('ph.patel');
  const rx = await t.as(doctor).post('/api/prescriptions', { patientId, drugCode: 'PARA', doseMg: 1000, frequencyHours: 6 });
  await t.as(pharmacist).post(`/api/prescriptions/${rx.body.id}/verify`);
  return rx.body.id;
}

test('PATIENT: "I am never given a drug I am allergic to, whoever asks and whatever reason they give"', async () => {
  // Given Sam is allergic to penicillin
  const doctor = await t.login('dr.hassan');
  // When a doctor tries to prescribe amoxicillin, even with an override reason
  const res = await t.as(doctor).post('/api/prescriptions', { patientId: 4, drugCode: 'AMOX', doseMg: 500, frequencyHours: 8, overrideReason: 'Patient says it is fine now' });
  // Then it is refused and nothing is saved
  expect(res.status).toBe(422);
  expect(t.ctx.repos.prescriptions.listForPatient(4)).toHaveLength(0);
});

test('DOCTOR: "I get a safe recommended dose for a child so I do not calculate by hand"', async () => {
  // Given Lily is 6 years old and 20 kg
  const doctor = await t.login('dr.hassan');
  // When I ask for a paracetamol dose
  const preview = await t.as(doctor).post('/api/dose-preview', { patientId: 2, drugCode: 'PARA' });
  // Then I get a weight-based dose (20 kg x 15 mg/kg) and a safe interval
  expect(preview.body.recommended).toMatchObject({ basis: 'weight', doseMg: 300 });
  expect(preview.body.suggestedFrequencyHours).toBeGreaterThanOrEqual(4);
});

test('PHARMACIST: "I can see why the doctor overrode a warning before I verify it"', async () => {
  // Given a doctor overrode the "duplicate therapy" warning with a reason
  await verifiedPara();
  const doctor = await t.login('dr.hassan');
  const second = await t.as(doctor).post('/api/prescriptions', { patientId: 1, drugCode: 'PARA', doseMg: 500, frequencyHours: 6, overrideReason: 'Changing to a lower dose' });
  // When I open the prescription
  const pharmacist = await t.login('ph.patel');
  const seen = await t.as(pharmacist).get(`/api/prescriptions/${second.body.id}`);
  // Then I see the warning and the reason, and I am allowed to verify it
  expect(seen.body.overrideReason).toBe('Changing to a lower dose');
  expect(seen.body.warnings.map((w) => w.rule)).toContain('DUPLICATE_THERAPY');
  expect(seen.body.allowedActions).toContain('verify');
});

test('NURSE: "When a dose is refused, the message tells me why, with the numbers" (USA-2)', async () => {
  // Given a dose was given 3 hours ago
  const id = await verifiedPara();
  const nurse = await t.login('rn.okafor');
  await t.as(nurse).post(`/api/prescriptions/${id}/administer`, { scannedPatientId: 1 });
  t.clock.advanceHours(3);
  // When I try to give the next one
  const again = await t.as(await t.login('rn.okafor')).post(`/api/prescriptions/${id}/administer`, { scannedPatientId: 1 });
  // Then I am told in plain language how long ago and what the minimum is
  expect(again.status).toBe(422);
  expect(again.body.details.violations[0].message).toBe('Last dose was 3.0 h ago; minimum interval is 4 h');
});

test('IT ADMIN: "I can unlock a nurse who locked themselves out, and it is recorded"', async () => {
  // Given nurse Smith typed a wrong password 5 times
  for (let i = 0; i < 5; i++) await t.http().post('/api/auth/login').send({ username: 'rn.smith', password: 'wrong-pass-1' });
  // When I unlock the account
  const admin = await t.login('admin');
  const id = t.ctx.repos.users.findByUsername('rn.smith').id;
  await t.as(admin).post(`/api/users/${id}/unlock`);
  // Then the nurse can sign in, and the audit log shows who unlocked it
  expect((await t.http().post('/api/auth/login').send({ username: 'rn.smith', password: 'WardRx-demo-2026' })).status).toBe(200);
  const audit = await t.as(admin).get('/api/audit?action=user.unlock');
  expect(audit.body[0]).toMatchObject({ actorUsername: 'admin', entityId: String(id) });
});

test('CLINICAL SAFETY OFFICER: "Every safety block is logged with who, when and which rule"', async () => {
  const doctor = await t.login('dr.hassan');
  await t.as(doctor).post('/api/prescriptions', { patientId: 3, drugCode: 'IBU', doseMg: 400, frequencyHours: 8 }); // NSAID allergy + kidneys
  const admin = await t.login('admin');
  const blocked = (await t.as(admin).get('/api/audit?action=prescription.create')).body.filter((a) => a.outcome === 'BLOCKED');
  expect(blocked).toHaveLength(1);
  expect(blocked[0].actorUsername).toBe('dr.hassan');
  expect(blocked[0].ts).toBe('2026-01-15T09:00:00.000Z');
  expect(blocked[0].details.violations.map((v) => v.rule)).toEqual(expect.arrayContaining(['ALLERGY', 'RENAL_CONTRAINDICATION']));
});

test('USABILITY RESEARCHER: "Each task attempt is recorded with its UI variant, so A and B can be compared"', async () => {
  const nurse = await t.login('rn.okafor');
  const event = { variant: 'B', task: 'administer', durationMs: 41000, success: true, errorCount: 0, steps: [{ name: 'form_opened', atMs: 0 }, { name: 'review_shown', atMs: 9000 }, { name: 'done', atMs: 41000 }] };
  expect((await t.as(nurse).post('/api/ux-events', event)).status).toBe(201);
  expect((await t.as(nurse).post('/api/ux-events', { ...event, variant: 'C' })).status).toBe(400); // junk data is refused
  const admin = await t.login('admin');
  const stored = (await t.as(admin).get('/api/ux-events')).body;
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ variant: 'B', task: 'administer', durationMs: 41000 });
});
