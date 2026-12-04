'use strict';

/**
 * Errors that carry an HTTP status and a stable machine-readable code.
 * The HTTP layer turns these into JSON responses: { error: code, message, details }.
 */
class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (message, details) => new AppError(400, 'VALIDATION_ERROR', message, details);
const unauthorized = (message = 'Authentication required') => new AppError(401, 'UNAUTHENTICATED', message);
const forbidden = (message = 'You do not have permission to do this') => new AppError(403, 'FORBIDDEN', message);
const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
const conflict = (code, message, details) => new AppError(409, code, message, details);
const safetyBlock = (violations) =>
  new AppError(422, 'SAFETY_BLOCK', 'Blocked by medication safety checks', { violations });

module.exports = { AppError, badRequest, unauthorized, forbidden, notFound, conflict, safetyBlock };
