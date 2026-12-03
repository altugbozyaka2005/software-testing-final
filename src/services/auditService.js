'use strict';

/**
 * Append-only audit trail (requirement AUD-1): who did what, when, and with
 * what outcome. There is intentionally no update or delete operation.
 */
function createAuditService({ repos, clock }) {
  function record({ actor, action, entity, entityId, outcome = 'SUCCESS', details }) {
    repos.audit.append({
      ts: clock.now().toISOString(),
      actorId: actor ? actor.id : null,
      actorUsername: actor ? actor.username : null,
      action,
      entity,
      entityId,
      outcome,
      details,
    });
  }

  return { record, list: (filter) => repos.audit.list(filter) };
}

module.exports = { createAuditService };
