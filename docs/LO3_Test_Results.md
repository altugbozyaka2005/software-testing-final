# LO3 – Test results

Every test, what it checks, the expected result and the outcome. "×n" means a `test.each`
table that runs n cases. All results are from `npm test` / `npm run test:ui` on the final
commit and match CI.

**Summary:** 171 / 171 Jest cases pass (incl. 2 known-issue records) · 3 / 3 browser tests pass · 8 / 8 seeded faults caught.

## Unit tests

### `doseCalculator.js` (FR-3, SAF-4) – 31 cases

| Test | Technique | Input → expected | Result |
|---|---|---|---|
| Adult or weight basis ×5 | BVA | 17 y/80 kg → weight 1000 · 18 y/80 kg → adult 1000 · 30 y/49.9 kg → weight 740 · 30 y/50 kg → adult 1000 · 5 y/20 kg → weight 300 | PASS |
| Weight dose ≤ adult dose (defect D11) | Regression | 17 y, 49 kg amoxicillin → ≤ 500 mg | PASS |
| Renal bands ×4 | BVA | eGFR 60 → 500 · 59 → 375 · 30 → 375 · 29 → 250 mg | PASS |
| "Avoid" drug at eGFR 29 vs 30 | BVA | 29 → contraindicated · 30 → allowed | PASS |
| Unknown eGFR | EP | no reduction + warning note | PASS |
| No renal rule ignores eGFR | EP | paracetamol, eGFR 5 → 1000 mg | PASS |
| Cap at max single dose | Branch | bad entry adult 1500 → 1000, `capped: true` | PASS |
| Always round down | BVA | 749 → 725 (step 25); 0.3 → 0.3 (float edge) | PASS |
| Invalid input ×4 | Negative | null drug / null patient / age "30" / weight 0 → throws | PASS |
| Suggested interval ×4 | EP/BVA | 1000 mg → 6 h · 500 mg → 4 h · 5000 mg → null · 0 → null | PASS |
| *Mutation round 2:* renal note text, contraindicated result, no notes for normal adult, gentamicin 480 mg → 24 h | Mutation-driven | exact objects / strings | PASS |
| *Mutation round 3:* no note at normal eGFR, "avoid" drug at eGFR 45 → full dose, missing eGFR, weight as text → TypeError | Mutation-driven | as stated | PASS |

### `safetyChecks.js` (SAF-1, 2, 4–8) – 34 cases

| Test | Technique | Input → expected | Result |
|---|---|---|---|
| Normal adult prescription | Baseline | no violations | PASS |
| One BLOCK per rule ×5 | EP | ALLERGY, MIN_AGE, RENAL_CONTRAINDICATION, MAX_SINGLE_DOSE (1001 mg), MIN_INTERVAL (every 3 h) | PASS |
| Planned daily total ×2 (defect D5) | BVA | every 6 h × 1000 → allowed (= 4000) · every 5 h → blocked (5 doses = 5000) | PASS |
| One WARN per rule ×3 | EP | ABOVE_RECOMMENDED, RENAL_UNKNOWN, DUPLICATE_THERAPY → warn only, no block | PASS |
| +10 % boundary | BVA | 550 mg (rec. 500) → fine · 551 mg → warn | PASS |
| First dose, right patient | Baseline | allowed | PASS |
| Wrong wristband | EP | WRONG_PATIENT | PASS |
| Minimum interval ×3 | BVA | 3.99 h → blocked · 4 h → ok · 4.01 h → ok | PASS |
| Latest dose in unsorted history | Robustness | blocked | PASS |
| 24 h window ×2 | BVA | oldest dose 24 h ago → not counted · 23.99 h → counted → blocked | PASS |
| Witness decision table ×4 | Decision table | none → REQUIRED · same nurse → INVALID · doctor → INVALID · other nurse → ok | PASS |
| `smallestGapHours` | EP | < 2 doses → null; gaps → smallest | PASS |
| *Mutation round 2:* age exactly the minimum, renal drug with known eGFR, 24 h total exactly at max, unequal gaps, mixed BLOCK/WARN list | Mutation-driven | allowed / no warning / correct gap | PASS |
| *Mutation round 3:* contraindicated gives only the block, unknown eGFR for non-renal drug, other drug is not a duplicate, smallest gap not first | Mutation-driven | as stated | PASS |

