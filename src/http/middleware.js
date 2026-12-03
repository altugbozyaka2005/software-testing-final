'use strict';

const crypto = require('node:crypto');
const { AppError, unauthorized, forbidden } = require('../domain/errors');
const { can } = require('../domain/permissions');

/** Gives every request an id (returned in the X-Request-Id header) and a request-scoped logger. */
function requestContext(logger, metrics) {
  return (req, res, next) => {
    const incoming = req.get('X-Request-Id');
    req.id = incoming && /^[A-Za-z0-9-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
    req.log = logger.child({ requestId: req.id });
    res.set('X-Request-Id', req.id);

    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      // Use the route pattern (/api/patients/:id) not the raw URL, so metrics stay grouped.
      const route = req.route ? `${req.baseUrl}${req.route.path}` : 'unmatched';
      metrics.increment('http_requests_total', { method: req.method, route, status: res.statusCode });
      metrics.observe('http_request_duration_ms', ms, { method: req.method, route });
      req.log.debug('request', { method: req.method, route, status: res.statusCode, ms: +ms.toFixed(2) });
    });
    next();
  };
}

/** Security-related response headers (requirement SEC-6). */
function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
    'Cache-Control': 'no-store',
  });
  res.removeHeader('X-Powered-By');
  next();
}

/** Reads "Authorization: Bearer <token>" and attaches req.user. */
function requireAuth(auth) {
  return (req, res, next) => {
    const header = req.get('Authorization') || '';
    const match = /^Bearer ([a-f0-9]{64})$/.exec(header);
    if (!match) return next(unauthorized());
    req.token = match[1];
    req.user = auth.authenticate(req.token);
    return next();
  };
}

function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (!can(req.user.role, permission)) return next(forbidden());
    return next();
  };
}

/** Parses a positive integer route parameter or responds 400. */
function idParam(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || String(n) !== String(value)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid id', ['id must be a positive integer']);
  }
  return n;
}

function notFoundHandler(req, res) {
  res.status(404).json({ error: 'NOT_FOUND', message: 'No such endpoint' });
}

/** Converts errors to JSON. Unexpected errors never leak stack traces to the client. */
function errorHandler(logger, metrics) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    const log = req.log || logger;
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: err.code, message: err.message, details: err.details });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Malformed JSON body' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' });
    }
    metrics.increment('unhandled_errors_total');
    log.error('unhandled_error', { error: err && err.message, stack: err && err.stack });
    return res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Something went wrong', requestId: req.id });
  };
}

module.exports = { requestContext, securityHeaders, requireAuth, requirePermission, idParam, notFoundHandler, errorHandler };
