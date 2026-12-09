import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'public/vendor/', 'coverage/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 2025, sourceType: 'module', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  { files: ['public/js/**/*.js'], languageOptions: { globals: { ...globals.browser } } },
  { files: ['public/sw.js'], languageOptions: { sourceType: 'script', globals: { ...globals.serviceworker } } },
  // page.evaluate callbacks run in the browser
  { files: ['tests/e2e/**/*.js', 'tests/bench/**/*.js', 'tests/smoke/**/*.js', 'tools/**/*.js', 'tools/**/*.mjs', 'docs/**/*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
