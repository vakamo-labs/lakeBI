import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests', reporter: 'list', workers: 1,
  webServer: { command: 'npx vite --port 5198 --strictPort', port: 5198, reuseExistingServer: true },
  use: { baseURL: 'http://localhost:5198' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }, { name: 'firefox', use: { browserName: 'firefox' } }, { name: 'webkit', use: { browserName: 'webkit' } }],
});
