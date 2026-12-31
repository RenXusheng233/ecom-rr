import { defineConfig, devices } from '@playwright/test'

const root = process.env.E2E_DIR
const api = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
if (!root || api !== 'http://127.0.0.1:18004') {
  throw new Error('Start the isolated suite with pnpm test:e2e')
}

const storefront = 'http://127.0.0.1:13000'

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  use: { baseURL: storefront },
  projects: [
    {
      name: 'storefront-desktop',
      testMatch: '**/storefront/*.spec.ts',
      use: devices['Desktop Chrome'],
    },
    {
      name: 'storefront-mobile',
      testMatch: '**/storefront/*.spec.ts',
      use: devices['Pixel 5'],
    },
  ],
  webServer: [
    {
      cwd: root + '/store-api',
      command: 'node dist/main.js --local-development',
      env: {
        PORT: new URL(api).port,
        STORE_CHECKOUT_RETURN_ORIGIN: storefront,
      },
      url: api + '/products',
      reuseExistingServer: false,
    },
    {
      cwd: root + '/client',
      command: `node_modules/.bin/next start --hostname 127.0.0.1 --port ${new URL(storefront).port}`,
      url: storefront,
      reuseExistingServer: false,
    },
  ],
})
