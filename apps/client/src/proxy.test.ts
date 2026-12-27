import assert from 'node:assert/strict'
import test from 'node:test'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { config, proxy } from './proxy'

test('the development diagnostic proxy skips all storefront pages', () => {
  for (const url of [
    '/',
    '/cart',
    '/orders',
    '/products',
    '/return?session_id=cs_test_x',
    '/sign-in',
    '/sign-up',
    '/account/sign-in',
    '/account',
    '/rr-mark.svg',
    '/off-duty.webp',
  ]) {
    assert.equal(
      unstable_doesMiddlewareMatch({ config, nextConfig: {}, url }),
      false,
      url,
    )
  }
})

test('the diagnostic route is unavailable outside development', () => {
  assert.equal(
    unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: '/test' }),
    true,
  )
  assert.equal(
    proxy()?.status,
    process.env.NODE_ENV === 'development' ? undefined : 404,
  )
})
