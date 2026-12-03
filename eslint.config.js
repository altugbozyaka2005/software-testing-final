'use strict';

// Static analysis = an automated first pass of code review (LO5).
// eslint-plugin-security flags common Node.js security smells.
const js = require('@eslint/js');
const globals = require('globals');
const security = require('eslint-plugin-security');

module.exports = [
  { ignores: ['node_modules/', 'reports/', '.stryker-tmp/', 'test-results/'] },
  js.configs.recommended,
  security.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: { complexity: ['warn', 12], eqeqeq: ['error', 'smart'] },
  },
  { files: ['public/**/*.js'], languageOptions: { sourceType: 'script', globals: { ...globals.browser } } },
  { files: ['tests/**/*.js'], languageOptions: { globals: { ...globals.jest } } },
];
