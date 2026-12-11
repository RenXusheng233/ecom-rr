import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const loadModule = createRequire(__filename)
const catalogModule = loadModule.resolve('./catalog-api')

function loadCatalogConfig(
  legacyUrl: string,
  storeUrl?: string,
  enableCheckout = false,
  stripeKey = 'pk_test_checkout_fixture',
) {
  process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL = legacyUrl
  process.env.NEXT_PUBLIC_STOREFRONT_CHECKOUT_ENABLED = String(enableCheckout)
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = stripeKey
  process.env.NEXT_PUBLIC_PAYMENT_SERVICE_URL = 'http://localhost:8002'
  process.env.NEXT_PUBLIC_ORDER_SERVICE_URL = 'http://localhost:8001'
  if (storeUrl) {
    process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL = storeUrl
  } else {
    delete process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
  }
  delete loadModule.cache[catalogModule]
  return loadModule(catalogModule) as typeof import('./catalog-api')
}

test('keeps the previously documented Store API override browse-only', () => {
  for (const url of [
    'http://127.0.0.1:8004',
    'http://localhost:8004/',
    'http://[::1]:8004',
  ]) {
    const config = loadCatalogConfig(url)
    assert.equal(config.catalogApiUrl, url)
    assert.equal(config.isCatalogPreview, true, url)
  }
})

test('selects the explicit preview and keeps legacy checkout available by default', () => {
  const legacyUrl = 'http://localhost:8000'
  const previewUrl = 'http://localhost:9000'
  const legacy = loadCatalogConfig(legacyUrl)
  assert.equal(legacy.catalogApiUrl, legacyUrl)
  assert.equal(legacy.isCatalogPreview, false)
  assert.equal(legacy.checkoutApiUrl, 'http://localhost:8002')
  assert.equal(legacy.ordersApiUrl, 'http://localhost:8001')
  assert.equal(legacy.storeApiCartScope, null)
  const preview = loadCatalogConfig(legacyUrl, previewUrl)
  assert.equal(preview.catalogApiUrl, previewUrl)
  assert.equal(preview.isCatalogPreview, true)
})

test('checkout opt-in with a live Stripe key keeps the Store API preview browse-only', () => {
  const config = loadCatalogConfig(
    'http://localhost:8000',
    'http://localhost:8004',
    true,
    'pk_live_fixture',
  )
  assert.equal(config.usesStoreApiCheckout, false)
  assert.equal(config.isCatalogPreview, true)
})

test('the opt-in routes checkout and order reads to the Store API catalog', () => {
  const storeUrl = 'http://localhost:8004'
  const config = loadCatalogConfig(
    'http://localhost:8000',
    `${storeUrl}/`,
    true,
  )
  assert.equal(config.isCatalogPreview, false)
  assert.equal(config.checkoutApiUrl, storeUrl)
  assert.equal(config.ordersApiUrl, storeUrl)
  assert.equal(config.storeApiCartScope, `store-api:${storeUrl}`)
})
