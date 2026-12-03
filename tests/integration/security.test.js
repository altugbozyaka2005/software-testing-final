'use strict';

/**
 * SECURITY TESTS (integration level) - focus file: src/services/authService.js
 * Requirements: SEC-1..SEC-6, SEC-8, AUD-2
 *
 * Stakeholders behind these: the patient (privacy), the data protection officer
 * (least privilege, no secrets in logs) and IT (lockout, sessions).
 */

const { buildTestApp, DEMO_PASSWORD } = require('../helpers');

let t;
beforeEach(() => {
  t = buildTestApp();
});
const login = (username, password) => t.http().post('/api/auth/login').send({ username, password });

describe('SEC-1 no username enumeration', () => {
  test('unknown user and wrong password give the same status and message', async () => {
    const unknown = await login('nobody.here', 'Whatever123');
    const wrong = await login('dr.hassan', 'Whatever123');
    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(unknown.body.message).toBe(wrong.body.message);
  });
});

describe('SEC-2 account lockout (boundary: 5 failures, 15 minutes)', () => {
  test('4 failures do not lock, the 5th does, and it unlocks after exactly 15 minutes', async () => {
    for (let i = 0; i < 4; i++) await login('rn.smith', 'bad-password-1');
    expect((await login('rn.smith', DEMO_PASSWORD)).status).toBe(200); // 4 failures: still fine (and counter resets)

    for (let i = 0; i < 5; i++) await login('rn.smith', 'bad-password-1');
    const locked = await login('rn.smith', DEMO_PASSWORD);
    expect(locked.status).toBe(401);
    expect(locked.body.message).toMatch(/locked/);

    t.clock.advanceMinutes(14);
    expect((await login('rn.smith', DEMO_PASSWORD)).status).toBe(401);
    t.clock.advanceMinutes(1);
    expect((await login('rn.smith', DEMO_PASSWORD)).status).toBe(200);
  });

  test('an admin can unlock an account straight away', async () => {
    for (let i = 0; i < 5; i++) await login('rn.smith', 'bad-password-1');
    const admin = await t.login('admin');
    const id = t.ctx.repos.users.findByUsername('rn.smith').id;
    expect((await t.as(admin).post(`/api/users/${id}/unlock`)).status).toBe(200);
    expect((await login('rn.smith', DEMO_PASSWORD)).status).toBe(200);
  });
});

describe('SEC-3 role-based access (least privilege)', () => {
  test.each([
    ['admin', 'get', '/api/patients', 403], // ADMIN must NOT see clinical data
    ['admin', 'get', '/api/patients/1/prescriptions', 403],
    ['rn.okafor', 'post', '/api/prescriptions', 403], // only doctors prescribe
    ['ph.patel', 'get', '/api/audit', 403], // only admin reads the audit log
    ['dr.hassan', 'get', '/api/users', 403],
  ])('%s %s %s -> %i', async (user, method, url, status) => {
    const token = await t.login(user);
    expect((await t.as(token)[method](url, {})).status).toBe(status);
  });

  test('no token or a fake token -> 401', async () => {
    expect((await t.http().get('/api/patients')).status).toBe(401);
    expect((await t.http().get('/api/patients').set('Authorization', `Bearer ${'a'.repeat(64)}`)).status).toBe(401);
  });
});

describe('SEC-4 sessions', () => {
  test('a session survives 29 minutes idle but not 30', async () => {
    const token = await t.login('rn.okafor');
    t.clock.advanceMinutes(29);
    expect((await t.as(token).get('/api/patients')).status).toBe(200); // this also refreshes the idle timer
    t.clock.advanceMinutes(30);
    expect((await t.as(token).get('/api/patients')).status).toBe(401);
  });

  test('logout ends the session immediately, and only a hash of the token is stored', async () => {
    const token = await t.login('rn.okafor');
    const stored = t.ctx.db.prepare('SELECT token_hash FROM sessions').all().map((r) => r.token_hash);
    expect(stored).not.toContain(token);
    await t.as(token).post('/api/auth/logout');
    expect((await t.as(token).get('/api/patients')).status).toBe(401);
  });
});

