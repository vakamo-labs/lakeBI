import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5199', testIdAttribute: 'data-test', viewport: { width: 1440, height: 900 } },
  webServer: { command: 'npm run dev', url: 'http://localhost:5199', reuseExistingServer: true, timeout: 120_000 },
});
