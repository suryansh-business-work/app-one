import { defineConfig, devices } from '@playwright/test';

// Browser end-to-end tests. BASE_URL is the site under test: the isolated test stack by default
// (deploy/test-stack), or production for the post-deploy smoke run (read-only specs only).
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  retries: 1,
  reporter: [['list']],
  use: { baseURL: process.env['BASE_URL'] ?? 'http://127.0.0.1:18080', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
