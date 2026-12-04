# LO3 – Testing techniques, adequacy criteria and results

This document covers what I actually did, how I judged whether it was enough, and what came
out of it. The test-by-test tables are in [LO3_Test_Results.md](LO3_Test_Results.md).

**Totals:** 86 written tests (`test` / `test.each`) which expand to **171 Jest cases**, plus
**3 browser tests**. All pass (2 of the Jest cases are `test.failing` records of known issues, see LO5).

## 3.1 Range of techniques

| # | Technique | Where | What I did, in one line |
|---|---|---|---|
| 1 | **Equivalence partitioning** | `unit/doseCalculator.test.js` | Split patients into adult / child, and eGFR into normal / moderate / severe / unknown; one test per class |
| 2 | **Boundary value analysis** | unit tests | Tested just below, on and just above every limit: 17/18 y, 49.9/50 kg, eGFR 60/59/30/29, 3.99/4/4.01 h, 23.99/24 h, +10 % dose, 4/5 failed logins, 29/30 min idle |
| 3 | **Decision table** | `unit/safetyChecks.test.js` | Controlled-drug witness: (witness given? × same person? × is a nurse?) → 4 rules, 4 tests |
| 4 | **Model-based testing** | `unit/stateMachine.test.js` | Generated tests from the transition table: 8 valid transitions, 22 sneak paths, 21 wrong-role cases |
| 5 | **Integration testing** | `integration/prescribing.test.js` | Whole workflow through HTTP + services + in-memory DB, with a fake clock for time rules |
| 6 | **Security testing** | `integration/security.test.js` | Role × endpoint matrix, SQL-injection strings, lockout and session boundaries, headers, secrets in logs |
| 7 | **System (black-box) testing** | `system/system.test.js` | Started the real server process and only used HTTP |
| 8 | **Robustness testing** | system test | 10 hand-picked malformed requests (broken JSON, objects instead of strings, negative ids…) |
| 9 | **Performance testing** | system test | 200 requests, 20 concurrent; measured latency distribution |
| 10 | **Acceptance testing (stories)** | `acceptance/stakeholders.test.js` | One Given/When/Then story per stakeholder (7) |
| 11 | **UI acceptance testing** | `acceptance/nurse-ui.spec.js` | Nurse journey in Chrome in UI variant A and B, plus keyboard-only sign-in |
| 12 | **Usability evaluation** | `ACCEPTANCE_AND_USABILITY.md` | Heuristic walkthrough of the nurse screens; A/B usability study designed |
| 13 | **Mutation testing** | Stryker, 3 domain files | Measured how good my tests are at catching small faults; 3 rounds |
| 14 | **Fault seeding** | `scripts/seed-faults.sh` | Put 5 real bugs I had fixed + 3 new ones back in; checked the suite catches them |
| 15 | **Code review + static analysis** | ESLint + checklist inspection | See LO5; 2 findings recorded as `test.failing` in `integration/knownIssues.test.js` |

## 3.2 Evaluation criteria (how I decided "is this enough?")

I used a different criterion for each kind of testing, because one number cannot judge all of
them:

| Testing | Criterion | Why this criterion |
|---|---|---|
| Unit tests on the 3 domain files | **Line + branch coverage** (target 100 % / ≥ 95 %) | These files are small and safety-critical; any unexecuted line is unchecked safety logic |
| Same files | **Mutation score** (target ≥ 85 % overall, CI fails below 75 %) | Coverage only shows a line *ran*. Mutation shows a wrong line would be *noticed* |
| State machine | **Transition coverage + sneak-path coverage** (target: all 8 and all 22) | The model is the specification, so covering the model is the natural criterion |
| `authService.js` | **Line + branch coverage** (target ≥ 95 % / ≥ 90 %) | Security code; mutation testing it would be slow because it runs real scrypt hashing |
| Boundaries | **Every boundary in REQUIREMENTS.md has a below / on / above test** | BVA is where off-by-one bugs hide |
| Requirements | **Every requirement has at least one test** (traceability in LO3_Test_Results.md) | Makes sure I did not test only what was easy |
| Performance | **p95 < 200 ms, 0 errors** (PERF-1) | Taken straight from the requirement |
| Robustness | **No 5xx for any malformed request** (REL-1) | Taken straight from the requirement |
| The suite as a whole | **Seeded faults caught** (target: all of them) | Real past bugs are the most realistic test of a test suite |

I did **not** set a target for whole-project coverage. That was a deliberate choice: chasing
global coverage tends to produce many low-value tests.

## 3.3 Results

