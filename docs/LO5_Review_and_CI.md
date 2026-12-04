# LO5 – Code review and continuous integration

## 5.1 Code review

### How I reviewed
I combined two kinds of review:
1. **Automated review (static analysis):** ESLint with `eslint-plugin-security` on every push.
2. **Manual inspection with a checklist** of the code where a mistake hurts most: the bedside
   safety check, the login logic and the permission lookup, plus the bedside UI code.

My checklist:

| # | Question |
|---|---|
| C1 | **Boundaries:** is every comparison (`<`, `<=`, `>`) the one the requirement asks for? |
| C2 | **Input types:** can a value of the wrong type (string, array, object) get through? |
| C3 | **Security:** can the code leak information (messages, timing, logs) or be bypassed? |
| C4 | **Failure mode:** if something unexpected happens, does it fail *safe* (block) or *open*? |
| C5 | **Messages:** does what the user sees match what actually happened (USA-2)? |
| C6 | **Readability / testability:** is it small, pure where possible, and easy to test? |

### Findings

| ID | Code | Checklist | Finding | Severity | What I did |
|---|---|---|---|---|---|
| **R1** | `safetyChecks.js` `checkAdministration` | C5 | The interval message rounds with `toFixed(1)`. A dose tried 3 h 58 min after the last one is (correctly) blocked, but the nurse reads **"Last dose was 4.0 h ago; minimum interval is 4 h"**, which contradicts itself. Found by reading the code, then confirmed by running it. | Medium (confusing at the bedside, not unsafe) | Recorded as a `test.failing` test in `tests/integration/knownIssues.test.js`. Fix: round *down*, or show minutes |
| **R2** | `authService.js` `verifyCredentials` | C3 | Unknown users always get the generic message, but a **real** user who is locked out gets "Account temporarily locked". An attacker can try 6 wrong passwords on a guessed username and learn whether it exists, which undermines SEC-1. My SEC-1 test missed this because it only compared *one* attempt. | Medium (security) | Recorded as `test.failing`. Fix: return the generic message for locked accounts too, and tell the real user by another channel |
| R3 | `authService.js` | C3, C4 | The lockout also lets anyone lock out a nurse on purpose by typing wrong passwords for their username (a denial-of-service at the bedside). This is a design trade-off rather than a bug. | Low | Noted for the stakeholders (IT, nurses) to decide; admin unlock exists |
| R4 | `public/app.js` `onAdminister` (variant B) | C5 | The read-back shows the expected patient's *name* but the scanned band only as a *number* (see usability finding U1). | Medium (usability) | Recommendation in ACCEPTANCE_AND_USABILITY.md |
| R5 | `permissions.js` `can()` | C2 | `PERMISSIONS[permission]` is a plain object lookup, the same pattern that caused defect D7 in the state machine. Here it is **safe**: `Array.isArray(allowed)` rejects inherited names like `constructor`. | None | Confirmed safe; no change |
| R6 | `safetyChecks.js` | C4 | Good: if the dose history contains a time in the future (clock problem), "hours since last dose" becomes negative, which is *less* than the minimum, so the dose is **blocked**. The rule fails safe. | – (positive) | – |
| R7 | `doseCalculator.js` | C1, C6 | Good: pure functions, rounding always *down*, and the old over-complex function is split into `renalAdjustment()`. Easy to unit- and mutation-test. | – (positive) | – |

R1 and R2 are the most interesting: **all my tests passed and coverage was 100 %**, yet a human
reading the code with a checklist found two issues, because both are about what the user is
*told*, which my tests did not check in enough detail.

### Static analysis results (`npm run lint`)
**0 errors, 34 warnings.** I triaged the 13 warnings in `src/`:

| Rule | Count | Triage |
|---|---|---|
| `security/detect-object-injection` | 11 | All false positives: keys come from code (e.g. `LEVELS[level]`) or are guarded (`Object.hasOwn` in the state machine since D7, `Array.isArray` in R5) |
| `security/detect-non-literal-fs-filename` | 2 | `db/reset.js` deletes the DB file named in config; a developer-only script, acceptable |

The other 21 warnings are in `public/app.js` (16, same object-injection heuristic plus one
complexity warning for the main render function) and in test files (5, generated test tables).
I kept lint warnings non-blocking but errors blocking, because a rule with mostly false
positives would otherwise teach people to ignore the pipeline.

### Was the review adequate?
The checklist focused my attention on messages and security, which is exactly where the two
real findings were. Its weakness is that I reviewed my own project alone; a second reviewer
would likely find things I am blind to (e.g. I wrote the SEC-1 test that missed R2).

