# WardRx – Software Testing portfolio (simplified version)

WardRx is a small hospital-ward medication service: **doctors prescribe, pharmacists verify,
nurses give doses at the bedside**. Safety interlocks (allergy, age, kidney function, dose
limits, dose interval, 24-hour maximum, wristband check, controlled-drug witness) stop harmful
actions, and role-based security plus an audit trail protect patient data.

> Teaching system. Drug values are simplified and are **not clinical guidance**.

This repository is the second, simplified version of my coursework. The application code in
`src/` and `public/` is **unchanged** from my first version
([altugbozyaka2005/software-testing](https://github.com/altugbozyaka2005/software-testing)).
What I changed is the testing: instead of trying to test everything, I picked **4 focus files**
and **19 requirements** that matter most to the stakeholders, and tested those properly with a
range of techniques.

## Where to find the evidence for each learning outcome

| LO | Document |
|---|---|
| Requirements, stakeholders | [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) |
| LO1 Requirements → test strategy | [docs/LO1_Requirements_and_Strategy.md](docs/LO1_Requirements_and_Strategy.md) |
| LO2 Test plan + instrumentation | [docs/LO2_Test_Plan_and_Instrumentation.md](docs/LO2_Test_Plan_and_Instrumentation.md) |
| LO3 Techniques, coverage, results | [docs/LO3_Testing_and_Results.md](docs/LO3_Testing_and_Results.md) and [docs/LO3_Test_Results.md](docs/LO3_Test_Results.md) |
| LO4 Limitations, targets, statistics | [docs/LO4_Evaluation.md](docs/LO4_Evaluation.md) |
| LO5 Code review + CI | [docs/LO5_Review_and_CI.md](docs/LO5_Review_and_CI.md) |
| Acceptance + usability testing | [docs/ACCEPTANCE_AND_USABILITY.md](docs/ACCEPTANCE_AND_USABILITY.md) |
| Portfolio (3 pages) | [portfolio/Portfolio.docx](portfolio/Portfolio.docx) |

Word copies of the LO documents are in [`docs/word/`](docs/word).

## Focus files

| File | Why I chose it | Main techniques |
|---|---|---|
| `src/domain/doseCalculator.js` | Wrong dose = direct harm to a patient | Equivalence partitioning, boundary values, mutation |
| `src/domain/safetyChecks.js` | All safety interlocks live here | Boundary values on time, decision table, mutation |
| `src/domain/prescriptionStateMachine.js` | Controls who can do what, when | Model-based testing (all transitions + sneak paths), mutation |
| `src/services/authService.js` | Login, lockout, sessions – the security front door | Security integration tests |

## Running it

Needs Node.js 22.13 or newer.

```bash
npm install
npm start                 # http://localhost:3000  (demo password for all accounts: WardRx-demo-2026)

npm test                  # all Jest tests: unit, integration, security, system, acceptance
npm run test:coverage     # + coverage of the 4 focus files (fails below the thresholds)
npm run test:ui           # UI acceptance tests in Chrome (Playwright)
npm run test:mutation     # Stryker mutation testing of the 3 domain focus files (~5 min)
npm run lint              # ESLint + security plugin
```

Demo accounts: `dr.hassan` (doctor), `ph.patel` (pharmacist), `rn.okafor` / `rn.smith`
(nurses), `admin`. Open `http://localhost:3000/?variant=B` to see UI variant B (read-back
before giving a dose).

## Test suite layout

```
tests/
  unit/          doseCalculator, safetyChecks, stateMachine        (white box, fast)
  integration/   prescribing workflow, security                    (HTTP + services + in-memory DB)
  system/        real server process, black box over HTTP          (journey, robustness, performance)
  acceptance/    one user story per stakeholder (Jest) + nurse UI journey in Chrome (Playwright)
  helpers.js     test scaffolding: in-memory DB, FakeClock, captured logger
.github/workflows/ci.yml   CI pipeline: lint -> tests + coverage gate -> UI acceptance + mutation
```
