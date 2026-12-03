'use strict';

/**
 * Test scaffolding shared by the integration and acceptance tests.
 *
 * createApp() lets me inject everything, so each test file gets:
 *   - a fresh in-memory SQLite database with the seed data
 *   - a FakeClock I can move forward (no real waiting for "4 hours later")
 *   - a silent logger that still captures log records so I can inspect them
 *   - strict invariants: if a runtime safety assertion fails, the test fails
 */

const request = require('supertest');
const { createApp } = require('../src/app');
const { FakeClock } = require('../src/clock');
const { createLogger } = require('../src/instrumentation/logger');
const { DEMO_PASSWORD } = require('../src/db/seed');

function buildTestApp() {
  const clock = new FakeClock('2026-01-15T09:00:00.000Z');
  const logger = createLogger({ level: 'silent', capture: true });
  const app = createApp({ dbFile: ':memory:', clock, logger, strictInvariants: true });

  async function login(username, password = DEMO_PASSWORD) {
    const res = await request(app).post('/api/auth/login').send({ username, password });
    if (res.status !== 200) throw new Error(`login failed for ${username}: ${res.status}`);
    return res.body.token;
  }

  // small wrapper so tests read like: as(doctor).post('/api/prescriptions', body)
  function as(token) {
    const withAuth = (req) => req.set('Authorization', `Bearer ${token}`);
    return {
      get: (url) => withAuth(request(app).get(url)),
      post: (url, body) => withAuth(request(app).post(url)).send(body),
    };
  }

  return { app, clock, logger, ctx: app.locals.ctx, login, as, http: () => request(app) };
}

module.exports = { buildTestApp, DEMO_PASSWORD };
