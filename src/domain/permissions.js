'use strict';

/**
 * Role-based access control matrix (requirement SEC-3).
 * Note the deliberate privacy rule: ADMIN manages accounts and reads the audit
 * log but can NOT read clinical (patient) data.
 */

const ROLES = Object.freeze(['DOCTOR', 'PHARMACIST', 'NURSE', 'ADMIN']);

const PERMISSIONS = Object.freeze({
  'patient:read': ['DOCTOR', 'PHARMACIST', 'NURSE'],
  'patient:create': ['DOCTOR', 'NURSE'],
  'patient:updateClinical': ['DOCTOR', 'NURSE'],
  'prescription:read': ['DOCTOR', 'PHARMACIST', 'NURSE'],
  'prescription:create': ['DOCTOR'],
  'drug:read': ['DOCTOR', 'PHARMACIST', 'NURSE'],
  'user:read': ['ADMIN'],
  'user:create': ['ADMIN'],
  'user:unlock': ['ADMIN'],
  'audit:read': ['ADMIN'],
  'metrics:read': ['ADMIN'],
  'ux:read': ['ADMIN'],
});

function can(role, permission) {
  const allowed = PERMISSIONS[permission];
  return Array.isArray(allowed) && allowed.includes(role);
}

module.exports = { ROLES, PERMISSIONS, can };
