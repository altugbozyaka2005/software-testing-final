'use strict';

/**
 * Authentication & sessions.
 *
 *  - SEC-1  Unknown user and wrong password give the SAME generic error
 *           (no username enumeration).
 *  - SEC-2  After `maxFailedLogins` consecutive failures the account is locked
 *           for `lockoutMinutes`. A successful login resets the counter.
 *  - SEC-4  Sessions expire after `sessionIdleMinutes` without activity.
 */

const { unauthorized, badRequest, conflict, notFound } = require('../domain/errors');
const { validatePassword, validateUsername } = require('../domain/validation');
const { ROLES } = require('../domain/permissions');
const { hashPassword, verifyPassword, newToken, hashToken } = require('./passwords');

const GENERIC_LOGIN_ERROR = 'Invalid username or password';
const DUMMY_HASH = hashPassword('not-a-real-password-0');

/** Non-reversible label for a username that does not exist, e.g. "unknown:3f9a1c2b7d0e". */
function unknownUserFingerprint(username) {
  // typeof check, not String(): an object such as {"toString": {}} makes
  // String() throw, which turned a failed login into an unaudited 500 (defect D8).
  const label = typeof username === 'string' ? username : `<${typeof username}>`;
  return `unknown:${hashToken(`unknown-user:${label}`).slice(0, 12)}`;
}

function publicUser(u) {
  return u && { id: u.id, username: u.username, fullName: u.fullName, role: u.role };
}

function createAuthService({ repos, clock, config, audit, metrics, logger }) {
  const { maxFailedLogins, lockoutMinutes, sessionIdleMinutes } = config.auth;

  function isLocked(user, now) {
    return Boolean(user.lockedUntil) && new Date(user.lockedUntil).getTime() > now.getTime();
  }

  /**
   * Checks a username/password pair (also used for the controlled-drug witness).
   * Returns the user or throws 401. Applies the lockout policy.
   */
  function verifyCredentials(username, password, purpose = 'login') {
    const now = clock.now();
    const user = typeof username === 'string' ? repos.users.findByUsername(username) : undefined;

    if (!user) {
      // Do the same (slow) hashing work as for a real user so response time
      // does not reveal whether the username exists.
      verifyPassword(typeof password === 'string' ? password : '', DUMMY_HASH);
      metrics.increment('auth_failures_total', { reason: 'unknown_user', purpose });
      // Never store the raw text: a user may have typed their password into the
      // username box (AUD-2, defect D4). A short fingerprint still lets an admin
      // see that the same unknown name was tried repeatedly.
      audit.record({ action: `${purpose}.failed`, entity: 'user', entityId: unknownUserFingerprint(username), outcome: 'FAILURE', details: { reason: 'unknown_user' } });
      throw unauthorized(GENERIC_LOGIN_ERROR);
    }

    if (isLocked(user, now)) {
      metrics.increment('auth_failures_total', { reason: 'locked', purpose });
      audit.record({ actor: user, action: `${purpose}.failed`, entity: 'user', entityId: user.id, outcome: 'FAILURE', details: { reason: 'locked' } });
      throw unauthorized('Account temporarily locked. Try again later or contact an administrator.');
    }

    if (!verifyPassword(password, user.passwordHash)) {
      const failures = user.failedLogins + 1;
      const lockedUntil =
        failures >= maxFailedLogins ? new Date(now.getTime() + lockoutMinutes * 60 * 1000).toISOString() : null;
      repos.users.recordFailedLogin(user.id, lockedUntil);
      metrics.increment('auth_failures_total', { reason: 'bad_password', purpose });
      audit.record({ actor: user, action: `${purpose}.failed`, entity: 'user', entityId: user.id, outcome: 'FAILURE', details: { reason: 'bad_password', failures, locked: Boolean(lockedUntil) } });
      if (lockedUntil) logger.warn('account_locked', { userId: user.id, failures });
      throw unauthorized(GENERIC_LOGIN_ERROR);
    }

    repos.users.resetFailedLogins(user.id);
    return user;
  }

  function login(username, password) {
    const user = verifyCredentials(username, password, 'login');
    const token = newToken();
    repos.sessions.create(hashToken(token), user.id, clock.now().toISOString());
    audit.record({ actor: user, action: 'login', entity: 'user', entityId: user.id });
    metrics.increment('logins_total');
    return { token, user: publicUser(user) };
  }

  function logout(token) {
    repos.sessions.remove(hashToken(token));
  }

  /** Returns the user for a bearer token, or throws 401. Refreshes the idle timer. */
  function authenticate(token) {
    if (!token) throw unauthorized();
    const tokenHash = hashToken(token);
    const session = repos.sessions.find(tokenHash);
    if (!session) throw unauthorized('Session not found or expired');
    const now = clock.now();
    const idleMs = now.getTime() - new Date(session.lastSeenAt).getTime();
    if (idleMs >= sessionIdleMinutes * 60 * 1000) {
      repos.sessions.remove(tokenHash);
      throw unauthorized('Session expired');
    }
    repos.sessions.touch(tokenHash, now.toISOString());
    const user = repos.users.findById(session.userId);
    if (!user) throw unauthorized();
    return publicUser(user);
  }

  function createUser(actor, { username, fullName, role, password }) {
    const problems = [...validateUsername(username), ...validatePassword(password)];
    if (typeof fullName !== 'string' || fullName.trim().length === 0 || fullName.length > 100) problems.push('fullName is required (max 100 characters)');
    if (!ROLES.includes(role)) problems.push(`role must be one of ${ROLES.join(', ')}`);
    if (problems.length) throw badRequest('Invalid user', problems);
    if (repos.users.findByUsername(username)) throw conflict('USERNAME_TAKEN', 'That username is already in use');
    const user = repos.users.create({ username, fullName: fullName.trim(), role, passwordHash: hashPassword(password), createdAt: clock.now().toISOString() });
    audit.record({ actor, action: 'user.create', entity: 'user', entityId: user.id, details: { role } });
    return publicUser(user);
  }

  function unlockUser(actor, userId) {
    const user = repos.users.findById(userId);
    if (!user) throw notFound('User');
    repos.users.resetFailedLogins(user.id);
    audit.record({ actor, action: 'user.unlock', entity: 'user', entityId: user.id });
    return publicUser(repos.users.findById(user.id));
  }

  function listUsers() {
    return repos.users.list().map((u) => ({ ...publicUser(u), locked: isLocked(u, clock.now()), failedLogins: u.failedLogins }));
  }

  return { login, logout, authenticate, verifyCredentials, createUser, unlockUser, listUsers, GENERIC_LOGIN_ERROR };
}

module.exports = { createAuthService, publicUser };
