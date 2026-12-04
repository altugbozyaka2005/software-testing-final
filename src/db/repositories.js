'use strict';

/**
 * Data-access functions. Each repository converts between database rows
 * (snake_case) and plain JavaScript objects (camelCase) used by services.
 * All SQL uses parameter placeholders.
 */

function json(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function createRepositories(db) {
  // ---------------------------------------------------------------- users
  const mapUser = (r) =>
    r && {
      id: r.id,
      username: r.username,
      fullName: r.full_name,
      role: r.role,
      passwordHash: r.password_hash,
      failedLogins: r.failed_logins,
      lockedUntil: r.locked_until,
      createdAt: r.created_at,
    };

  const users = {
    findByUsername: (username) => mapUser(db.prepare('SELECT * FROM users WHERE username = ?').get(username)),
    findById: (id) => mapUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)),
    list: () => db.prepare('SELECT * FROM users ORDER BY id').all().map(mapUser),
    create: ({ username, fullName, role, passwordHash, createdAt }) => {
      const res = db
        .prepare('INSERT INTO users (username, full_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(username, fullName, role, passwordHash, createdAt);
      return users.findById(Number(res.lastInsertRowid));
    },
    recordFailedLogin: (id, lockedUntil) =>
      db.prepare('UPDATE users SET failed_logins = failed_logins + 1, locked_until = ? WHERE id = ?').run(lockedUntil, id),
    resetFailedLogins: (id) => db.prepare('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?').run(id),
  };

  // ------------------------------------------------------------- sessions
  const sessions = {
    create: (tokenHash, userId, nowIso) =>
      db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)').run(tokenHash, userId, nowIso, nowIso),
    find: (tokenHash) => {
      const r = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash);
      return r && { tokenHash: r.token_hash, userId: r.user_id, createdAt: r.created_at, lastSeenAt: r.last_seen_at };
    },
    touch: (tokenHash, nowIso) => db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(nowIso, tokenHash),
    remove: (tokenHash) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash),
    removeForUser: (userId) => db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId),
  };

  // ---------------------------------------------------------------- drugs
  const mapDrug = (r) =>
    r && {
      code: r.code,
      name: r.name,
      adultDoseMg: r.adult_dose_mg,
      mgPerKg: r.mg_per_kg,
      maxSingleDoseMg: r.max_single_dose_mg,
      maxDailyMg: r.max_daily_mg,
      minIntervalHours: r.min_interval_hours,
      doseIncrementMg: r.dose_increment_mg,
      renalPolicy: r.renal_policy,
      allergyClass: r.allergy_class,
      minAgeYears: r.min_age_years,
      controlled: r.controlled === 1,
    };

  const drugs = {
    list: () => db.prepare('SELECT * FROM drugs ORDER BY name').all().map(mapDrug),
    findByCode: (code) => mapDrug(db.prepare('SELECT * FROM drugs WHERE code = ?').get(code)),
    create: (d) =>
      db
        .prepare(
          `INSERT INTO drugs (code, name, adult_dose_mg, mg_per_kg, max_single_dose_mg, max_daily_mg,
             min_interval_hours, dose_increment_mg, renal_policy, allergy_class, min_age_years, controlled)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          d.code, d.name, d.adultDoseMg, d.mgPerKg, d.maxSingleDoseMg, d.maxDailyMg,
          d.minIntervalHours, d.doseIncrementMg, d.renalPolicy, d.allergyClass ?? null, d.minAgeYears ?? 0, d.controlled ? 1 : 0,
        ),
  };

  // ------------------------------------------------------------- patients
  const mapPatient = (r) =>
    r && {
      id: r.id,
      name: r.name,
      dateOfBirth: r.date_of_birth,
      weightKg: r.weight_kg,
      eGFR: r.egfr,
      allergies: json(r.allergies_json, []),
      ward: r.ward,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };

  const patients = {
    list: () => db.prepare('SELECT * FROM patients ORDER BY name').all().map(mapPatient),
    search: (term) =>
      db.prepare("SELECT * FROM patients WHERE name LIKE ? ESCAPE '\\' ORDER BY name").all(`%${term.replace(/[\\%_]/g, '\\$&')}%`).map(mapPatient),
    findById: (id) => mapPatient(db.prepare('SELECT * FROM patients WHERE id = ?').get(id)),
    create: (p, nowIso) => {
      const res = db
        .prepare(
          'INSERT INTO patients (name, date_of_birth, weight_kg, egfr, allergies_json, ward, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(p.name, p.dateOfBirth, p.weightKg, p.eGFR ?? null, JSON.stringify(p.allergies || []), p.ward || 'Ward 1', nowIso, nowIso);
      return patients.findById(Number(res.lastInsertRowid));
    },
    updateClinical: (id, { weightKg, eGFR }, nowIso) => {
      const current = patients.findById(id);
      db.prepare('UPDATE patients SET weight_kg = ?, egfr = ?, updated_at = ? WHERE id = ?').run(
        weightKg ?? current.weightKg,
        eGFR === undefined ? current.eGFR : eGFR,
        nowIso,
        id,
      );
      return patients.findById(id);
    },
  };

  // -------------------------------------------------------- prescriptions
  const mapPrescription = (r) =>
    r && {
      id: r.id,
      patientId: r.patient_id,
      drugCode: r.drug_code,
      doseMg: r.dose_mg,
      frequencyHours: r.frequency_hours,
      totalDoses: r.total_doses,
      state: r.state,
      prescriberId: r.prescriber_id,
      verifierId: r.verifier_id,
      overrideReason: r.override_reason,
      warnings: json(r.warnings_json, []),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };

  const prescriptions = {
    findById: (id) => mapPrescription(db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(id)),
    listForPatient: (patientId) =>
      db.prepare('SELECT * FROM prescriptions WHERE patient_id = ? ORDER BY id DESC').all(patientId).map(mapPrescription),
    listActiveForPatient: (patientId) =>
      db
        .prepare("SELECT * FROM prescriptions WHERE patient_id = ? AND state IN ('PRESCRIBED','VERIFIED','SUSPENDED')")
        .all(patientId)
        .map(mapPrescription),
    create: (p, nowIso) => {
      const res = db
        .prepare(
          `INSERT INTO prescriptions (patient_id, drug_code, dose_mg, frequency_hours, total_doses, state,
             prescriber_id, override_reason, warnings_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          p.patientId, p.drugCode, p.doseMg, p.frequencyHours, p.totalDoses ?? null, p.state,
          p.prescriberId, p.overrideReason ?? null, JSON.stringify(p.warnings || []), nowIso, nowIso,
        );
      return prescriptions.findById(Number(res.lastInsertRowid));
    },
    updateState: (id, state, nowIso, verifierId) => {
      if (verifierId !== undefined) {
        db.prepare('UPDATE prescriptions SET state = ?, verifier_id = ?, updated_at = ? WHERE id = ?').run(state, verifierId, nowIso, id);
      } else {
        db.prepare('UPDATE prescriptions SET state = ?, updated_at = ? WHERE id = ?').run(state, nowIso, id);
      }
      return prescriptions.findById(id);
    },
  };

  // ------------------------------------------------------ administrations
  const mapAdmin = (r) =>
    r && {
      id: r.id,
      prescriptionId: r.prescription_id,
      patientId: r.patient_id,
      drugCode: r.drug_code,
      doseMg: r.dose_mg,
      nurseId: r.nurse_id,
      witnessId: r.witness_id,
      administeredAt: r.administered_at,
    };

  const administrations = {
    create: (a) => {
      const res = db
        .prepare(
          'INSERT INTO administrations (prescription_id, patient_id, drug_code, dose_mg, nurse_id, witness_id, administered_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(a.prescriptionId, a.patientId, a.drugCode, a.doseMg, a.nurseId, a.witnessId ?? null, a.administeredAt);
      return mapAdmin(db.prepare('SELECT * FROM administrations WHERE id = ?').get(Number(res.lastInsertRowid)));
    },
    /** All administrations of one drug to one patient since `sinceIso` (inclusive). */
    listForPatientDrugSince: (patientId, drugCode, sinceIso) =>
      db
        .prepare('SELECT * FROM administrations WHERE patient_id = ? AND drug_code = ? AND administered_at >= ? ORDER BY administered_at')
        .all(patientId, drugCode, sinceIso)
        .map(mapAdmin),
    listForPatient: (patientId) =>
      db.prepare('SELECT * FROM administrations WHERE patient_id = ? ORDER BY administered_at DESC').all(patientId).map(mapAdmin),
    countForPrescription: (prescriptionId) =>
      db.prepare('SELECT COUNT(*) AS n FROM administrations WHERE prescription_id = ?').get(prescriptionId).n,
  };

  // ---------------------------------------------------------------- audit
  const audit = {
    append: (e) =>
      db
        .prepare(
          'INSERT INTO audit_log (ts, actor_id, actor_username, action, entity, entity_id, outcome, details_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(e.ts, e.actorId ?? null, e.actorUsername ?? null, e.action, e.entity ?? null, e.entityId == null ? null : String(e.entityId), e.outcome, JSON.stringify(e.details || {})),
    list: ({ action, limit = 100 } = {}) => {
      const rows = action
        ? db.prepare('SELECT * FROM audit_log WHERE action = ? ORDER BY id DESC LIMIT ?').all(action, limit)
        : db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit);
      return rows.map((r) => ({
        id: r.id,
        ts: r.ts,
        actorId: r.actor_id,
        actorUsername: r.actor_username,
        action: r.action,
        entity: r.entity,
        entityId: r.entity_id,
        outcome: r.outcome,
        details: json(r.details_json, {}),
      }));
    },
  };

  // ------------------------------------------------------------ ux events
  const ux = {
    append: (e) =>
      db
        .prepare('INSERT INTO ux_events (ts, user_id, variant, task, duration_ms, success, error_count, steps_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(e.ts, e.userId ?? null, e.variant, e.task, e.durationMs, e.success ? 1 : 0, e.errorCount || 0, JSON.stringify(e.steps || [])),
    list: () =>
      db
        .prepare('SELECT * FROM ux_events ORDER BY id')
        .all()
        .map((r) => ({ id: r.id, ts: r.ts, userId: r.user_id, variant: r.variant, task: r.task, durationMs: r.duration_ms, success: r.success === 1, errorCount: r.error_count, steps: json(r.steps_json, []) })),
  };

  return { users, sessions, drugs, patients, prescriptions, administrations, audit, ux };
}

module.exports = { createRepositories };
