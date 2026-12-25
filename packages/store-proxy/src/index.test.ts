import assert from 'node:assert/strict'
import test from 'node:test'
import { forwardStoreRequest } from './index.ts'

const shop = {
  site: 'storefront',
  apiOrigin: 'https://api.example',
  secret: 'a'.repeat(64),
} as const
const admin = { ...shop, site: 'admin', secret: 'b'.repeat(64) } as const
const host = 'shop.example'
const origin = 'https://' + host
const ip = '192.0.2.7'
const token = 'z'.repeat(43)
function browser(
  path: string,
  method = 'GET',
  extra: Record<string, string> = {},
) {
  const write = method === 'POST' || method === 'PUT'
  return new Request(origin + '/api/store' + path, {
    method,
    headers: {
      host,
      'sec-fetch-site': 'same-origin',
      'x-vercel-forwarded-for': ip,
      ...(method !== 'GET' && { origin }),
      ...(write && { 'content-type': 'application/json' }),
      ...extra,
    },
    body: write ? '{}' : undefined,
  })
}

test('forwards only site-specific cookies and headers, including for originless same-origin GETs', async (t) => {
  process.env.VERCEL = '1'
  const send = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ ok: true }),
  )
  const r = await forwardStoreRequest(
    browser('/user-orders', 'GET', {
      cookie: 'other=1; store_session=' + token + '; admin_session=' + token,
      'x-store-session-id': 'active',
      'x-store-proxy-secret': 'fake',
      'x-forwarded-for': '198.51.100.1',
      'x-store-client-ip': '198.51.100.2',
      authorization: 'untrusted',
    }),
    shop,
  )
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('cache-control'), 'private, no-store')
  const [url, init] = send.mock.calls[0]!.arguments
  assert.equal(String(url), 'https://api.example/user-orders')
  assert.equal(init?.redirect, 'error')
  assert.equal(init?.cache, 'no-store')
  assert.deepEqual(Object.fromEntries(new Headers(init?.headers)), {
    cookie: 'store_session=' + token,
    origin,
    'x-store-client-ip': ip,
    'x-store-proxy-secret': shop.secret,
    'x-store-session-id': 'active',
  })
})

test('rejects the wrong site, route, method, origin, cookies, untrusted IP or missing configuration', async (t) => {
  process.env.VERCEL = '1'
  const send = t.mock.method(globalThis, 'fetch', async () => Response.json({}))
  for (const req of [
    browser('/admin/auth/login', 'POST'),
    browser('/orders'),
    browser('/webhooks/stripe', 'POST'),
    browser('/auth/login'),
    browser('/auth/me', 'POST'),
    browser('/auth/%2fme'),
    browser('/auth/me', 'GET', { 'sec-fetch-site': 'cross-site' }),
    browser('/auth/me', 'GET', { origin: 'https://other.example' }),
    browser('/auth/login', 'POST', { origin: '' }),
    browser('/auth/login', 'POST', { origin: 'null' }),
    browser('/auth/register', 'POST', { 'content-type': 'text/plain' }),
    browser('/auth/me', 'GET', {
      'x-vercel-forwarded-for': '192.0.2.7,192.0.2.8',
    }),
    browser('/auth/me', 'GET', {
      cookie: 'store_session=' + token + '; store_session=' + token,
    }),
  ])
    assert.ok((await forwardStoreRequest(req, shop)).status >= 400)
  assert.equal(
    (await forwardStoreRequest(browser('/auth/me'), admin)).status,
    404,
  )
  for (const options of [
    { ...shop, secret: undefined },
    { ...shop, apiOrigin: 'http://api.example' },
    { ...shop, apiOrigin: 'https://api.example/unexpected' },
  ]) {
    assert.equal(
      (await forwardStoreRequest(browser('/auth/me'), options)).status,
      503,
    )
  }
  delete process.env.VERCEL
  assert.equal(
    (await forwardStoreRequest(browser('/auth/me'), shop)).status,
    404,
  )
  assert.equal(send.mock.callCount(), 0)
})

test('passes checkout keys and Admin queries and relays only the expected session cookie', async (t) => {
  process.env.VERCEL = '1'
  const clear =
    'admin_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure'
  const send = t.mock.method(globalThis, 'fetch', async () => {
    const headers = new Headers({
      'set-cookie': clear,
      'x-sensitive': 'private',
    })
    headers.append('set-cookie', 'other=bad')
    return new Response(null, { status: 204, headers })
  })
  const result = await forwardStoreRequest(
    browser('/admin/auth/logout', 'POST', { cookie: 'admin_session=' + token }),
    admin,
  )
  assert.equal(result.status, 204)
  assert.deepEqual(result.headers.getSetCookie(), [clear])
  assert.equal(result.headers.has('x-sensitive'), false)
  const first = new Headers(send.mock.calls[0]!.arguments[1]?.headers)
  assert.equal(first.get('cookie'), 'admin_session=' + token)
  assert.equal(first.get('x-store-proxy-secret'), admin.secret)
  await forwardStoreRequest(
    browser('/admin/accounts?search=a%26b&page=2'),
    admin,
  )
  assert.equal(
    String(send.mock.calls[1]!.arguments[0]),
    'https://api.example/admin/accounts?search=a%26b&page=2',
  )
  const res = await forwardStoreRequest(
    browser('/sessions/create-checkout-session', 'POST', {
      'idempotency-key': 'idem',
      'x-store-session-id': 'active',
    }),
    shop,
  )
  assert.equal(res.headers.has('set-cookie'), false)
  const init = send.mock.calls[2]!.arguments[1]
  const headers = new Headers(init?.headers)
  assert.equal(headers.get('idempotency-key'), 'idem')
  assert.equal(headers.get('x-store-session-id'), 'active')
  assert.equal(await new Response(init?.body).text(), '{}')
})

test('allows supported writes only on their own site and never follows redirects', async (t) => {
  process.env.VERCEL = '1'
  const send = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('private upstream failure')
  })
  const cases = [
    [shop, 'POST', '/auth/register'],
    [shop, 'POST', '/auth/recovery-code/regenerate'],
    [shop, 'POST', '/auth/reset-password'],
    [shop, 'POST', '/auth/change-password'],
    [admin, 'POST', '/admin/auth/change-password'],
    [admin, 'POST', '/admin/product-images/prepare'],
    [admin, 'PUT', '/admin/accounts/a-2/status'],
    [admin, 'POST', '/products'],
    [admin, 'PUT', '/products/12'],
    [admin, 'PUT', '/products/12/archive'],
    [admin, 'POST', '/categories'],
    [admin, 'PUT', '/categories/12'],
    [admin, 'DELETE', '/categories/12'],
  ] as const
  for (const [site, method, path] of cases) {
    const other = site === shop ? admin : shop
    const denied = await forwardStoreRequest(browser(path, method), other)
    assert.equal(denied.status, 404, path)
    const response = await forwardStoreRequest(browser(path, method), site)
    assert.equal(response.status, 502, path)
    assert.deepEqual(await response.json(), { error: 'STORE_PROXY_ERROR' })
  }
  assert.equal(send.mock.callCount(), cases.length)
  for (const call of send.mock.calls)
    assert.equal(call.arguments[1]?.redirect, 'error')
})
