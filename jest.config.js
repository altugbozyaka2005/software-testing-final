'use strict';

module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/**/*.test.js'], // *.spec.js files are the Playwright UI tests
  coverageDirectory: 'reports/coverage',
  coverageReporters: ['text', 'html', 'json-summary'],
  // I only measure (and gate) coverage on the files I chose to focus on.
  collectCoverageFrom: [
    'src/domain/doseCalculator.js',
    'src/domain/safetyChecks.js',
    'src/domain/prescriptionStateMachine.js',
    'src/services/authService.js',
  ],
  // CI fails if coverage of a focus file drops below these (LO4 target levels).
  coverageThreshold: {
    './src/domain/doseCalculator.js': { lines: 100, branches: 95 },
    './src/domain/safetyChecks.js': { lines: 100, branches: 95 },
    './src/domain/prescriptionStateMachine.js': { lines: 100, branches: 95 },
    './src/services/authService.js': { lines: 95, branches: 90 },
  },
};
