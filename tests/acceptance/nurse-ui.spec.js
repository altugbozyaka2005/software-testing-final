'use strict';

/**
 * UI ACCEPTANCE TESTS (Playwright, real browser) - the nurse at the bedside.
 * The nurse is the user who is busiest and most likely to make a slip, so I
 * acceptance-test their journey through the actual screens in both UI variants:
 *   A: type wristband -> "Give dose"
 *   B: type wristband -> "Review" -> read-back "Give X mg Y to Z?" -> "Confirm and give"
 * Run with SCREENSHOTS=1 to save the screens used in my usability walkthrough (docs/images).
 */

const { test, expect } = require('@playwright/test');

const PASSWORD = 'WardRx-demo-2026';
const shot = async (page, name) => {
  if (process.env.SCREENSHOTS === '1') await page.screenshot({ path: `docs/images/${name}.png` });
};

async function signIn(page, username, variant) {
  await page.goto(`/?variant=${variant}`);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

// Arrange through the API: a new patient with a verified paracetamol prescription.
async function patientWithVerifiedPara(request, name, doseMg) {
  const token = async (u) => ({ Authorization: `Bearer ${(await (await request.post('/api/auth/login', { data: { username: u, password: PASSWORD } })).json()).token}` });
  const doctor = await token('dr.hassan');
  const patient = await (await request.post('/api/patients', { headers: doctor, data: { name, dateOfBirth: '1985-04-04', weightKg: 75, eGFR: 90 } })).json();
  const rx = await (await request.post('/api/prescriptions', { headers: doctor, data: { patientId: patient.id, drugCode: 'PARA', doseMg, frequencyHours: 6 } })).json();
  await request.post(`/api/prescriptions/${rx.id}/verify`, { headers: await token('ph.patel') });
  return patient;
}

test('Variant A: nurse scans the wrong wristband, sees why, then gives the dose to the right patient', async ({ page, request }) => {
  const patient = await patientWithVerifiedPara(request, 'Alice Acceptance', 1000);
  await signIn(page, 'rn.okafor', 'A');
  await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible();
  await shot(page, 'patient-list');
  await page.getByRole('link', { name: 'Alice Acceptance' }).click();
  await page.getByRole('button', { name: /Give dose Paracetamol/ }).click();
  await shot(page, 'variantA-form');

  await page.getByLabel(/wristband/).fill('1'); // slip: a different patient's band
  await page.getByRole('button', { name: 'Give dose' }).click();
  await expect(page.getByText(/wristband does not match/i)).toBeVisible();
  await shot(page, 'variantA-wrong-patient');

  await page.getByLabel(/wristband/).fill(String(patient.id));
  await page.getByRole('button', { name: 'Give dose' }).click();
  await expect(page.getByText(/Recorded: 1000 mg Paracetamol/)).toBeVisible();
});

test('Variant B: nurse sees a read-back of drug, dose and patient before confirming', async ({ page, request }) => {
  const patient = await patientWithVerifiedPara(request, 'Bob Bedside', 500);
  await signIn(page, 'rn.okafor', 'B');
  await expect(page.getByText('UI B')).toBeVisible();
  await page.getByRole('link', { name: 'Bob Bedside' }).click();
  await page.getByRole('button', { name: /Give dose Paracetamol/ }).click();
  await page.getByLabel(/wristband/).fill(String(patient.id));
  await page.getByRole('button', { name: 'Review' }).click();
  await expect(page.getByText(`Give 500 mg Paracetamol to Bob Bedside (ID ${patient.id})?`)).toBeVisible();
  await shot(page, 'variantB-readback');
  await page.getByRole('button', { name: 'Confirm and give' }).click();
  await expect(page.getByText(/Recorded: 500 mg/)).toBeVisible();
});

test('Keyboard only: a user can sign in without a mouse (basic accessibility)', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Username').focus();
  await page.keyboard.type('rn.okafor');
  await page.keyboard.press('Tab');
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible();
});
