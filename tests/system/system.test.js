'use strict';

/**
 * SYSTEM TESTS (black box) - start the REAL server (`node src/server.js`) as a separate
 * process and only talk to it over HTTP, like a browser or another hospital system would.
 * Nothing inside the app is injected or mocked here.
 * Requirements: REL-1, REL-3, PERF-1 (simplified), FR-1..FR-6 end to end, SEC-6
 */

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 4100 + Math.floor(Math.random() * 500);
const BASE = `http://localhost:${PORT}`;
let server;

async function call(method, url, body, token) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON (e.g. the HTML page) */ }
  return { status: res.status, body: json, text, headers: res.headers };
}
const login = async (u) => (await call('POST', '/api/auth/login', { username: u, password: 'WardRx-demo-2026' })).body.token;

beforeAll(async () => {
  server = spawn(process.execPath, ['src/server.js'], {
    env: { ...process.env, PORT: String(PORT), DB_FILE: ':memory:', LOG_LEVEL: 'silent', STRICT_INVARIANTS: '1' },
  });
  // wait until /api/health answers (max ~10 s)
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}, 15000);

afterAll(() => server && server.kill());

test('REL-3 health check and the web UI are served', async () => {
  expect((await call('GET', '/api/health')).body).toEqual({ status: 'ok' });
  const page = await call('GET', '/');
  expect(page.status).toBe(200);
  expect(page.text).toMatch(/<html/i);
  expect(page.headers.get('content-security-policy')).toBeTruthy();
});

test('end-to-end: search patient -> dose preview -> prescribe suggested dose -> verify -> give', async () => {
  const [doctor, pharmacist, nurse] = await Promise.all([login('dr.hassan'), login('ph.patel'), login('rn.okafor')]);

  const found = await call('GET', '/api/patients?search=Lily', undefined, doctor);
  const lily = found.body[0];
  expect(lily.name).toBe('Lily Child');

  // the doctor accepts what the system suggests - this must never be blocked (v1 defect D2)
  const preview = await call('POST', '/api/dose-preview', { patientId: lily.id, drugCode: 'PARA' }, doctor);
  expect(preview.body.recommended.basis).toBe('weight');
  const rx = await call('POST', '/api/prescriptions', {
    patientId: lily.id, drugCode: 'PARA', doseMg: preview.body.recommended.doseMg, frequencyHours: preview.body.suggestedFrequencyHours,
  }, doctor);
  expect(rx.status).toBe(201);

  expect((await call('POST', `/api/prescriptions/${rx.body.id}/verify`, {}, pharmacist)).status).toBe(200);
  const given = await call('POST', `/api/prescriptions/${rx.body.id}/administer`, { scannedPatientId: lily.id }, nurse);
  expect(given.status).toBe(201);
});

test('REL-1 robustness: a batch of nasty requests never gives a 500 and the server stays up', async () => {
  const nurse = await login('rn.okafor');
  const nasty = [
    ['POST', '/api/auth/login', '{"username":'],
    ['POST', '/api/auth/login', { username: { toString: {} }, password: [] }],
    ['POST', '/api/auth/login', 'null'],
    ['GET', '/api/patients/abc'],
    ['GET', '/api/patients/-1'],
    ['GET', '/api/patients/99999'],
    ['POST', '/api/patients', { name: '<script>alert(1)</script>', dateOfBirth: '2030-01-01', weightKg: -5 }],
    ['POST', '/api/prescriptions/1/administer', { scannedPatientId: '1 OR 1=1' }],
    ['POST', '/api/prescriptions/1/fly', {}],
    ['GET', '/api/does-not-exist'],
  ];
  for (const [method, url, body] of nasty) {
    const res = await call(method, url, body, nurse);
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  }
  expect((await call('GET', '/api/health')).status).toBe(200);
});

test('PERF-1 (simplified): 200 reads with 20 at a time, p95 latency under 200 ms, no errors', async () => {
  const nurse = await login('rn.okafor');
  const times = [];
  let errors = 0;
  for (let batch = 0; batch < 10; batch++) {
    await Promise.all(Array.from({ length: 20 }, async () => {
      const start = performance.now();
      const res = await call('GET', '/api/patients/1/prescriptions', undefined, nurse);
      times.push(performance.now() - start);
      if (res.status !== 200) errors++;
    }));
  }
  times.sort((a, b) => a - b);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const sd = Math.sqrt(times.reduce((a, b) => a + (b - mean) ** 2, 0) / (times.length - 1));
  const stats = {
    requests: times.length, errors,
    meanMs: +mean.toFixed(2), sdMs: +sd.toFixed(2),
    ci95Ms: [+(mean - 1.96 * sd / Math.sqrt(times.length)).toFixed(2), +(mean + 1.96 * sd / Math.sqrt(times.length)).toFixed(2)],
    p50Ms: +times[Math.floor(0.5 * times.length)].toFixed(2),
    p95Ms: +times[Math.ceil(0.95 * times.length) - 1].toFixed(2),
    maxMs: +times[times.length - 1].toFixed(2),
  };
  fs.mkdirSync('reports', { recursive: true });
  fs.writeFileSync(path.join('reports', 'performance.json'), JSON.stringify(stats, null, 2));
  console.log('PERF-1', stats);

  expect(errors).toBe(0);
  expect(stats.p95Ms).toBeLessThan(200);
});