### `prescriptionStateMachine.js` (FR-5, FR-7) – 62 cases

| Test | Technique | Expected | Result |
|---|---|---|---|
| Model size | Model check | 8 valid transitions, 22 sneak paths | PASS |
| Valid transitions ×8 | Transition coverage | each gives the right next state | PASS |
| Wrong role ×21 | Role × transition | ROLE_NOT_ALLOWED | PASS |
| Sneak paths ×22 | Sneak-path coverage | INVALID_TRANSITION | PASS |
| Inherited names ×3 (defect D7) | Robustness | `constructor`, `toString`, `__proto__` refused | PASS |
| No context / unknown state | Robustness | refused, not a crash | PASS |
| Auto-complete ×4 (FR-7) | BVA | 1st, 2nd of 3 → VERIFIED · 3rd of 3 → COMPLETED · no total → VERIFIED | PASS |
| `allowedEvents` | EP | right buttons per role/state | PASS |

## Integration tests

### Prescribing workflow – 8 cases

| Test | Requirement | Expected | Result |
|---|---|---|---|
| Prescribe → verify → give → in record, audited | FR-4/5/6, AUD-1 | 201s, record has 1000 mg, 3 audit actions | PASS |
| Allergy through the API | SAF-1, AUD-1 | 422 ALLERGY, metric +1, audit BLOCKED | PASS |
| Override reason cannot pass a block | SAF-9 | 422 | PASS |
| Warning needs a reason | FR-4 | 409 OVERRIDE_REQUIRED, then 201 and reason stored | PASS |
| Interval in real time (fake clock) | SAF-5 | +0 h 201 · +3 h 422 · +4 h 201 | PASS (after fixing my test, see LO3 §3.4) |
| Wristband: wrong / non-number | SAF-7 | 2 → 422 · `"1"`, `true`, `[1]`, `1.5` → 400 | PASS |
| Morphine witness | SAF-8 | none → 422 · wrong password → 401 · other nurse → 201 | PASS |
| State machine through the API | FR-5 | nurse verify → 403 · give before verify → 409 · verify after cancel → 409 | PASS |

### Security (`authService.js` + middleware) – 23 cases

| Test | Requirement | Expected | Result |
|---|---|---|---|
| Same message for unknown user / wrong password | SEC-1 | both 401, identical message | PASS |
| Lockout boundary | SEC-2 | 4 fails ok · 5 locks · 14 min still locked · 15 min unlocked | PASS |
| Admin unlock | SEC-2 | unlocked at once | PASS |
| Role × endpoint ×5 | SEC-3 | admin → patients 403 (×2), nurse prescribe 403, pharmacist audit 403, doctor users 403 | PASS |
| No / fake token | SEC-3 | 401 | PASS |
| Session idle boundary | SEC-4 | 29 min ok · then 30 min → 401 | PASS |
| Logout + token stored only as hash | SEC-4 | 401 after logout; raw token not in DB | PASS |
| SQL injection in search ×3 | SEC-5 | 200, empty result, table still has 6 patients | PASS |
| SQL injection in login | SEC-5 | 401 | PASS |
| Security headers | SEC-6 | X-Frame-Options, nosniff, CSP present; X-Powered-By absent | PASS |
| Malformed JSON / 20 kB body | SEC-6 | 400 without stack trace / 413 | PASS |
| Password hashing | SEC-8 | `scrypt$salt$hash` format, no plain text | PASS |
| Password typed as username (defect D4) | AUD-2 | not in audit or logs; fingerprint stored | PASS |
| Weak password on account creation | SEC-8 | 400 | PASS |
| Create / duplicate / bad role / blank name | FR-8 | 201 / 409 / 400 / 400 | PASS |
| Unlock unknown user, list shows locked | FR-8 | 404; `locked: true, failedLogins: 5` | PASS |
| Non-text login fields (defect D8) | REL-1 | 401, not 500 | PASS |

