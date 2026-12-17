import assert from 'node:assert/strict'
import test from 'node:test'
import * as api from './admin-catalog-api'

test('business reads send cookies and support cancellation without bearer tokens', async (t) => {
  const controller = new AbortController()
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.credentials, 'include')
    assert.equal(init.cache, 'no-store')
    assert.equal(init.redirect, 'error')
    assert.equal(init.signal, controller.signal)
    assert.equal(new Headers(init.headers).has('Authorization'), false)
    calls.push(url)
    return Response.json([])
  })
  const paths = [
    '/admin/dashboard',
    '/products/admin',
    '/products/admin/8',
    '/categories/admin',
    '/orders',
    '/admin/payment-issues',
  ] as const
  for (const path of paths)
    await api.adminRequest(path, { signal: controller.signal })
  assert.deepEqual(
    calls,
    paths.map((path) => api.adminStoreApiUrl + path),
  )
})

test('catalog writes send JSON only when needed and accept empty success responses', async (t) => {
  const calls: unknown[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers)
    assert.equal(headers.has('Authorization'), false)
    assert.equal(init.credentials, 'include')
    calls.push([
      url.slice(api.adminStoreApiUrl.length),
      init.method,
      headers.get('Content-Type'),
      init.body,
    ])
    return new Response(null, { status: 204 })
  })
  await api.adminRequest('/categories', {
    method: 'POST',
    body: { name: 'Boots', slug: 'boots' },
  })
  await api.adminRequest('/products/1/archive', {
    method: 'PUT',
    body: { archived: true },
  })
  await api.adminRequest('/categories/3', { method: 'DELETE' })
  assert.deepEqual(calls, [
    [
      '/categories',
      'POST',
      'application/json',
      '{"name":"Boots","slug":"boots"}',
    ],
    ['/products/1/archive', 'PUT', 'application/json', '{"archived":true}'],
    ['/categories/3', 'DELETE', null, undefined],
  ])
})

test('expired sessions are distinguishable from validation and conflict errors', async (t) => {
  let response = Response.json({ error: 'INVALID_SESSION' }, { status: 401 })
  t.mock.method(globalThis, 'fetch', async () => response)
  await assert.rejects(api.adminRequest('/orders'), { status: 401 })
  response = Response.json({ error: 'Category in use' }, { status: 409 })
  await assert.rejects(
    api.adminRequest('/categories/2', { method: 'DELETE' }),
    { status: 409, message: 'Category in use' },
  )
  response = Response.json(
    { issues: [{ message: 'Invalid price' }] },
    { status: 400 },
  )
  await assert.rejects(
    api.adminRequest('/products/1', { method: 'PUT', body: { price: 0 } }),
    { status: 400, message: 'Invalid price' },
  )
})
