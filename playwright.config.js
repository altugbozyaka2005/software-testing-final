'use strict';

const { defineConfig } = require('@playwright/test');

const PORT = 3100;

// UI acceptance tests only (tests/acceptance/*.spec.js). Uses the Google Chrome that is
// already installed (locally and on GitHub's ubuntu runners), so no browser download.
module.exports = defineConfig({
  testDir: 'tests/acceptance',
  testMatch: '*.spec.js',
  timeout: 30_000,
  reporter: [['list'], ['html', { outputFolder: 'reports/ui-acceptance', open: 'never' }]],
  use: { baseURL: `http://localhost:${PORT}`, channel: 'chrome', screenshot: 'only-on-failure' },
  webServer: {
    command: 'node src/server.js',
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { PORT: String(PORT), DB_FILE: ':memory:', LOG_LEVEL: 'warn', STRICT_INVARIANTS: '1' },
  },
});