### Known issues from code review – 2 cases (`test.failing`)

| Test | Finding | Expected | Result |
|---|---|---|---|
| Blocked dose 3 h 58 min later should not say "4.0 h ago" | R1 (USA-2) | body fails while the issue exists | PASS (issue still present) |
| Lockout message should not reveal that a username exists | R2 (SEC-1) | body fails while the issue exists | PASS (issue still present) |

## System tests (real server process) – 4 cases

| Test | Requirement | Expected | Result |
|---|---|---|---|
| Health + web UI served | REL-3, SEC-6 | 200, HTML page, CSP header | PASS |
| Search → dose preview → prescribe suggested dose → verify → give | FR-3..6 | every step succeeds; suggested dose is never blocked | PASS |
| 10 malformed requests | REL-1 | all 4xx, none 5xx, still healthy | PASS |
| 200 reads, 20 concurrent | PERF-1 | p95 < 200 ms, 0 errors | PASS (p95 19.2 ms) |

## Acceptance tests – 7 stories + 3 browser tests

| Stakeholder story | Expected | Result |
|---|---|---|
| Patient: never given an allergen, whatever the reason | 422, nothing saved | PASS |
| Doctor: safe child dose without maths | weight basis, 300 mg, interval ≥ 4 h | PASS |
| Pharmacist: sees override reason before verifying | reason + DUPLICATE_THERAPY + `verify` allowed | PASS |
| Nurse: told why, with numbers (USA-2) | "Last dose was 3.0 h ago; minimum interval is 4 h" | PASS |
| IT admin: unlock is possible and recorded | login works, audit shows admin | PASS |
| Safety officer: every block logged | actor, time, ALLERGY + RENAL_CONTRAINDICATION | PASS |
| Usability researcher: telemetry per variant | stored with variant B; variant C refused | PASS |
| **Browser:** variant A, wrong band then right band | error shown, then "Recorded: 1000 mg" | PASS |
| **Browser:** variant B read-back | "Give 500 mg Paracetamol to Bob Bedside (ID n)?" then recorded | PASS |
| **Browser:** keyboard-only sign-in | reaches patient list | PASS |

## Traceability: every requirement → its tests

| Req | Tests | | Req | Tests |
|---|---|---|---|---|
| FR-3 | unit dose ×31, system journey, doctor story | | SEC-1 | security |
| FR-4 | unit WARN tests, integration override | | SEC-2 | security ×2, admin story |
| FR-5 | unit FSM ×62, integration FSM | | SEC-3 | security ×6 |
| FR-6 | integration happy path, system journey, UI | | SEC-4 | security ×2 |
| FR-7 | unit auto-complete ×4 | | SEC-5 | security ×4 |
| FR-8 | security FR-8 ×3, admin story | | SEC-6 | security ×2, system health |
| SAF-1 | unit, integration, patient story | | SEC-8 | security ×2 |
| SAF-2 | unit (below + on boundary) | | AUD-1 | integration ×2, safety officer story |
| SAF-5 | unit ×4, integration, nurse story | | AUD-2 | security |
| SAF-6 | unit ×5 | | REL-1 | system robustness, D8 test |
| SAF-7 | unit, integration, UI variant A | | REL-3 | system health |
| SAF-8 | unit decision table ×4, integration | | PERF-1 | system load |
| SAF-9 | integration, patient story | | USA-2 | nurse story, UI error message |
| USA-1 | *usability study (designed)* | | USA-4 | researcher story (telemetry), UI variant B, *study (designed)* |
