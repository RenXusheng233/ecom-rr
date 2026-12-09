import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { type NextFetchEvent, NextRequest } from 'next/server'

const loadModule = createRequire(__filename)
const storefrontOrigin = 'http://localhost:3002'

process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = `pk_test_${Buffer.from('preview-example.clerk.accounts.dev$').toString('base64')}`
process.env.CLERK_SECRET_KEY = 'sk_test_catalog_proxy_fixture'

function loadProxy(previewUrl?: string) {
  process.env.NEXT_PUBLIC_PRODUCT_SERVICE_URL = 'http://localhost:8000'
  if (previewUrl) {
    process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL = previewUrl
  } else {
    delete process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
  }
  for (const path of ['./proxy', './lib/catalog-api']) {
    delete loadModule.cache[loadModule.resolve(path)]
  }
  const { default: proxy } = loadModule('./proxy') as typeof import('./proxy')
  return (path: string) =>
    proxy(
      new NextRequest(`${storefrontOrigin}${path}`, {
        headers: { 'sec-fetch-dest': 'document' },
      }),
      {} as NextFetchEvent,
    )
}

test('serves the catalog preview without starting a Clerk handshake or setting cookies', async () => {
  const proxy = loadProxy('http://127.0.0.1:8004')
  for (const path of ['/', '/products', '/products/3', '/cart?step=3']) {
    const response = await proxy(path)
    assert.equal(response?.headers.get('x-middleware-next'), '1', path)
    assert.equal(response?.headers.get('location'), null, path)
    assert.equal(response?.headers.get('set-cookie'), null, path)
  }
})

test('sends direct visits to preview account pages back to the catalog', async () => {
  const proxy = loadProxy('http://127.0.0.1:8004')
  for (const path of [
    '/orders',
    '/return?session_id=sample',
    '/sign-in/factor-one',
    '/sign-in/factor-one.css',
    '/sign-up',
    '/sign-up/step.pdf',
    '/test',
  ]) {
    const response = await proxy(path)
    assert.equal(response?.status, 307, path)
    assert.equal(
      response.headers.get('location'),
      `${storefrontOrigin}/products`,
      path,
    )
  }
})

test('matches account URLs with file-like segments and skips public assets', () => {
  const { config } = loadModule('./proxy') as typeof import('./proxy')
  for (const url of ['/sign-in/factor-one.css', '/sign-up/step.pdf']) {
    assert.equal(
      unstable_doesMiddlewareMatch({ config, nextConfig: {}, url }),
      true,
      url,
    )
  }
  assert.equal(
    unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: '/logo.png' }),
    false,
  )
})

test('keeps the normal storefront Clerk handshake', async () => {
  const proxy = loadProxy()
  const response = await proxy('/products')
  assert.equal(response?.status, 307)
  const destination = new URL(response.headers.get('location') ?? '')
  assert.equal(destination.hostname, 'preview-example.clerk.accounts.dev')
})
