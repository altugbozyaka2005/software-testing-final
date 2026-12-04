# LO4 – Limitations of the testing, targets and statistics

## 4.1 Gaps and omissions

**In the focus files**
- **18 surviving mutants are message texts.** Of the 15 safety-check messages, only the bedside
  minimum-interval one is checked word for word (by the nurse acceptance story). If someone emptied the allergy message, no
  test would fail, even though USA-2 says every block must explain itself. That is a real gap
  in testing USA-2.
- **My tests checked *that* the system refuses, more than *what it says*.** Code review (LO5)
  found two issues all tests missed: a blocked dose at 3 h 58 min is reported as "4.0 h ago"
  (R1), and the lockout message reveals that a username exists (R2). My SEC-1 test only
  compared a single failed attempt, not what happens after the 5th.
- **Some safety rules are guarded by a single test.** Fault seeding showed that the old D5
  (daily total), D11 (child dose above adult dose) and D6 (wristband type coercion) bugs are
  each caught by exactly **one** test. If that one test were deleted or weakened, the bug could
  come back silently.
- **54 mutants in the state machine's transition table were ignored** by Stryker as "static"
  (the table is built once when the file loads). My model-based tests do check every table
  entry, but the mutation score cannot prove it.
- **3 branches in `authService.js` are not covered** because they cannot be reached through the
  API (e.g. a session whose user was deleted). They are defensive code; I would need a unit test
  with a fake repository to reach them.

**Outside the focus files (accepted on purpose)**
- `validation.js` (51.8 % lines) and `patientService.js` (47.6 % lines) are only covered
  indirectly. A bug in patient date-of-birth validation would probably not be caught.
- **Time zones and real files:** all tests use a fake clock in UTC and an in-memory database.
  During development I found a real time-zone bug (D3: ages wrong for an hour after midnight in
  British Summer Time) by reviewing the requirements, but no automated test here would catch it.

**In the process**
- **No usability data yet.** USA-1 and USA-4 are designed but not measured.
- **No concurrency test:** two nurses giving the same dose at the same moment.
- **Performance is small-scale:** 200 requests on a 2-core machine, 7 patients in the database.

## 4.2 Target levels and why

| Measure | Target | Reason for this level |
|---|---|---|
| Line coverage, 3 domain files | **100 %** | Small, pure, safety-critical; every line is a safety rule |
| Branch coverage, 3 domain files | **≥ 95 %** | Allows for defaults like `= []` that callers always fill in |
| Line / branch coverage, `authService.js` | **≥ 95 % / ≥ 90 %** | Security-critical, but has a few unreachable defensive branches |
| Mutation score, 3 domain files | **≥ 85 %** overall, **CI fails below 75 %** | Stryker's default thresholds treat 80 %+ as high; I set 85 % because these are safety rules. The 75 % break level leaves room for equivalent mutants so CI is not flaky |
| Boundaries | **100 %** of the numeric limits in REQUIREMENTS.md tested below / on / above | Off-by-one bugs are the most common bug in rules like these |
| Seeded faults caught | **100 %** | These are bugs that really happened; missing one would be unacceptable |
| PERF-1 | **p95 < 200 ms**, 0 % errors | From the requirement: a screen that takes longer feels slow to a nurse at the bedside |
| REL-1 | **0** server errors for malformed input | From the requirement |
| Whole-project coverage | **No target** | Deliberate: depth on the focus files instead |

## 4.3 Results compared with the targets

| Measure | Target | Achieved | Met? |
|---|---|---|---|
| Lines, 3 domain files | 100 % | 100 % | ✅ |
| Branches, 3 domain files | ≥ 95 % | 100 % / 100 % / 96.2 % | ✅ |
| `authService.js` lines / branches | ≥ 95 % / ≥ 90 % | 100 % / 92.9 % | ✅ |
| Mutation score | ≥ 85 % | **92.5 %** (round 1 was 83.6 % – below target) | ✅ after 2 rounds |
| Mutation score per file | – | dose 96.2 %, FSM 97.5 %, safety 88.9 % | `safetyChecks.js` is lowest |
| Boundaries tested | 100 % | 100 % (after round 2 added the "on the boundary" cases for min age and 24 h total) | ✅ |
| Seeded faults | 100 % | 8 / 8 | ✅ |
| PERF-1 p95 | < 200 ms | 31.6 ms mean of 10 runs (95 % CI 27.8–35.4) | ✅ |
| REL-1 | 0 errors | 0 / 10 | ✅ |
| USA-1, USA-4 | as in REQUIREMENTS.md | not measured | ❌ |

### A closer look at the mutation score
Of the 27 mutants still alive, I checked each one by hand:

| Kind | Count | Meaning |
|---|---|---|
| Message text emptied | 18 | **Real gap** (USA-2 messages not checked, see 4.1) |
| Equivalent or unreachable in practice | 9 | e.g. `times.length > 0` → `>= 0` gives the same result because `Math.max()` of nothing is `-Infinity`; a default `[]` that callers always replace |

If I leave out the 9 equivalent mutants, the score is 332 / 350 = **94.9 %**, so the real
weakness is almost entirely the untested message texts.

### Statistics on performance (10 repeated runs)
One run only tells me about that run, so I repeated the PERF-1 test 10 times
(data: [`docs/data/perf_10_runs.csv`](data/perf_10_runs.csv)):

| Statistic per run | Mean of 10 runs | Std. dev. | 95 % CI (t, 9 d.f.) | Min – max |
|---|---|---|---|---|
| Mean latency | 13.8 ms | 1.35 | 12.9 – 14.8 ms | 11.7 – 16.4 |
| p95 latency | 31.6 ms | 5.28 | 27.8 – 35.4 ms | 25.6 – 38.9 |
| Max latency | 43.5 ms | 6.32 | 39.0 – 48.0 ms | 36.1 – 56.9 |

Even the worst single request in all 2 000 (56.9 ms) is well under 200 ms, so PERF-1 holds with
a big margin **in this setting**. The p95 varies by about ±17 % between runs, which shows why
one run is not enough to compare two versions of the code: a change would need to move p95 by
more than about 10 ms before I could tell it apart from noise.

### What does this tell me about confidence?
- Mutation testing and fault seeding give two **independent** views that agree: the tests catch
  small logic changes (92.5 %) and real historical bugs (8 / 8). That gives me good confidence
  in the **safety logic** of the focus files.
- They say much less about **usability** and **realistic load**, which is where the remaining
  risk is.

## 4.4 What would be needed to reach / exceed the targets

| Gap | Action | Effort |
|---|---|---|
| USA-1, USA-4 not measured | Run the study in ACCEPTANCE_AND_USABILITY.md with 8 students | ~4 hours |
| 18 message mutants | Add one table test that checks every BLOCK message contains its key numbers (like the existing nurse story) | Small |
| R1, R2 from review | Fix the code (I froze it before the review) and turn the `test.failing` records into normal tests; extend SEC-1 to compare messages after 6 attempts | Small |
| Single-test safety rules | Add a second, independent test at another level for D5, D6, D11 (e.g. a system test that prescribes every 5 h) | Small |
| Static FSM mutants | Keep the exhaustive table tests; optionally run Stryker once without `ignoreStatic` and compare | Small |
| Unreachable auth branches | Unit test `authService` with a fake repository | Small |
| Time-zone bug class | Run the suite once with `TZ=Europe/London` and a clock set inside British Summer Time | Small |
| Concurrency | Fire two administer requests for the same dose with `Promise.all` and expect exactly one 201 | Small |
| Realistic load | Seed 500 patients and run a longer load test (e.g. with autocannon) a number of times | Medium |
