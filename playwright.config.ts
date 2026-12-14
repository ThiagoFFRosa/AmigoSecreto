import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  globalSetup: './tests/browser/setup.ts',
  timeout: 45_000,
  fullyParallel: true,
  use: { screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'chrome-tv', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 810 } } },
    { name: 'chrome-android', use: { ...devices['Pixel 7'], viewport: { width: 360, height: 740 } } },
    { name: 'webkit-iphone', use: { ...devices['iPhone 13'] } },
  ],
})
