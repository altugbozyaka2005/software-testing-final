# LO2 – Test plan and instrumentation

## 2.1 The test plan

### Scope
**In scope:** the 28 requirements in [REQUIREMENTS.md](REQUIREMENTS.md), with coverage and
mutation targets on four focus files: `doseCalculator.js`, `safetyChecks.js`,
`prescriptionStateMachine.js` and `authService.js`.

**Out of scope (on purpose):** detailed testing of patient-detail validation
(`validation.js`), the admin metrics page, cross-browser testing, and long-running load tests.
I chose depth over breadth on purpose.

### How the plan was built up (test-driven, in rounds)
I built the suite in small rounds. After each round I ran it, looked at what it told me, and
let that decide the next round. This is the "plan evolves with development" idea from the
course.

| Round | What I added | What it told me / what changed next |
|---|---|---|
| 1 | Unit tests for the three domain focus files (boundaries, decision table, state-machine model) | All passed. Coverage was 100 % lines, but that alone does not show the tests are strong, so I planned mutation testing. |
| 2 | Integration tests for the prescribing workflow | My first SAF-5 test **failed with 401 instead of 422**: after moving the fake clock 3 hours the nurse's session had expired (SEC-4 working correctly). My test assumption was wrong, not the code. I changed the test to log in again and added the 29/30-minute session test. |
| 3 | Security tests for `authService.js` | Coverage showed admin account management (create, duplicate, unknown user) was untested, so I added FR-8 tests. |
| 4 | System tests on the real server + stakeholder acceptance tests | All passed; latency well under target (see LO3). |
| 5 | Mutation testing (Stryker), round 1 | 83.6 %: 59 mutants not killed. Many were real gaps, e.g. I never tested the minimum age *on* the boundary, or a 24 h total *exactly* at the maximum. |
| 6 | 10 targeted tests, mutation round 2 | 88.9 %. One of my "fixes" was still weak: my `smallestGapHours` data always had the smallest gap first, so a mutant that only looked at the first gap survived. |
| 7 | 8 more targeted tests, mutation round 3 | 92.5 %. The 27 that remain are 18 message texts and 9 equivalent / unreachable mutants (LO4). |
| 8 | Fault seeding with 5 real bugs I had found and fixed + 3 new ones | 8/8 caught (LO4). |
| 9 | Code review with a checklist (LO5) | Found 2 issues no test had caught (R1 message, R2 lockout message). Recorded as `test.failing` tests so CI notices when they get fixed. |

### Schedule of activities and who each test serves

| Requirement group | Test file | Technique | Stakeholder |
|---|---|---|---|
| FR-3 | `tests/unit/doseCalculator.test.js` | EP + BVA | Doctor, patient |
| SAF-1..8 | `tests/unit/safetyChecks.test.js` | BVA, decision table | Patient, nurse |
| FR-5, FR-7 | `tests/unit/stateMachine.test.js` | Model-based | Pharmacist, nurse |
| FR-4, FR-6, SAF-7..9, AUD-1 | `tests/integration/prescribing.test.js` | Workflow integration | All clinical staff |
| SEC-*, AUD-2, FR-8 | `tests/integration/security.test.js` | Security integration | Patient, DPO, IT |
| REL-1, REL-3, PERF-1 | `tests/system/system.test.js` | Black box, robustness, load | IT |
| Stories, USA-2 | `tests/acceptance/stakeholders.test.js` | Given/When/Then | Every stakeholder |
| Nurse journey | `tests/acceptance/nurse-ui.spec.js` | Browser acceptance | Nurse |
| USA-1, USA-4 | `docs/ACCEPTANCE_AND_USABILITY.md` | Usability study (designed) | Nurse |

### Scaffolding
- `tests/helpers.js` builds a complete app with an **in-memory database**, a **FakeClock** (I
  can jump forward 4 hours without waiting) and a **silent logger that captures records** so
  tests can read the logs.
- The system tests start the real server with `DB_FILE=:memory:` on a random port, so they
  never touch real data and can run in parallel with other jobs.