## 5.2 The CI pipeline

GitHub Actions, file [`.github/workflows/ci.yml`](../.github/workflows/ci.yml). It runs on
**every push and pull request** to any branch, on Ubuntu with Node.js 22.

```
 static-checks ──► tests ──┬──► ui-acceptance
  lint             Jest +  └──► mutation
  npm audit        coverage
                   gate
```

| Job | What it runs | Fails when | Artifact |
|---|---|---|---|
| `static-checks` | `npm run lint`, `npm audit --omit=dev --audit-level=high` | any lint **error**; a high/critical vulnerability in a shipped dependency | – |
| `tests` | `npm run test:coverage`: all 171 Jest cases (unit, integration, security, system, acceptance) | any test fails; **coverage of a focus file drops below its threshold** | coverage report, `performance.json` |
| `ui-acceptance` | `npm run test:ui`: Playwright in the runner's Google Chrome | any browser test fails | Playwright HTML report |
| `mutation` | `npm run test:mutation` (Stryker, 3 domain files) | mutation score **< 75 %** | Stryker HTML report |

Design choices:
- **Fast and cheap first.** Lint takes ~16 s, so a typo fails the build before anything slow runs.
- **UI and mutation run in parallel** after the tests pass, because they do not depend on each
  other and are the slowest jobs.
- **`STRICT_INVARIANTS=1`** for the whole pipeline: a broken runtime safety assertion fails CI.
- **Quality gates, not just "tests pass":** the coverage thresholds and the mutation break level
  mean that *deleting or weakening tests* also turns the pipeline red (demonstrated in 5.4).

## 5.3 What is automated

| Activity | Before (manually) | Now (automated in CI) |
|---|---|---|
| Running 171 Jest cases + 3 browser tests | I had to remember to run them | Every push, ~1 min |
| Checking coverage of focus files | Reading a report | Thresholds in `jest.config.js` fail the build |
| Checking the tests are strong enough | Not done | Mutation score with a break threshold |
| Security checks | Not done | Lint security rules, `npm audit`, the security test file |
| Performance smoke test | Not done | PERF-1 in the system test, stats saved as an artifact |
| Regression for fixed bugs D4–D8, D11 | Not done | Specific tests for each, plus the reusable `scripts/seed-faults.sh` |
| Known issues R1, R2 | Would be forgotten | `test.failing` – CI tells you when they are fixed |

What is **not** automated: the usability study and the heuristic walkthrough (they need
people), and the fault-seeding script (I run it by hand; it takes about a minute and could be
added as a nightly job).

## 5.4 Evidence that the pipeline works

| Run | What I pushed | Expected | Actual |
|---|---|---|---|
| [47147089865](https://github.com/altugbozyaka2005/software-testing-simple/actions/runs/47147089865) | The suite on `main` | All green | ✅ all 4 jobs green: static-checks 16 s, tests 30 s, ui-acceptance 15 s, mutation 143 s |
| [47151313043](https://github.com/altugbozyaka2005/software-testing-simple/actions/runs/47151313043) | Branch `ci-demo-red`: re-inserted the fixed defect **D5** (`Math.floor` instead of `Math.ceil` in the daily total) | `tests` fails; later jobs skipped | ❌ `tests` failed on "every 5 h at 1000 mg → MAX_DAILY_DOSE blocked"; `ui-acceptance` and `mutation` **skipped** |
| [47151498955](https://github.com/altugbozyaka2005/software-testing-simple/actions/runs/47151498955) | Same branch: code fixed again, but I **deleted the FR-8 account tests** | All tests pass, but the coverage gate fails | ❌ 158/158 tests passed, yet `tests` failed: "`authService.js` coverage threshold for branches (90 %) not met: 71.42 %" |
| [47154834488](https://github.com/altugbozyaka2005/software-testing-simple/actions/runs/47154834488) | Final suite (with mutation-driven and known-issue tests) on `main` | All green | ✅ all 4 jobs green |

The second red run is the important one: a pipeline that only checked "all tests pass" would
have been **green** after someone deleted tests. The coverage gate catches that. The `ci-demo-red`
branch is kept in the repository (never merged) as evidence.

**Limitations of the pipeline**
- GitHub warns that `actions/checkout@v4` and friends target Node 20, which is being
  deprecated; they should be bumped to newer major versions.
- It only tests Node 22 and Chrome, not other Node versions or browsers.
- Mutation testing adds ~2.5 minutes to every push. For a bigger project I would run it only on
  pull requests to `main` or nightly.
- There is no deployment stage, because WardRx is a teaching system.
