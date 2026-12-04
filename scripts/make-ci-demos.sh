#!/bin/bash
# Creates the two "red pipeline" demonstrations for LO5.4 on a separate branch, ci-demo-red.
# main is never changed. Run from the project folder, after main has been pushed:
#   bash scripts/make-ci-demos.sh
#
#   Demo 1: put fixed bug D5 back in            -> the tests job should FAIL, later jobs skipped
#   Demo 2: bug fixed again, account tests gone -> all tests pass, but the coverage gate FAILS
set -e

if [ -n "$(git status --porcelain)" ]; then
  echo "You have unsaved changes. Commit or undo them first."; exit 1
fi

git checkout -b ci-demo-red

# Demo 1
node -e "
const fs = require('fs'); const p = 'src/domain/safetyChecks.js';
fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('Math.ceil(24 / frequencyHours)', 'Math.floor(24 / frequencyHours)'));"
git commit -am "CI demo 1 (do not merge): put fixed bug D5 back in (floor instead of ceil in the daily total)"
git push -u origin ci-demo-red

echo "Waiting 60 seconds so GitHub starts a separate run for each demo..."
sleep 60

# Demo 2
git checkout main -- src/domain/safetyChecks.js
node -e "
const fs = require('fs'); const p = 'tests/integration/security.test.js';
const s = fs.readFileSync(p, 'utf8');
fs.writeFileSync(p, s.slice(0, s.indexOf(\"\ndescribe('FR-8 account management\")) + '\n');"
git commit -am "CI demo 2 (do not merge): bug fixed again, but the FR-8 account tests are deleted"
git push

git checkout main
echo
echo "Done. Open the Actions tab on GitHub: the two runs on ci-demo-red should both go red."
