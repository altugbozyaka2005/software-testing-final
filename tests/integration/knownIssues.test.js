'use strict';

/**
 * KNOWN ISSUES found in my code review (docs/LO5_Review_and_CI.md).
 * I froze the application code before the review, so instead of fixing
 * them I recorded each one as an executable test with Jest's `test.failing`:
 *   - while the issue exists, the test body fails, so `test.failing` PASSES;
 *   - when someone fixes the code, the body passes, `test.failing` FAILS, and CI tells them
 *     to turn it into a normal test. So the issue cannot be fixed (or forgotten) silently.
 */

const { checkAdministration } = require('../../src/domain/safetyChecks');
const { DRUGS } = require('../../src/db/seed');
const { buildTestApp } = require('../helpers');

test.failing('R1 (USA-2): a blocked dose 3 h 58 min after the last one should not say "4.0 h ago"', () => {
  const now = new Date('2026-01-15T12:00:00Z');
  const lastDose = new Date(now.getTime() - (4 * 60 - 2) * 60 * 1000).toISOString(); // 3 h 58 min ago
  const [violation] = checkAdministration({
    drug: DRUGS.find((d) => d.code === 'PARA'), prescription: { patientId: 1, doseMg: 1000 }, now,
    scannedPatientId: 1, recentAdministrations: [{ administeredAt: lastDose, doseMg: 1000 }], nurseId: 1,
  });
  expect(violation.rule).toBe('MIN_INTERVAL'); // it IS blocked (correct)...
  expect(violation.message).not.toMatch(/4\.0 h ago; minimum interval is 4 h/); // ...but the message contradicts itself
});

test.failing('R2 (SEC-1): the lockout message should not reveal that a username exists', async () => {
  const t = buildTestApp();
  const login = (username) => t.http().post('/api/auth/login').send({ username, password: 'wrong-pass-1' });
  for (let i = 0; i < 6; i++) {
    await login('rn.smith'); // real account
    await login('rn.nobody'); // does not exist
  }
  const real = await login('rn.smith');
  const fake = await login('rn.nobody');
  expect(real.body.message).toBe(fake.body.message); // real: "Account temporarily locked...", fake: generic
});
