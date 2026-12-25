import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const loadModule = createRequire(__filename)
const catalogModule = loadModule.resolve('./catalog-api')

function loadCatalogConfig(storeUrl?: string, stripeKey?: string) {
  process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL = 'http://legacy-product.test'
  process.env.NEXT_PUBLIC_PAYMENT_SERVICE_URL = 'http://legacy-payment.test'
  process.env.NEXT_PUBLIC_ORDER_SERVICE_URL = 'http://legacy-order.test'
  delete process.env.NEXT_PUBLIC_STOREFRONT_CHECKOUT_ENABLED
  delete process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
  delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  if (storeUrl) process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL = storeUrl
  if (stripeKey) process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = stripeKey
  delete loadModule.cache[catalogModule]
  return loadModule(catalogModule) as typeof import('./catalog-api')
}

test('uses the local Store API by default even when legacy service URLs are configured', () => {
  assert.equal(loadCatalogConfig().storeApiUrl, 'http://localhost:8004')
})

test('keeps Store API checkout enabled by the test key and preserves its saved cart scope', () => {
  const config = loadCatalogConfig('http://localhost:8004/', 'pk_test_fixture')
  assert.equal(config.storeApiUrl, 'http://localhost:8004')
  assert.equal(config.storeApiCartScope, 'store-api:http://localhost:8004')
  assert.equal(config.stripeTestPublishableKey, 'pk_test_fixture')
})

test('keeps using Store API when Stripe sandbox checkout is unavailable', () => {
  for (const key of [undefined, 'pk_live_fixture']) {
    const config = loadCatalogConfig('https://store.test', key)
    assert.equal(config.storeApiUrl, 'https://store.test')
    assert.equal(config.stripeTestPublishableKey, undefined)
  }
})

test('on Vercel the browser uses the proxy while catalog reads and cart keys keep the API origin', () => {
  process.env.NEXT_PUBLIC_STORE_API_PROXY = '1'
  try {
    const config = loadCatalogConfig('https://store.test')
    assert.equal(config.storeApiUrl, '/api/store')
    assert.equal(config.catalogOrigin, 'https://store.test')
    assert.equal(config.storeApiCartScope, 'store-api:https://store.test')
  } finally {
    delete process.env.NEXT_PUBLIC_STORE_API_PROXY
  }
})