- The UI tests create their own patient and verified prescription through the API first, so
  each browser test starts from a known state.

### Risk-based priority
I gave the highest priority (tested at more than one level, plus mutation testing) to the
requirements where a failure means **harm to a patient**: SAF-1, SAF-5, SAF-6, SAF-7 and FR-3.
Security requirements came next (privacy breach), then quality attributes.

## 2.2 Evaluation of the test plan

**Strengths**
- Every requirement traces to a test file and a stakeholder, so it is easy to see *why* a test
  exists.
- The plan uses the cheapest level that can show each requirement (unit first), and only goes
  up a level where wiring matters. That keeps the suite fast: all 171 Jest tests run in about
  7 seconds.
- Mutation testing and fault seeding check the *tests*, not just the code.

**Weaknesses / omissions**
- **The usability study has not been run with real participants.** USA-1 and USA-4 are only
  designed; their instrumentation is tested, but the targets themselves are unconfirmed.
- **Fake clock and in-memory DB** could hide problems with real time zones or a real database
  file (I found a time-zone bug, D3, by reviewing the requirements; these tests would not catch it).
- **Performance is a smoke test**, one run of 200 requests. It cannot say anything about a full
  ward over a whole shift.
- **No concurrency test**: two nurses giving the same dose at the same moment is not tested.

**How I would improve it:** run the usability study with 6–8 students, add a test with a real
database file and the Europe/London time zone, repeat the load test several times to get a
distribution, and add a concurrent-administration test.

## 2.3 Instrumentation of the code

The application already contains instrumentation, and my tests **use** it as an oracle:

| Instrumentation | Where | What my tests check with it |
|---|---|---|
| **Audit log** (append-only, who/when/what/outcome) | `auditService.js` | Every block is logged with rule and actor; no password appears in it (AUD-1, AUD-2) |
| **Metrics counters**, e.g. `safety_blocks_total{rule}` | `instrumentation/metrics.js` | An allergy block increases the ALLERGY counter by exactly one |
| **Structured logs** captured in memory | `instrumentation/logger.js` | A password typed into the username box never appears in any log record |
| **Runtime invariants** ("assertions in production code"): daily total ≤ max, no two doses closer than the interval | `prescriptionService.js` + `instrumentation/invariant.js` | With `STRICT_INVARIANTS=1` (set in every test and in CI) a broken invariant throws, so any test that reaches an unsafe state fails loudly |
| **Usability telemetry**: task time, errors, UI variant, per-step timings | `uxService.js` + UI | The researcher's acceptance story checks events are stored with their variant and junk data is refused |
| **Request ids** in headers and logs | `http/middleware.js` | Used for tracing failures in system tests |

I also added my own measurement in the system test: the PERF-1 test records every request's
latency and writes mean, standard deviation, a 95 % confidence interval, p50, p95 and max to
`reports/performance.json`, which CI keeps as an artifact.

## 2.4 Evaluation of the instrumentation

**What works well**
- The **runtime invariants** are the strongest part: they re-check the safety rules on the
  stored data *after* each dose, so even if a safety check had a bug, the invariant would catch
  the unsafe state during testing.
- The **audit log** made the security tests simple and convincing: instead of trusting the
  code, I check what was actually recorded.
- The **telemetry** means the usability study does not need a stopwatch; times and errors are
  recorded automatically per variant.

**Weaknesses**
- The read-back screen in variant B does not record *what the nurse saw* (the scanned ID vs the
  expected patient), so the telemetry cannot tell whether a nurse noticed a mismatch or just
  got lucky. A `mismatch_shown` step would make USA-4 measurable more directly.
- Metrics are kept in memory and reset on restart, so they cannot show trends over days.
- The PERF-1 statistics come from one run, so the confidence interval describes request-to-
  request variation in that run, not run-to-run variation.

**Improvements I would make:** add a `mismatch_shown` telemetry step, export metrics to a file
or Prometheus, and repeat the load test (e.g. 10 runs) to report a confidence interval across
runs.
