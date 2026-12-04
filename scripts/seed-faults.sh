#!/bin/bash
# Fault seeding (LO4): put bugs I found and fixed during development (and a few new ones) back into a
# COPY of the project, one at a time, and see which tests fail. The real src/ is never changed.
# Usage: bash scripts/seed-faults.sh
REPO="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"

seed() {
  name="$1"; file="$2"; from="$3"; to="$4"
  rm -rf "$WORK/p" && mkdir -p "$WORK/p" && (cd "$REPO" && tar --exclude=node_modules --exclude=.git -cf - .) | tar -xf - -C "$WORK/p"
  ln -s "$REPO/node_modules" "$WORK/p/node_modules"
  node -e "
    const fs = require('fs'); const [p, f, t] = process.argv.slice(1);
    const s = fs.readFileSync(p, 'utf8');
    if (s.split(f).length !== 2) { console.error('pattern not found exactly once: ' + f); process.exit(1); }
    fs.writeFileSync(p, s.replace(f, t));" "$WORK/p/$file" "$from" "$to" || return
  out=$(cd "$WORK/p" && npx jest --coverageThreshold='{}' 2>&1)
  echo "== $name"
  echo "$out" | grep -E "^Tests:"
  echo "$out" | grep -E "^\s+● " | grep -v "● Console" | sort -u
}

seed "D5 floor instead of ceil (daily total)" src/domain/safetyChecks.js "Math.ceil(24 / frequencyHours)" "Math.floor(24 / frequencyHours)"
seed "D11 weight dose not capped at adult dose" src/domain/doseCalculator.js "Math.min(patient.weightKg * drug.mgPerKg, drug.adultDoseMg)" "patient.weightKg * drug.mgPerKg"
seed "D6 wristband coerced with Number()" src/services/prescriptionService.js "const scannedPatientId = body.scannedPatientId;" "const scannedPatientId = Number(body.scannedPatientId);"
seed "D4 raw username stored in audit" src/services/authService.js "entityId: unknownUserFingerprint(username), outcome: 'FAILURE'" "entityId: String(username), outcome: 'FAILURE'"
seed "D7 plain object lookup in FSM" src/domain/prescriptionStateMachine.js "if (!Object.hasOwn(fromState, event)) return" "if (!fromState[event]) return"
seed "NEW: lockout after 6 not 5 (off by one)" src/services/authService.js "failures >= maxFailedLogins" "failures > maxFailedLogins"
seed "NEW: session idle check > instead of >=" src/services/authService.js "if (idleMs >= sessionIdleMinutes" "if (idleMs > sessionIdleMinutes"
seed "NEW: admin allowed to read patients" src/domain/permissions.js "'patient:read': ['DOCTOR', 'PHARMACIST', 'NURSE']" "'patient:read': ['DOCTOR', 'PHARMACIST', 'NURSE', 'ADMIN']"
rm -rf "$WORK"
