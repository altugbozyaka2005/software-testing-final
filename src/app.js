'use strict';

/**
 * Composition root: wires every component together.
 *
 * `createApp()` takes all of its dependencies as optional arguments. This is
 * the main testing seam of the project: integration tests call
 *   createApp({ dbFile: ':memory:', clock: new FakeClock(), logger: silentLogger })
 * to get a fully working server with a fresh database and controllable time,
 * without starting a real network listener (supertest handles that).
 */

const path = require('node:path');
const express = require('express');

const defaultConfig = require('./config');
const { systemClock } = require('./clock');
const { openDatabase } = require('./db/database');
const { createRepositories } = require('./db/repositories');
const { seed } = require('./db/seed');
const { createLogger } = require('./instrumentation/logger');
const { createMetrics } = require('./instrumentation/metrics');
const { createInvariantChecker } = require('./instrumentation/invariant');
const { createAuditService } = require('./services/auditService');
const { createAuthService } = require('./services/authService');
const { createPatientService } = require('./services/patientService');
const { createPrescriptionService } = require('./services/prescriptionService');
const { createUxService } = require('./services/uxService');
const { createRouter } = require('./http/routes');
const { requestContext, securityHeaders, notFoundHandler, errorHandler } = require('./http/middleware');

function createApp(options = {}) {
  const config = { ...defaultConfig, ...options.config, auth: { ...defaultConfig.auth, ...(options.config && options.config.auth) } };
  const clock = options.clock || systemClock;
  const logger = options.logger || createLogger({ level: config.logLevel });
  const metrics = options.metrics || createMetrics();
  const db = options.db || openDatabase(options.dbFile || config.dbFile);
  const repos = createRepositories(db);
  if (options.seed !== false) seed(repos, clock.now(), options.seedOptions);

  const invariant = createInvariantChecker({ logger, metrics, strict: options.strictInvariants ?? config.strictInvariants });
  const audit = createAuditService({ repos, clock });
  const auth = createAuthService({ repos, clock, config, audit, metrics, logger });
  const patients = createPatientService({ repos, clock, audit });
  const prescriptions = createPrescriptionService({ db, repos, clock, audit, metrics, invariant, patients, auth });
  const ux = createUxService({ repos, clock });
  const services = { repos, audit, auth, patients, prescriptions, ux };

  const app = express();
  app.disable('x-powered-by');
  app.use(requestContext(logger, metrics));
  app.use(securityHeaders);
  app.use(express.json({ limit: '10kb' }));
  app.use('/api', createRouter({ services, metrics, config }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(notFoundHandler);
  app.use(errorHandler(logger, metrics));

  // Exposed so tests can inspect internals (white-box testing / instrumentation).
  app.locals.ctx = { db, repos, services, metrics, logger, clock, config };
  return app;
}

module.exports = { createApp };
