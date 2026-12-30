import { defineConfig } from '@playwright/test'

const PORT = 4390
const url = `http://localhost:${PORT}`

export default defineConfig({
  testDir: 'e2e',
  // Each test has its own browser context, so its own data.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: url,
    browserName: 'chromium',
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url,
    // Never a server that is already running, which could hold an older build.
    reuseExistingServer: false,
  },
})
