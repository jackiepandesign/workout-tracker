import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative asset URLs, so the build works from any host or subfolder.
  base: './',
  plugins: [
    react(),
    VitePWA({
      // A new version waits until the user reloads; src/updates.ts registers the service worker and asks.
      registerType: 'prompt',
      injectRegister: false,
      workbox: { globPatterns: ['**/*.{html,js,css,svg,png,woff2,webmanifest}'] },
      // All paths are relative, so that the app can be installed from any host or subfolder.
      manifest: {
        name: 'Workout Tracker',
        short_name: 'Workouts',
        description: 'Log strength workouts on your phone. Works offline, with no account.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#f6f6f5',
        theme_color: '#f6f6f5',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
    // Only unit tests; e2e/ belongs to Playwright.
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
