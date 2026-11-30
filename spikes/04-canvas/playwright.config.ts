import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests', reporter: 'list', fullyParallel: true,
  webServer: { command: 'npx vite', port: 5199, reuseExistingServer: true },
  use: { baseURL: 'http://localhost:5199' },
  projects: ['chromium', 'firefox', 'webkit'].map((b) => ({ name: b, use: { ...devices[`Desktop ${b === 'chromium' ? 'Chrome' : b === 'firefox' ? 'Firefox' : 'Safari'}`] } })),
});
