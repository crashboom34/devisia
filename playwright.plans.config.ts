import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'plans-metres.spec.ts',
  timeout: 60_000,
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:3013',
    browserName: 'chromium',
    channel: 'msedge',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
