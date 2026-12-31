import { join } from 'node:path'

export function requireE2eEnvironment() {
  const { E2E_DIR, E2E_ADMIN_PASSWORD, E2E_CUSTOMER_PASSWORD } = process.env
  const database = URL.parse(process.env.STORE_DATABASE_URL ?? '')
  if (
    !E2E_DIR ||
    __dirname !== join(E2E_DIR, 'store-api', 'test') ||
    database?.hostname !== '127.0.0.1' ||
    database.pathname !== '/store_e2e' ||
    process.env.STORE_STRIPE_TEST_SECRET_KEY ||
    process.env.STRIPE_WEBHOOK_SECRET ||
    !E2E_ADMIN_PASSWORD ||
    !E2E_CUSTOMER_PASSWORD
  ) {
    throw new Error('Use pnpm test:e2e with the disposable database')
  }
  return { E2E_ADMIN_PASSWORD, E2E_CUSTOMER_PASSWORD }
}