**All 171 Jest cases and all 3 browser tests pass.** CI run #1 on `main` was green in all four
jobs ([run 47147089865](https://github.com/altugbozyaka2005/software-testing-simple/actions/runs/47147089865)).

### Coverage of the focus files (`npm run test:coverage`)

| File | Statements | Branches | Functions | Lines | Uncovered |
|---|---|---|---|---|---|
| `doseCalculator.js` | 100 % | 100 % | 100 % | 100 % | – |
| `prescriptionStateMachine.js` | 100 % | 100 % | 100 % | 100 % | – |
| `safetyChecks.js` | 100 % | 96.2 % | 100 % | 100 % | default `[]` on lines 31, 107 (callers always pass a list) |
| `authService.js` | 97.4 % | 92.9 % | 100 % | 100 % | lines 44, 96, 108: defensive branches not reachable through the API |

For honesty, the **whole project** (not a target) is at 84.3 % lines and 67.9 % branches.
Files I chose not to focus on are lower, e.g. `validation.js` 51.8 % lines and
`patientService.js` 47.6 % lines.

### Mutation testing (Stryker, `npm run test:mutation`)

| Round | What changed | doseCalculator | stateMachine | safetyChecks | **Overall** | Not killed |
|---|---|---|---|---|---|---|
| 1 | Unit + integration + acceptance tests as first written | 83.1 % | 90.0 % | 82.5 % | **83.6 %** | 59 |
| 2 | +10 tests aimed at survivors | 90.8 % | 97.5 % | 85.7 % | **88.9 %** | 40 |
| 3 | +8 tests aimed at survivors | 96.2 % | 97.5 % | 88.9 % | **92.5 %** | 27 |

359 mutants in total. Raw numbers: [`docs/data/mutation_rounds.csv`](data/mutation_rounds.csv).

### Model coverage (state machine)
All 8 valid transitions, all 22 sneak paths, and all 21 (transition × wrong role) cases are
tested, plus 3 inherited JavaScript names (`constructor`, `toString`, `__proto__`).

### Performance (PERF-1)
One run: mean 11.1 ms, p95 19.2 ms, max 27.2 ms, 0 errors out of 200 requests. Over 10 repeated
runs the p95 averaged **31.6 ms (95 % CI 27.8–35.4 ms)**, far below the 200 ms target. See LO4
for the statistics.

### Robustness (REL-1)
All 10 malformed requests got a 4xx answer; none got a 500; the health check still answered
afterwards.

### Fault seeding
**8 of 8 seeded faults were caught** (output in
[`docs/data/fault_seeding_output.txt`](data/fault_seeding_output.txt)).

## 3.4 Evaluation of the results

**What the testing found.** During development I found and fixed 11 bugs (D1–D11, table below).
On the final code, none of the automated tests fail. The code review in LO5 did find two new issues
(R1: a self-contradicting "4.0 h ago" message; R2: the lockout message reveals which usernames
exist), which I recorded as `test.failing` tests. What the automated testing *did* find were
weaknesses in my own tests:

1. **Mutation testing found real gaps that 100 % coverage hid.** After round 1 every line of
   `safetyChecks.js` ran, but 33 mutants were still not killed. Examples:
   - I only tested the minimum-age rule with a patient *below* the limit, never *on* it, so
     changing `<` to `<=` went unnoticed. A classic boundary-value miss.
   - I tested the 24 h total over the maximum but never *exactly at* it, so `>` vs `>=`
     survived.
   - My original `smallestGapHours` test used gaps of 4 h and 4 h, so a version that returned
     the wrong gap still passed. My round-2 "fix" still had the smallest gap first; only round
     3 caught it. This taught me to check that my test data can actually tell two answers apart.
2. **An integration test failed for the right reason.** My original SAF-5 test expected 422 but
   got 401: moving the fake clock 3 hours had expired the nurse's session. The code was right
   (SEC-4); my test was wrong. It also showed me that time-based rules interact with sessions,
   which I then tested on purpose (29 vs 30 minutes).
3. **The UI walkthrough found a usability weakness** (details in ACCEPTANCE_AND_USABILITY.md):
   the variant B read-back shows the expected patient's *name* but the scanned band only as a
   *number*, so the nurse must compare two numbers to notice a mismatch.

**Bugs found during development, and how the suite guards them.** I found and fixed 11 real
bugs (D1–D11) while building and testing WardRx. The most important ones are below. Each has a
test that fails if the bug comes back, and the starred ones were put back into a copy of the code
by `scripts/seed-faults.sh` to prove it (LO4).

| Bug | What went wrong | How I found it | Test that guards it now |
|---|---|---|---|
| D2 | Prescribing the *recommended* paracetamol dose was immediately blocked (6000 mg/day planned) | Exploratory end-to-end journey | System test: "prescribe suggested dose" is never blocked; unit `suggestFrequencyHours` |
| D4 \* | A password typed into the username box was saved in the audit log | Requirements review | Security: "password typed as username" (AUD-2) |
| D5 \* | "1000 mg every 5 hours" was accepted, but that puts 5000 mg in one 24 h window (max 4000). My first test made the same wrong assumption and passed | Boundary value tests | Unit: "every 5 h → MAX_DAILY_DOSE blocked" |
| D6 \* | The wristband check accepted `true`, `[1]` or `"1"` as patient 1 | Code inspection | Integration: wristband non-number → 400 |
| D7 \* | `constructor` or `__proto__` as an action name crashed the state machine | Static analysis triage | Unit: inherited names refused |
| D8 | A login with `username: {"toString": {}}` gave a 500 and was not audited | Robustness testing with malformed input | Security: non-text login fields → 401 |
| D11 \* | A 49 kg 17-year-old was recommended 725 mg amoxicillin (adult dose 500 mg). The code matched FR-3; the *requirement* was wrong | Checking doses either side of the adult boundary | Unit: "weight-based dose ≤ adult dose" |

Two lessons carried over from these. D5 and D11 both sat right next to a boundary I had
"tested", which is why I check the value *on* each side of every boundary, not just
which side you land on. D6 slipped through my early tests because every one sent a perfect integer,
which is why the wristband test here deliberately sends `"1"`, `true`, `[1]` and `1.5`.

**How complete are the results?**
- *Strong:* the three domain files (100 % lines, 92.5 % mutation, all boundaries and all
  model paths), and security of the auth service (every SEC requirement tested at its
  boundary).
- *Adequate:* end-to-end behaviour (one full journey, one robustness batch, one load test).
- *Weak:* usability targets USA-1 and USA-4 are designed but not measured with people; files
  outside the focus set are only covered indirectly.

**Conclusion.** With a fairly small suite, I can make strong claims about
the files that matter most, because I measured the *quality* of the tests (mutation score,
seeded faults) and not just their number.
