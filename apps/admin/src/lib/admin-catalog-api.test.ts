import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const loadModule = createRequire(__filename)
const adminConfig = loadModule.resolve('./admin-catalog-api')

function loadAdminConfig(storeUrl?: string) {
  process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL = 'http://legacy-product.test'
  process.env.NEXT_PUBLIC_ORDER_SERVICE_URL = 'http://legacy-order.test'
  delete process.env.NEXT_PUBLIC_ADMIN_ORDERS_ENABLED
  delete process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL
  if (storeUrl) process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL = storeUrl
  delete loadModule.cache[adminConfig]
  return loadModule(adminConfig) as typeof import('./admin-catalog-api')
}

test('reads orders from local Store API independently of the Admin catalog setting', () => {
  const config = loadAdminConfig()
  assert.equal(config.adminStoreApiUrl, 'http://127.0.0.1:8004')
  assert.equal(config.adminCatalogApiUrl, 'http://legacy-product.test')
})

test('reads orders from the configured Store API without an opt-in', () => {
  const config = loadAdminConfig('https://store.test/')
  assert.equal(config.adminStoreApiUrl, 'https://store.test')
})
