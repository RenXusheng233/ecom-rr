import assert from 'node:assert/strict'
import test from 'node:test'
import { adminAuth } from './admin-auth'
import { adminStoreApiUrl } from './admin-catalog-api'

const session = {
  sessionId: 'public-session-id',
  account: { id: 'example', username: 'operator', role: 'ADMIN' },
}
const credentials = { username: 'operator', password: 'example passphrase' }

test('uses only the Admin cookie endpoints and sends no credentials in URLs', async (t) => {
  const calls: string[] = []
  t.mock.method(
    globalThis,
    'fetch',
    async (url: string, options: RequestInit) => {
      assert.equal(options.credentials, 'include')
      assert.equal(options.cache, 'no-store')
      assert.equal(options.redirect, 'error')
      assert.equal(new Headers(options.headers).has('Authorization'), false)
      calls.push(options.method + ' ' + url)
      if (url.endsWith('/me')) assert.equal(options.body, undefined)
      if (url.endsWith('/login'))
        assert.deepEqual(JSON.parse(String(options.body)), credentials)
      if (url.endsWith('/change-password'))
        assert.deepEqual(JSON.parse(String(options.body)), {
          currentPassword: credentials.password,
          newPassword: 'another passphrase',
        })
      return url.endsWith('/me') || url.endsWith('/login')
        ? Response.json(session)
        : new Response(null, { status: 204 })
    },
  )
  assert.deepEqual(await adminAuth.login(credentials), session)
  assert.deepEqual(await adminAuth.current(), session)
  await adminAuth.changePassword({
    currentPassword: credentials.password,
    newPassword: 'another passphrase',
  })
  await adminAuth.logout()
  const base = adminStoreApiUrl + '/admin/auth/'
  assert.deepEqual(calls, [
    'POST ' + base + 'login',
    'GET ' + base + 'me',
    'POST ' + base + 'change-password',
    'POST ' + base + 'logout',
  ])
})

test('distinguishes expired sessions from unavailable or invalid responses', async (t) => {
  let response = Response.json({ error: 'INVALID_SESSION' }, { status: 401 })
  t.mock.method(globalThis, 'fetch', async () => response)
  assert.equal(await adminAuth.current(), null)
  response = new Response(null, { status: 503 })
  await assert.rejects(adminAuth.current(), { status: 503 })
  response = Response.json({
    ...session,
    account: { ...session.account, role: 'CUSTOMER' },
  })
  await assert.rejects(adminAuth.current(), { code: 'INVALID_RESPONSE' })
  response = Response.json({})
  await assert.rejects(adminAuth.login(credentials), {
    code: 'INVALID_RESPONSE',
  })
})

test('wrong current password and expired session require different actions', async (t) => {
  for (const code of ['INVALID_CREDENTIALS', 'INVALID_SESSION']) {
    const request = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ error: code }, { status: 401 }),
    )
    await assert.rejects(
      adminAuth.changePassword({
        currentPassword: credentials.password,
        newPassword: 'another passphrase',
      }),
      { code },
    )
    request.mock.restore()
  }
})
