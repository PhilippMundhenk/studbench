// The container smoke test's browser step (tools/container-smoke.sh with SMOKE_BROWSER=1): the real
// container with a downloaded library, opened over plain http on a name that is not localhost, so the
// page is not a secure context (#95). STUDBENCH_URL is the container's address on 127.0.0.1.
import { defineConfig } from '@playwright/test';

const url = new URL(process.env.STUDBENCH_URL ?? 'http://127.0.0.1:8080/');
url.hostname = 'studbench.test';

export default defineConfig({
  testDir: 'tests/smoke',
  testMatch: '*.smoke.js',
  timeout: 60000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: url.href,
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'allow', // as in a real browser
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP studbench.test 127.0.0.1'] },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
