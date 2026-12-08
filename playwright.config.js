// Browser tests against the static app (tools/serve.js). WebGL runs on SwiftShader, so the
// same pictures come out on every machine.
import { defineConfig } from '@playwright/test';

export const PORT = 8123;
// the simulated Studstash (tests/helpers/studstash-sim.js); the page may connect to it (CSP, tools/serve.js)
export const STUDSTASH_PORT = 8124;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['blob'], ['list']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
    serviceWorkers: 'block', // page.route() does not see requests a service worker handles; pwa.spec.js allows them
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: [{
    command: `node tools/serve.js --port ${PORT} --studstash http://127.0.0.1:${STUDSTASH_PORT}/`,
    url: `http://127.0.0.1:${PORT}/health`,
    reuseExistingServer: false,
  }, {
    command: `node tests/helpers/studstash-sim.js --port ${STUDSTASH_PORT}`,
    url: `http://127.0.0.1:${STUDSTASH_PORT}/health`,
    reuseExistingServer: false,
  }],
});
