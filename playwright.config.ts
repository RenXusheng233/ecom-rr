import { defineConfig, devices } from '@playwright/test'

const root = process.env.E2E_DIR
const api = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
const storefront = process.env.STORE_CHECKOUT_RETURN_ORIGIN
const admin = process.env.STORE_ADMIN_ORIGIN
if (
  !root ||
  api !== 'http://127.0.0.1:18004' ||
  process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL !== api ||
  storefront !== 'http://127.0.0.1:13000' ||
  admin !== 'http://127.0.0.1:13001'
) {
  throw new Error('Start the isolated suite with pnpm test:e2e')
}

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  // Stay below the API's four concurrent login checks.
  workers: 3,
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
    {
      name: 'admin-desktop',
      testMatch: '**/admin/*.spec.ts',
      use: { ...devices['Desktop Chrome'], baseURL: admin },
    },
  ],
  webServer: [
    {
      cwd: root + '/store-api',
      command: 'node_modules/.bin/tsx test/start-e2e.ts',
      env: { PORT: new URL(api).port },
      url: api + '/products',
      reuseExistingServer: false,
    },
    {
      cwd: root + '/client',
      command: `node_modules/.bin/next start --hostname 127.0.0.1 --port ${new URL(storefront).port}`,
      url: storefront,
      reuseExistingServer: false,
    },
    {
      cwd: root + '/admin',
      command: `node_modules/.bin/next start --hostname 127.0.0.1 --port ${new URL(admin).port}`,
      url: admin + '/sign-in',
      reuseExistingServer: false,
    },
  ],
})
