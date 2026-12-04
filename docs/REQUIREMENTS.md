# WardRx – Stakeholders and the requirements I test

WardRx could be given many more requirements than this. I picked the ones that matter most to
each stakeholder and that the four focus files are responsible for. Every requirement below has automated tests, except USA-1 and USA-4: those
need real people, so I designed a usability study for them and tested the telemetry it relies on
(see [ACCEPTANCE_AND_USABILITY.md](ACCEPTANCE_AND_USABILITY.md)).

**Type:** F = functional, S = safety, Sec = security, M = measurable quality, Q = qualitative.
**Level:** U = unit, I = integration, Sys = system, A = acceptance.

## 1. Stakeholders and what they need

| Stakeholder | What they need from WardRx | Requirements |
|---|---|---|
| **Patient** | Never harmed by the wrong drug, dose, time or patient. Health data kept private. | SAF-1, SAF-2, SAF-5..9, SEC-3 |
| **Doctor** | A correct recommended dose without doing maths by hand; can override a *warning* (not a block) with a reason. | FR-3, FR-4 |
| **Pharmacist** | Sees what was prescribed and why a warning was overridden before verifying. | FR-4, FR-5 |
| **Nurse** | A quick bedside workflow that catches slips (wrong wristband) and explains *why* a dose is refused. | FR-6, SAF-7, SAF-8, USA-1, USA-2, USA-4 |
| **IT administrator** | Manage and unlock accounts; the service stays up and fast. | FR-8, SEC-2, REL-1, REL-3, PERF-1 |
| **Clinical safety officer / data protection officer** | Every harmful action is blocked *and* recorded; no secrets in logs; least privilege. | SAF-9, AUD-1, AUD-2, SEC-1..6 |

## 2. Requirements

### Functional
| ID | Requirement | Type | Level | Focus file |
|---|---|---|---|---|
| FR-3 | Recommended dose: **adult** dose if age ≥ 18 **and** weight ≥ 50 kg, otherwise weight × mg/kg but never above the adult dose; renal reduction for "reduce" drugs (eGFR ≥ 60 → 100 %, 30–59 → 75 %, < 30 → 50 %); capped at the max single dose; rounded **down**. Also suggests a safe interval. | F | U | doseCalculator |
| FR-4 | Only a doctor prescribes. Any BLOCK refuses it. WARNs (> 10 % above recommended, unknown eGFR, duplicate drug) need an override reason, which is stored. | F | I | safetyChecks |
| FR-5 | Prescriptions follow the state machine PRESCRIBED → VERIFIED ⇄ SUSPENDED → COMPLETED / CANCELLED, each step only for the allowed role. Wrong state → 409, wrong role → 403. | F | U, I | stateMachine |
| FR-6 | A nurse records a dose of a VERIFIED prescription; it appears in the patient's administration record. | F | I, Sys | – |
| FR-7 | If a total number of doses is set, giving the last one completes the prescription. | F | U | stateMachine |
| FR-8 | An admin can create accounts, list them and unlock locked ones. | F | I | authService |

### Safety
| ID | Requirement | Type | Level |
|---|---|---|---|
| SAF-1 | Never prescribe a drug the patient is allergic to. | S | U, I, A |
| SAF-2 | Never prescribe below a drug's minimum age. | S | U |
| SAF-5 | Two doses of the same drug are never closer than its minimum interval (checked at prescribing *and* at the bedside). | S | U, I |
| SAF-6 | The total given in any rolling 24 h window (now − 24 h, now] never exceeds the daily max. At prescribing, planned total = dose × ceil(24 / frequency). | S | U |
| SAF-7 | A dose is only recorded if the scanned wristband ID equals the prescription's patient. The ID must be a whole number; anything else is rejected, never converted. | S | I, A |
| SAF-8 | A controlled drug (morphine) needs a witness who is a *different* nurse with a correct password. | S | U, I |
| SAF-9 | No role, override reason or sequence of requests can get past a BLOCK. | S | I, A |

### Security and privacy
| ID | Requirement | Type | Level |
|---|---|---|---|
| SEC-1 | Unknown user and wrong password give the same error (no username enumeration). | Sec | I |
| SEC-2 | 5 failed logins lock the account for 15 minutes; an admin can unlock it. | Sec | I |
| SEC-3 | Access follows the permission matrix; the admin can **not** read clinical data. | Sec | I |
| SEC-4 | Sessions expire after 30 minutes idle; logout ends them; only a hash of the token is stored. | Sec | I |
| SEC-5 | No SQL injection (parameterised queries everywhere). | Sec | I |
| SEC-6 | Security headers on every response; errors never show stack traces; bodies over 10 kB → 413. | Sec | I, Sys |
| SEC-8 | Passwords stored as salted scrypt hashes; 10–64 characters with a letter and a digit. | Sec | I |
| AUD-1 | Logins, state changes and safety blocks are written to an append-only audit log (who, when, what, outcome). | F/Sec | I, A |
| AUD-2 | Passwords never appear in the audit log or logs, even when typed into the username box. | Sec | I |

### Measurable quality and usability
| ID | Requirement | Type | Level |
|---|---|---|---|
| REL-1 | No input crashes the server; bad requests get a 4xx, never a 500, and the server keeps serving. | M | Sys |
| REL-3 | `GET /api/health` answers 200 while the service is up. | M | Sys |
| PERF-1 | With 20 concurrent requests, read endpoints have p95 latency < 200 ms and 0 % errors. | M | Sys |
| USA-1 | A first-time nurse records a routine dose in a median of ≤ 60 s with ≤ 1 error. | M | A |
| USA-2 | Every block states the reason in plain language with the numbers involved. | Q | A |
| USA-4 | UI variant B (read-back before giving) reduces wrong-patient attempts compared with A, without making the task more than 20 % slower. | M | A |

That is **28 requirements** across 6 functional, 7 safety, 9 security and 6 quality/usability.

## 3. Formulary used by the tests (seed data)

| Code | Drug | Adult mg | mg/kg | Max single | Max daily | Min interval | Renal | Allergy class | Min age | Controlled |
|---|---|---|---|---|---|---|---|---|---|---|
| PARA | Paracetamol | 1000 | 15 | 1000 | 4000 | 4 h | none | paracetamol | 0 | no |
| IBU | Ibuprofen | 400 | 10 | 800 | 2400 | 6 h | avoid | nsaid | 1 | no |
| AMOX | Amoxicillin | 500 | 15 | 1000 | 3000 | 8 h | reduce | penicillin | 0 | no |
| MORPH | Morphine | 10 | 0.1 | 20 | 120 | 4 h | reduce | opioid | 1 | yes |
| GENT | Gentamicin | 350 | 5 | 480 | 480 | 24 h | avoid | aminoglycoside | 0 | no |

Seed patients: 1 John Adult (baseline), 2 Lily Child (20 kg, weight-based), 3 Mary O'Brien
(eGFR 25, NSAID allergy), 4 Sam Penicillin (penicillin allergy), 5 Baby Noor (infant, eGFR
unknown), 6 Leap Day Lee (49.5 kg, just under the adult weight).
