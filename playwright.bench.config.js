// The performance benchmark (#41): a synthetic 5,000-part model in the real app, timed in the
// browser. Not part of `npm test`; CI runs it as its own job and writes the numbers to the summary.
import { defineConfig } from '@playwright/test';
import base, { PORT } from './playwright.config.js';

export default defineConfig({
  ...base,
  testDir: 'tests/bench',
  testMatch: '**/*.bench.js',
  timeout: 15 * 60 * 1000,
  reporter: 'list',
  use: { ...base.use, baseURL: `http://127.0.0.1:${PORT}` },
});
