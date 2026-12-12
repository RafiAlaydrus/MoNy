// Playwright config for the audit's browser tests (tests/audit/e2e).
// The older tests in this folder are plain node scripts and are not run by this.
const fs = require('fs');
const { defineConfig, devices } = require('@playwright/test');

// WebKit is the engine closest to iPhone Safari. It is only added when its
// browser is installed (npx playwright install webkit).
const webkitInstalled = (() => {
  try { return fs.existsSync(require('playwright-core').webkit.executablePath()); } catch (_) { return false; }
})();

const FLOWS = /flows\.spec\.js|a11y\.spec\.js|pwa\.spec\.js/;
const PORT = Number(process.env.AUDIT_PORT || 4321);

module.exports = defineConfig({
  testDir: './audit/e2e',
  timeout: 120000,
  expect: { timeout: 5000 },
  workers: process.env.CI ? 2 : 3,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'audit/results/playwright.json' }]],
  use: {
    baseURL: `http://localhost:${PORT}/`,
    serviceWorkers: 'block',
    trace: 'off',
    acceptDownloads: true,
    timezoneId: 'Asia/Kuala_Lumpur',
    locale: 'en-MY',
  },
  webServer: {
    command: `node audit/helpers/static-server.cjs`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: true,
    env: { AUDIT_PORT: String(PORT) },
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'iphone-chromium', testMatch: FLOWS, use: { ...devices['iPhone 14'], browserName: 'chromium' } },
    ...(webkitInstalled ? [{ name: 'iphone-webkit', testMatch: FLOWS, use: { ...devices['iPhone 14'] } }] : []),
  ],
});
