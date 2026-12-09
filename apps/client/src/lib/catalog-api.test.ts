import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const loadModule = createRequire(__filename)
const catalogModule = loadModule.resolve('./catalog-api')

function loadCatalogConfig(legacyUrl: string, storeUrl?: string) {
  process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL = legacyUrl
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
  const preview = loadCatalogConfig(legacyUrl, previewUrl)
  assert.equal(preview.catalogApiUrl, previewUrl)
  assert.equal(preview.isCatalogPreview, true)
})
