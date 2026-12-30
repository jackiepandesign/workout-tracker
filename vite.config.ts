import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative asset URLs, so the build works from any host or subfolder.
  base: './',
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    // Only unit tests; e2e/ belongs to Playwright.
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
