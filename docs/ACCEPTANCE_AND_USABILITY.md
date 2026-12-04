# Acceptance and usability testing

Acceptance testing asks "would the people who use this sign it off?", which is a different
question from "does the code do what I wrote?". I approached it in four layers, from cheapest
to most realistic:

| Layer | What | Status |
|---|---|---|
| 1. Automated stakeholder stories | 7 Given/When/Then tests, one per stakeholder (`tests/acceptance/stakeholders.test.js`) | **Done, all pass** |
| 2. Automated UI acceptance | Nurse journey in Chrome for UI variant A and B, keyboard-only sign-in (`tests/acceptance/nurse-ui.spec.js`) | **Done, all pass** |
| 3. Heuristic walkthrough | I walked through the nurse screens against Nielsen's 10 usability heuristics | **Done, 4 issues + 1 positive below** |
| 4. Usability study with people (A/B) | Measures USA-1 and USA-4 | **Designed, not yet run** |

## 1–2. Automated acceptance tests

The stories are written in the stakeholder's words, for example:

> **Nurse:** "When a dose is refused, the message tells me why, with the numbers."
> *Given* a dose was given 3 hours ago, *when* I try the next one, *then* I see exactly
> "Last dose was 3.0 h ago; minimum interval is 4 h".

The browser tests drive the real screens, so they also check that what the API returns is
actually shown to the nurse. Screens captured by the tests (`SCREENSHOTS=1 npm run test:ui`):

| Variant A – give dose form | Variant A – wrong wristband | Variant B – read-back |
|---|---|---|
| ![](images/variantA-form.png) | ![](images/variantA-wrong-patient.png) | ![](images/variantB-readback.png) |

## 3. Heuristic walkthrough of the nurse's "give a dose" task

I played the role of a first-time nurse and stepped through: patient list → patient → *Give
dose* → scan band → result. For each step I asked which of Nielsen's heuristics could be broken.

| # | Finding | Heuristic | Severity (0–4) | Suggested change |
|---|---|---|---|---|
| U1 | In variant B the read-back says "Give 500 mg Paracetamol to **Bob Bedside (ID 8)**?" but shows the scanned band only as "Wristband scanned: **1**". If the nurse scanned the wrong band, the screen still shows the *right* patient's name, so the nurse has to compare two numbers to notice. The server still blocks it, so this is a usability issue, not a safety hole. | Error prevention; recognition rather than recall | 3 | Show the scanned patient's *name* next to the expected one, in red when they differ |
| U2 | The wrong-patient message says the band "does not match" but not **whose** band was scanned, so the nurse cannot tell if they picked up the wrong band or mistyped. | Help users recognise, diagnose and recover | 2 | "Band 1 belongs to John Adult, not Alice Acceptance" |
| U3 | Error text starts with "BLOCK:", which is system language, not ward language. | Match between system and real world | 1 | Drop the prefix or say "Not allowed:" |
| U4 | The patient list does not show the wristband ID, so a nurse cannot check the number before going to the bedside. | Visibility of system status | 1 | Add an ID column |
| U5 | Good: the wristband field gets focus automatically and the result message says exactly what was recorded ("Recorded: 1000 mg Paracetamol given to …"). | Visibility of system status | – | Keep |

I did **not** change the application to fix these, because I had frozen the code for the
evaluation; they are recommendations, and U1 is exactly what the A/B study below is
meant to measure.

## 4. Usability study design (A/B, for USA-1 and USA-4)

### Questions and hypotheses
- **USA-1:** Can a first-time user record a routine dose in a median of **≤ 60 s** with **≤ 1** error?
- **USA-4 (A/B):** Does variant B's read-back reduce **wrong-patient submissions**, without
  making routine doses more than **20 %** slower?
  - H0: the proportion of planted mismatches that get submitted is the same in A and B.
  - H1: it is lower in B.

### Design
- **Participants:** 8 students who have never seen WardRx, standing in for nurses (the biggest
  threat to validity – see below).
- **Within-subjects, counterbalanced:** everyone uses both variants; half start with A, half
  with B, so learning effects cancel out. Paired data also suits a small sample.
- **Tasks per variant:** 4 dose tasks on task cards – 3 routine + 1 **planted mismatch** (the
  card gives a wristband number that belongs to a different patient). The mismatch position
  changes between participants so it cannot be predicted.
- **Think-aloud** during the tasks, and the **SUS** questionnaire after each variant.

### What is measured, and how
| Measure | Source |
|---|---|
| Task time, number of errors, success | Built-in telemetry (`POST /api/ux-events`, tagged with the variant; tested by the researcher story) |
| Was a planted mismatch **submitted**? | Telemetry `submitted` step + audit log `WRONG_PATIENT` block |
| Did they understand the block reason? (USA-2) | After each block: "in your own words, why was this refused?" – scored correct / partly / wrong |
| Satisfaction | SUS score (0–100) per variant |

### Planned analysis
- **USA-1:** median time and errors for the first routine task, with a bootstrap 95 % CI for the median.
- **USA-4 safety:** wrong-patient submissions A vs B. With pairs, McNemar's test is the right
  choice; with only 8 pairs it has little power, so I will mainly report the counts and the
  difference with a confidence interval, not just a p-value.
- **USA-4 speed:** paired difference in routine task time (B − A) with the Wilcoxon signed-rank
  test, and the ratio of medians compared with the 1.2 limit.
- **SUS:** mean per variant; above 68 is usually read as "above average".

### Session script (about 20 minutes per person)
1. Consent: "We are testing the software, not you. All patients are fictional."
2. 2-minute introduction showing variant A once.
3. Block 1 (4 tasks in the first variant) → SUS.
4. Block 2 (4 tasks in the other variant) → SUS.
5. Debrief: "Did you notice anything wrong on any card?"

### Data sheet (to fill in)

| Participant | Order | Variant | Task | Time (s) | Errors | Mismatch submitted? | Reason understood? | SUS |
|---|---|---|---|---|---|---|---|---|
| P01 | A→B | A | 1 | | | – | | |
| … | | | | | | | | |

### Threats to validity
- Students are not nurses: no time pressure, no real patients, no fatigue at 3 am. Results can
  show *relative* differences between A and B but say little about absolute times on a ward.
- 8 participants is too few for a confirmatory test; this is a formative study to find problems.
- Participants may guess the study is about wrong-patient errors after the first mismatch, so
  only the first mismatch per participant is the cleanest data point.
- I designed the UI walkthrough and the study myself, so I might be biased towards finding what
  I expect; a second evaluator would help.

### Acceptance criteria and sign-off
I would ask the **nurse** stakeholder (here: a nursing student or lecturer) to sign off on
USA-1 and USA-2, and the **clinical safety officer** to sign off on USA-4. Until the study is
run, USA-1 and USA-4 count as **not yet accepted**.
