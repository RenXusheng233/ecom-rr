import assert from 'node:assert/strict'
import test from 'node:test'
import {
  accountPath,
  authApi,
  AuthError,
  storefrontReturnPath,
} from './auth-api'
import { storeApiUrl } from './catalog-api'

const session = {
  sessionId: 'session-id',
  account: { id: 'account-id', username: 'shopper', role: 'CUSTOMER' },
}

test('sign-in sends normalized credentials and exposes only public session fields', async (t) => {
  const password = '  long password  '
  const call = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      ...session,
      token: 'private',
      account: { ...session.account, passwordHash: 'private' },
    }),
  )
  const result = await authApi.login({ username: ' Shopper ', password })
  const [url, options] = call.mock.calls[0]!.arguments
  assert.equal(url, storeApiUrl + '/auth/login')
  assert.equal(options?.credentials, 'include')
  assert.equal(options?.cache, 'no-store')
  assert.equal(options?.redirect, 'error')
  assert.equal(options?.method, 'POST')
  assert.equal(new Headers(options?.headers).has('Authorization'), false)
  assert.deepEqual(JSON.parse(String(options?.body)), {
    username: 'shopper',
    password,
  })
  assert.deepEqual(result, session)
})

test('session restoration distinguishes an expired cookie from a service failure', async (t) => {
  const responses = [
    Response.json(session),
    Response.json({ error: 'INVALID_SESSION' }, { status: 401 }),
    new Response('gateway error', { status: 503 }),
    Response.json({ sessionId: session.sessionId }),
  ]
  t.mock.method(
    globalThis,
    'fetch',
    async (url: string, options: RequestInit) => {
      assert.equal(url, storeApiUrl + '/auth/me')
      assert.equal(options.credentials, 'include')
      assert.equal(options.cache, 'no-store')
      assert.equal(options.body, undefined)
      return responses.shift()!
    },
  )
  assert.deepEqual(await authApi.current(), session)
  assert.equal(await authApi.current(), null)
  await assert.rejects(authApi.current(), { status: 503 })
  await assert.rejects(authApi.current(), { code: 'INVALID_RESPONSE' })
})

test('logout and password changes require the API to confirm success with 204', async (t) => {
  const responses = [
    new Response('unexpected page'),
    Response.json({}),
    new Response(null, { status: 204 }),
  ]
  t.mock.method(globalThis, 'fetch', async () => responses.shift()!)
  await assert.rejects(authApi.logout(), { code: 'INVALID_RESPONSE' })
  await assert.rejects(
    authApi.changePassword({
      currentPassword: 'before123',
      newPassword: 'after456',
    }),
    { code: 'INVALID_RESPONSE' },
  )
  await authApi.logout()
})

test('a wrong password and a revoked session have different meanings even with the same HTTP status', async (t) => {
  const input = { currentPassword: 'before123', newPassword: 'after456' }
  const results = ['INVALID_CREDENTIALS', 'INVALID_SESSION']
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: results.shift() }, { status: 401 }),
  )
  for (const code of ['INVALID_CREDENTIALS', 'INVALID_SESSION']) {
    await assert.rejects(
      authApi.changePassword(input),
      (error: unknown) =>
        error instanceof AuthError &&
        error.code === code &&
        error.status === 401,
    )
  }
})

test('never forwards unexpected fields or retries a mutation that returned an unusable recovery code', async (t) => {
  const call = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ status: 'accepted' }, { status: 202 }),
  )
  const registration = {
    username: 'shopper',
    password: 'example-password',
    role: 'ADMIN',
  }
  await assert.rejects(authApi.register(registration), {
    code: 'INVALID_INPUT',
  })
  assert.equal(call.mock.callCount(), 0)
  await assert.rejects(
    authApi.register({ username: 'shopper', password: 'example-password' }),
    { code: 'INVALID_RESPONSE' },
  )
  assert.equal(call.mock.callCount(), 1)
})

test('preserves only supported local return destinations including Stripe return sessions', () => {
  for (const path of [
    '/cart',
    '/orders',
    '/account',
    '/return?session_id=cs_test_sample123',
  ]) {
    assert.equal(storefrontReturnPath(path), path)
  }
  for (const unsafe of [
    null,
    undefined,
    '//example.test',
    'https://example.test',
    '/\\example.test',
    '/%2Fexample.test',
    'javascript:alert(1)',
    '/sign-in',
    '/return',
    '/return?session_id=a&session_id=b',
    '/return?session_id=cs_test_x&redirect_url=bad',
  ]) {
    assert.equal(storefrontReturnPath(unsafe), '/')
  }
})

test('sign-in, signup and recovery keep a single safe storefront destination', () => {
  for (const page of ['sign-in', 'sign-up', 'forgot-password'] as const) {
    const path = '/return?session_id=cs_test_42'
    assert.equal(
      accountPath(page, path),
      '/account/' + page + '?redirect_url=' + encodeURIComponent(path),
    )
    assert.equal(
      accountPath(page, '//outside.test'),
      '/account/' + page + '?redirect_url=%2F',
    )
    assert.equal(accountPath(page), '/account/' + page)
  }
})

test('sign-in preserves a single direct purchase but rejects extra parameters', () => {
  const path = '/cart?buy=42&size=41&color=blue&quantity=2'
  assert.equal(storefrontReturnPath(path), path)
  assert.equal(storefrontReturnPath(path + '&buy=12'), '/')
  assert.equal(storefrontReturnPath(path + '&redirect_url=//example.test'), '/')
  assert.equal(
    storefrontReturnPath(path.replace('buy=42', 'buy=../orders')),
    '/',
  )
})
