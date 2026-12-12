import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './scramble',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:5180', viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: 'node scramble/serve.ts',
    url: 'http://127.0.0.1:5180/',
    env: { CAVIMG_TTL: '3' },
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
