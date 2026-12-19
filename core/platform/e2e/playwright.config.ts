import { defineConfig, devices } from '@playwright/test';
import { portalIds } from './src/portals.ts';
import type { PortalOptions } from './src/fixtures.ts';

const ci = !!process.env.CI;

/**
 * One project per portal. A project runs in one worker, so a portal has one server and one database, and portals run
 * side by side. `--shard` splits by test, so a portal may be shared by two shards; each starts its own server.
 */
export default defineConfig<object, PortalOptions>({
  testDir: 'tests',
  fullyParallel: true,
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : ci ? 3 : 6,
  forbidOnly: ci,
  retries: 0, // a test that passes only the second time hides a bug
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list', { printSteps: false }], ['./src/report.ts']],
  use: {
    ...devices['Desktop Chrome'],
    // In CI Playwright's own Chromium; locally an installed browser: E2E_CHANNEL=chrome or msedge.
    channel: process.env.E2E_CHANNEL || undefined,
    trace: 'off',
    screenshot: 'only-on-failure',
    locale: 'en-GB',
    timezoneId: 'UTC',
  },
  projects: portalIds().map((portal) => ({
    name: portal,
    grep: new RegExp(`@${portal}(?![a-z])`),
    workers: 1,
    use: { portal },
  })),
});
