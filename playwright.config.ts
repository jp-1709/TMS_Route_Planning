import { defineConfig } from '@playwright/test'

// Runs against the production build: `npm run build` first.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 3,
  timeout: 20_000,
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1440, height: 860 },
    launchOptions: { executablePath: process.env.CHROME_PATH },
  },
  webServer: { command: 'node node_modules/vite/bin/vite.js preview --port 4173', url: 'http://localhost:4173', reuseExistingServer: true },
})
