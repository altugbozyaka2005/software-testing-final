# LO1 – Analysing requirements to choose testing strategies

In this document I explain which requirements I chose to test, at which level, how I test
each one and why I think that approach fits. The requirements themselves are listed in
[REQUIREMENTS.md](REQUIREMENTS.md).

## 1.1 Range of requirements

Rather than trying to cover every possible requirement, I started from the **stakeholders** and
asked "what would hurt this person most if it went wrong?". That gave me 28 requirements of different types:

| Type | Examples | Why it matters |
|---|---|---|
| **Functional** (6) | FR-3 dose calculation, FR-5 prescription lifecycle | The doctor and nurse rely on the right answer |
| **Safety** (7) | SAF-1 allergy, SAF-5 dose interval, SAF-7 wristband | A failure here directly harms a patient |
| **Security / privacy** (9) | SEC-2 lockout, SEC-3 admin cannot see patients, AUD-2 no passwords in logs | Patient privacy (UK GDPR) and trust in the audit trail |
| **Measurable quality** (4) | PERF-1 p95 < 200 ms, REL-1 no 500s, USA-1 ≤ 60 s per dose | Can be checked against a number |
| **Qualitative** (2) | USA-2 "reasons in plain language", USA-4 variant B is safer | Needs human judgement as well as tests |

Bugs I found during development shaped this list. D11 was a **requirements** defect: FR-3 never said
that a child's weight-based dose must not exceed the adult dose, so a 49 kg 17-year-old was
recommended 725 mg of amoxicillin when the adult dose is 500 mg, and the code was "correct". FR-3
now states that cap, and I test it directly. D4 (a password typed into the username box ended up in
the audit log) is why AUD-2 is its own requirement.

I deliberately included safety and security requirements and not just "does it work", because
for a hospital system the most important behaviour is what the system **refuses** to do.

## 1.2 Levels of requirements

I sorted each requirement by the smallest level where it can be checked properly:

- **Unit** – rules that live in one pure function, e.g. "eGFR 59 gives 75 % of the dose"
  (FR-3, in `doseCalculator.js`), "a dose 3.99 h after the last one is blocked" (SAF-5, in
  `safetyChecks.js`), "a nurse cannot verify" (FR-5, in the state machine).
- **Integration** – requirements that only hold if several parts work together, e.g. SAF-7:
  the route, the prescription service, the safety check and the database must all agree that
  `"1"` (a string) is not the same as patient `1`. Most security requirements (SEC-1..6) are
  here too, because they depend on middleware + auth service + database.
- **System** – properties of the whole running server: REL-1 (no input crashes it), REL-3
  (health check), PERF-1 (latency under load).
- **Acceptance** – what each stakeholder would sign off: "as a nurse, when a dose is refused
  I am told why, with numbers" (USA-2), and the usability targets USA-1 and USA-4 that only real
  users can confirm.

Some requirements appear at more than one level on purpose. SAF-1 (allergy) is tested as a unit
rule, through the API, and as the patient's acceptance story, because a correct rule is useless
if the service forgets to call it.

## 1.3 Testing approach for each requirement

| Requirement(s) | Level | Approach | Tool |
|---|---|---|---|
| FR-3 dose rules | Unit | **Equivalence partitioning + boundary values**: 17/18 years, 49.9/50 kg, eGFR 60/59/30/29 | Jest `test.each` tables |
| SAF-1, 2, 5, 6, 8 | Unit | **Boundary values on time** (3.99 h / 4 h; 23.99 h / 24 h) and a **decision table** for the witness rule | Jest |
| FR-5, FR-7 state machine | Unit | **Model-based testing**: every valid transition, every invalid ("sneak path") pair, every wrong role, generated from the transition table | Jest loops |
| FR-4, FR-6, SAF-7, SAF-8, AUD-1 | Integration | **Workflow tests** through HTTP with an in-memory database and a fake clock | Jest + supertest |
| SEC-1..6, SEC-8, AUD-2 | Integration | **Security tests**: role × endpoint matrix, SQL-injection strings, lockout and session boundaries, header checks, looking for secrets in logs | Jest + supertest |
| REL-1, REL-3, PERF-1 | System | **Black-box tests** on the real server process: a batch of malformed requests, a load of 200 requests 20 at a time | Jest + `fetch` |
| USA-2, stakeholder stories | Acceptance | **Given/When/Then user stories**, one per stakeholder | Jest |
| Nurse journey, USA-4 design | Acceptance | **UI tests in a real browser** for variant A and B | Playwright + Chrome |
| USA-1, USA-4 targets | Acceptance | **Usability study** with think-aloud, task timing and SUS (designed, see ACCEPTANCE_AND_USABILITY.md) | People + built-in telemetry |
| Quality of the tests themselves | – | **Mutation testing** on the 3 domain focus files | Stryker |

## 1.4 Is this approach appropriate?

**Why it fits.** The safety rules are pure functions with sharp numeric limits, so boundary
value analysis is the natural technique: most real bugs in this kind of code are "`<` vs `<=`"
mistakes. A bug I found during development shows this: D5 (`Math.floor` instead of `Math.ceil` in the daily
total, so "1000 mg every 5 h" was accepted) sat exactly on a boundary. The state machine is literally a table, so generating tests from the table (model-
based testing) checks *all* 30 state/event pairs instead of the few I would think of by hand.
Security rules depend on how the layers are wired, so testing them through HTTP is more
convincing than mocking. Mutation testing then tells me whether my boundary tests are strong
enough, which coverage alone cannot.

**Limitations I am aware of.**
- *Integration tests use an in-memory database and a fake clock.* This makes them fast and
  repeatable, but it is not the real deployment. I reduce this risk with system tests on the
  real server process.
- *PERF-1 is a simplified load test* (200 requests on a laptop/CI runner), not a realistic ward
  with hundreds of patients over hours. Good enough to catch a big regression, not to prove
  capacity.
- *Usability targets (USA-1, USA-4) cannot be automated.* Automated UI tests show the journey
  works, but not that a tired nurse would notice the read-back. That is why I designed a study
  with people instead of pretending a script can answer it.
- *I narrowed the scope on purpose.* Files such as `validation.js` and `patientService.js` are
  only covered indirectly. I accept this because their failures are less harmful (a bad patient
  name is rejected, not given a drug), and I state it openly in LO4.
- *Most tests were written after the code*, so this is not pure TDD. Where mutation testing showed a gap, I wrote the missing test and
  re-ran Stryker to confirm it kills the mutant (i.e. it would fail on that faulty code).
