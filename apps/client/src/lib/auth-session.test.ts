import assert from 'node:assert/strict'
import test from 'node:test'
import { authApi, AuthError } from './auth-api'
import { createAuthSession, type AuthState } from './auth-session'

const user = {
  sessionId: 'first',
  account: { id: 'shopper-id', username: 'shopper', role: 'CUSTOMER' as const },
}

function setup() {
  let state: AuthState = { status: 'loading', session: null }
  const auth = createAuthSession((next) => {
    state = next
  })
  return { auth, state: () => state }
}

test('a delayed session response cannot undo logout', async (t) => {
  const { auth, state } = setup()
  let finish!: (value: typeof user) => void
  t.mock.method(
    authApi,
    'current',
    () =>
      new Promise<typeof user>((resolve) => {
        finish = resolve
      }),
  )
  t.mock.method(authApi, 'logout', async () => {})
  const first = auth.refresh()
  await auth.logout()
  finish(user)
  await first
  assert.deepEqual(state(), { status: 'anonymous', session: null })
})

test('a service outage clears stale data and supports retry without forcing a login', async (t) => {
  const { auth, state } = setup()
  const read = t.mock.method(authApi, 'current', async () => user)
  await auth.refresh()
  assert.equal(state().session?.account.id, user.account.id)
  read.mock.mockImplementationOnce(async () => {
    throw new TypeError('offline')
  })
  await auth.refresh()
  assert.deepEqual(state(), { status: 'unavailable', session: null })
  await auth.refresh()
  assert.equal(state().status, 'authenticated')
})

test('concurrent sign-in cannot replace the cookie while logout is pending', async (t) => {
  const { auth, state } = setup()
  const login = t.mock.method(authApi, 'login', async () => user)
  t.mock.method(authApi, 'logout', async () => {})
  const pending = auth.logout()
  await assert.rejects(
    auth.login({ username: 'shopper', password: 'before123' }),
    { code: 'AUTH_BUSY' },
  )
  assert.equal(login.mock.callCount(), 0)
  await pending
  assert.equal(state().status, 'anonymous')
})

test('a lost logout response triggers a session check without repeating logout', async (t) => {
  const { auth, state } = setup()
  t.mock.method(authApi, 'login', async () => user)
  await auth.login({ username: 'shopper', password: 'before123' })
  const logout = t.mock.method(authApi, 'logout', async () => {
    throw new TypeError('connection interrupted')
  })
  const read = t.mock.method(authApi, 'current', async () => null)
  await assert.rejects(auth.logout(), TypeError)
  assert.equal(logout.mock.callCount(), 1)
  assert.equal(read.mock.callCount(), 1)
  assert.deepEqual(state(), { status: 'anonymous', session: null })
})

test('credential failures preserve the session but revocation immediately removes it', async (t) => {
  const { auth, state } = setup()
  t.mock.method(authApi, 'login', async () => user)
  await auth.login({ username: 'shopper', password: 'before123' })
  const input = { currentPassword: 'before123', newPassword: 'after123' }
  const codes = ['INVALID_CREDENTIALS', 'INVALID_SESSION']
  t.mock.method(authApi, 'changePassword', async () => {
    throw new AuthError(codes.shift()!, 401)
  })
  await assert.rejects(auth.changePassword(input), {
    code: 'INVALID_CREDENTIALS',
  })
  assert.equal(state().status, 'authenticated')
  await assert.rejects(auth.changePassword(input), { code: 'INVALID_SESSION' })
  assert.deepEqual(state(), { status: 'anonymous', session: null })
})

test('a recovery response goes only to the caller and preserves a different active account', async (t) => {
  const { auth, state } = setup()
  t.mock.method(authApi, 'current', async () => user)
  await auth.refresh()
  t.mock.method(authApi, 'resetPassword', async () => ({
    recoveryCode: 'one-time',
  }))
  const result = await auth.resetPassword({
    username: 'other',
    newPassword: 'another123',
    recoveryCode: 'unused',
  })
  assert.equal(result.recoveryCode, 'one-time')
  assert.deepEqual(state(), { status: 'authenticated', session: user })
})
