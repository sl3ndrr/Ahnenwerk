import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  workers: 3,
  use: {
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
})