describe('SEC-5 SQL injection', () => {
  test.each(["' OR '1'='1", "'; DROP TABLE patients; --", '%'])('search for %p finds nothing and breaks nothing', async (attack) => {
    const nurse = await t.login('rn.okafor');
    const res = await t.as(nurse).get(`/api/patients?search=${encodeURIComponent(attack)}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(t.ctx.repos.patients.list().length).toBe(6); // table still there
  });

  test("login with username ' OR 1=1 -- is just a failed login", async () => {
    expect((await login("' OR 1=1 --", 'x')).status).toBe(401);
  });
});

describe('SEC-6 safe errors and headers', () => {
  test('security headers are on every response', async () => {
    const res = await t.http().get('/api/health');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('malformed JSON -> 400 without a stack trace; huge body -> 413', async () => {
    const bad = await t.http().post('/api/auth/login').set('Content-Type', 'application/json').send('{"username": ');
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).not.toMatch(/at .*\.js/);
    const big = await t.http().post('/api/auth/login').send({ username: 'x'.repeat(20000) });
    expect(big.status).toBe(413);
  });
});

describe('SEC-8 / AUD-2 secrets never stored in plain text', () => {
  test('passwords are stored as salted scrypt hashes', () => {
    const user = t.ctx.repos.users.findByUsername('dr.hassan');
    expect(user.passwordHash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(user.passwordHash).not.toContain(DEMO_PASSWORD);
  });

  test('a password typed into the USERNAME box does not end up in the audit log or logs (v1 defect D4)', async () => {
    await login('MySecretPassw0rd', 'x');
    const audit = JSON.stringify(t.ctx.repos.audit.list({ limit: 100 }));
    const logs = JSON.stringify(t.logger.records);
    expect(audit).not.toContain('MySecretPassw0rd');
    expect(logs).not.toContain('MySecretPassw0rd');
    expect(audit).toMatch(/unknown:[0-9a-f]{12}/);
  });

  test('weak passwords are rejected when an admin creates an account', async () => {
    const admin = await t.login('admin');
    const res = await t.as(admin).post('/api/users', { username: 'new.nurse', fullName: 'New Nurse', role: 'NURSE', password: 'short1' });
    expect(res.status).toBe(400);
  });
});

describe('FR-8 account management by the admin (rest of authService.js)', () => {
  test('create a valid user, refuse a duplicate, refuse bad role / name', async () => {
    const admin = await t.login('admin');
    const good = { username: 'new.nurse', fullName: 'New Nurse', role: 'NURSE', password: 'LongEnough123' };
    expect((await t.as(admin).post('/api/users', good)).status).toBe(201);
    expect((await t.as(admin).post('/api/users', good)).status).toBe(409);
    expect((await t.as(admin).post('/api/users', { ...good, username: 'other.one', role: 'GOD' })).status).toBe(400);
    expect((await t.as(admin).post('/api/users', { ...good, username: 'other.two', fullName: '  ' })).status).toBe(400);
    expect((await login('new.nurse', 'LongEnough123')).status).toBe(200);
  });

  test('unlocking a user that does not exist is a 404, and the user list shows who is locked', async () => {
    const admin = await t.login('admin');
    expect((await t.as(admin).post('/api/users/999/unlock')).status).toBe(404);
    for (let i = 0; i < 5; i++) await login('rn.smith', 'bad-password-1');
    const smith = (await t.as(admin).get('/api/users')).body.find((u) => u.username === 'rn.smith');
    expect(smith).toMatchObject({ locked: true, failedLogins: 5 });
  });

  test('a non-text username or password is just a failed login, never a crash (v1 defect D8)', async () => {
    expect((await login({ toString: {} }, 'x')).status).toBe(401);
    expect((await login(12345, ['a'])).status).toBe(401);
  });
});
