'use strict';

const express = require('express');
const { requireAuth, requirePermission, idParam } = require('./middleware');
const { forbidden, badRequest } = require('../domain/errors');

/**
 * REST API. See README.md ("API reference") for request/response examples.
 * Prescription actions are authorised by the state machine (role per
 * transition), everything else by the permission matrix.
 */
function createRouter({ services, metrics, config }) {
  const { auth, patients, prescriptions, audit, ux } = services;
  const r = express.Router();
  const authed = requireAuth(auth);

  // ------------------------------------------------------------- public
  r.get('/health', (req, res) => res.json({ status: 'ok' }));

  r.post('/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    res.json(auth.login(username, password));
  });

  // ------------------------------------------------------ authenticated
  r.post('/auth/logout', authed, (req, res) => {
    auth.logout(req.token);
    res.status(204).end();
  });

  r.get('/me', authed, (req, res) => res.json({ user: req.user, uiVariant: config.defaultUiVariant }));

  // Drugs
  r.get('/drugs', authed, requirePermission('drug:read'), (req, res) => res.json(services.repos.drugs.list()));

  // Patients
  r.get('/patients', authed, requirePermission('patient:read'), (req, res) => res.json(patients.list(req.query.search)));
  r.post('/patients', authed, requirePermission('patient:create'), (req, res) => res.status(201).json(patients.create(req.user, req.body)));
  r.get('/patients/:id', authed, requirePermission('patient:read'), (req, res) => res.json(patients.get(idParam(req.params.id))));
  r.patch('/patients/:id/clinical', authed, requirePermission('patient:updateClinical'), (req, res) =>
    res.json(patients.updateClinical(req.user, idParam(req.params.id), req.body)),
  );
  r.get('/patients/:id/prescriptions', authed, requirePermission('prescription:read'), (req, res) =>
    res.json(prescriptions.listForPatient(idParam(req.params.id), req.user.role)),
  );
  r.get('/patients/:id/administrations', authed, requirePermission('prescription:read'), (req, res) =>
    res.json(prescriptions.administrationsForPatient(idParam(req.params.id))),
  );

  // Prescriptions
  r.post('/dose-preview', authed, requirePermission('prescription:create'), (req, res) => {
    const { patientId, drugCode } = req.body || {};
    if (!Number.isInteger(patientId)) throw badRequest('Invalid request', ['patientId must be an integer']);
    res.json(prescriptions.previewDose(patientId, drugCode));
  });
  r.post('/prescriptions', authed, requirePermission('prescription:create'), (req, res) =>
    res.status(201).json(prescriptions.create(req.user, req.body)),
  );
  r.get('/prescriptions/:id', authed, requirePermission('prescription:read'), (req, res) =>
    res.json(prescriptions.get(idParam(req.params.id), req.user.role)),
  );
  r.post('/prescriptions/:id/administer', authed, (req, res) =>
    res.status(201).json(prescriptions.administer(req.user, idParam(req.params.id), req.body)),
  );
  // verify | suspend | resume | complete | cancel
  r.post('/prescriptions/:id/:action', authed, (req, res) => {
    if (req.user.role === 'ADMIN') throw forbidden();
    res.json(prescriptions.transition(req.user, idParam(req.params.id), req.params.action));
  });

  // Administration
  r.get('/users', authed, requirePermission('user:read'), (req, res) => res.json(auth.listUsers()));
  r.post('/users', authed, requirePermission('user:create'), (req, res) => res.status(201).json(auth.createUser(req.user, req.body || {})));
  r.post('/users/:id/unlock', authed, requirePermission('user:unlock'), (req, res) => res.json(auth.unlockUser(req.user, idParam(req.params.id))));
  r.get('/audit', authed, requirePermission('audit:read'), (req, res) => {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 1000);
    res.json(audit.list({ action: req.query.action, limit }));
  });
  r.get('/metrics', authed, requirePermission('metrics:read'), (req, res) => res.json(metrics.snapshot()));

  // Usability instrumentation (A/B experiment data)
  r.post('/ux-events', authed, (req, res) => {
    res.status(201).json(ux.record(req.user, req.body || {}));
  });
  r.get('/ux-events', authed, requirePermission('ux:read'), (req, res) => res.json(ux.list()));

  return r;
}

module.exports = { createRouter };
