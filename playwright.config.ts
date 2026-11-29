import { defineConfig, devices } from '@playwright/test'

// End-to-end tests against the local Supabase stack of buspilot-org/server
// (seeded demo school). See README, "End-to-end tests".
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3100'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './tests/e2e/global-setup.ts',
  use: {
    baseURL,
    // Japanese first: the console's default language.
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'ja-JP' } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        // The static build served like production: Cloudflare's local
        // runtime with the same SPA fallback and _headers (CSP) as
        // office.buspilot.org. Supabase settings come from .env.
        command: 'pnpm generate && pnpm exec wrangler dev --port 3100',
        url: baseURL,
        reuseExistingServer: true,
        // A position URL for the phone setup QR code (shifts.spec.ts). It is
        // baked into the static build: stop a server still running from an
        // older build, or the QR test fails on its address.
        env: { NUXT_PUBLIC_POSITIONS_URL: process.env.NUXT_PUBLIC_POSITIONS_URL ?? 'http://localhost:8787/v1/positions' },
        timeout: 240_000,
      },
})
