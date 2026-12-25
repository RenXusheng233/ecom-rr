import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const loadModule = createRequire(__filename)
const adminConfig = loadModule.resolve('./admin-catalog-api')

function loadAdminConfig(storeUrl?: string) {
  process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL = 'http://legacy-product.test'
  delete process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL
  if (storeUrl) process.env.NEXT_PUBLIC_ADMIN_CATALOG_URL = storeUrl
  delete loadModule.cache[adminConfig]
  return loadModule(adminConfig) as typeof import('./admin-catalog-api')
}

test('uses the local Store API for Admin even with a legacy product URL configured', () => {
  const config = loadAdminConfig()
  assert.equal(config.adminStoreApiUrl, 'http://localhost:8004')
})

test('uses the configured Store API URL without trailing slashes', () => {
  const config = loadAdminConfig('https://store.test///')
  assert.equal(config.adminStoreApiUrl, 'https://store.test')
})

test('on Vercel Admin requests stay on the Admin host', () => {
  process.env.NEXT_PUBLIC_STORE_API_PROXY = '1'
  try {
    assert.equal(
      loadAdminConfig('https://store.test').adminStoreApiUrl,
      '/api/store',
    )
  } finally {
    delete process.env.NEXT_PUBLIC_STORE_API_PROXY
  }
})
