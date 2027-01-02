import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'

const shop = 'http://localhost:3000'
const admin = 'http://localhost:3001'

test(
  'authenticated password changes over HTTP',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    process.env.NODE_ENV = 'development'
    process.env.STORE_CHECKOUT_RETURN_ORIGIN = shop
    process.env.STORE_ADMIN_ORIGIN = admin
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const passwords =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const currentPassword = randomUUID()
    const passwordHash = await passwords.hashPassword(currentPassword)
    const newPassword = ' ' + randomUUID() + ' '
    const credentials = { currentPassword, newPassword }
    const ids: string[] = []
    t.after(async () => {
      try {
        await prisma.account.deleteMany({ where: { id: { in: ids } } })
      } finally {
        await app.close()
      }
    })
    isolateRateLimits(t, app)
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    // Keep each scenario in its own IP rate-limit window.
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    t.beforeEach(() => t.mock.timers.tick(60_000))
    async function account(role: 'CUSTOMER' | 'ADMIN' = 'CUSTOMER') {
      const row = await prisma.account.create({
        data: { username: randomUUID().slice(0, 24), passwordHash, role },
        select: { id: true, username: true },
      })
      ids.push(row.id)
      return row
    }
    function send(path: string, origin: string, cookie = '', body?: object) {
      return fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          Cookie: cookie,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      })
    }
    const login = (
      username: string,
      password: string = currentPassword,
      origin = shop,
    ) =>
      send(origin === admin ? '/admin/auth/login' : '/auth/login', origin, '', {
        username,
        password,
      })
    function cookieOf(response: Response) {
      assert.equal(response.status, 200)
      const cookie = response.headers.get('set-cookie')?.split(';')[0]
      assert.ok(cookie)
      return cookie
    }
    const change = (cookie: string, body: object = credentials) =>
      send('/auth/change-password', shop, cookie, body)
    const me = async (cookie: string) =>
      (await send('/auth/me', shop, cookie)).status

    await t.test(
      'requires the correct session, origin, current password and a different valid new password',
      async () => {
        const user = await account()
        const cookie = cookieOf(await login(user.username))
        assert.equal((await change('')).status, 401)
        assert.equal(
          (await send('/auth/change-password', admin, cookie, credentials))
            .status,
          403,
        )
        assert.equal(
          (
            await send(
              '/admin/auth/change-password',
              admin,
              cookie,
              credentials,
            )
          ).status,
          401,
        )
        for (const body of [
          { newPassword },
          { ...credentials, accountId: user.id },
          { currentPassword, newPassword: currentPassword },
          { currentPassword, newPassword: 'short' },
          { currentPassword, newPassword: ' '.repeat(8) },
          { currentPassword, newPassword: 'a'.repeat(129) },
        ]) {
          assert.equal((await change(cookie, body)).status, 400)
        }
        const wrong = await change(cookie, {
          currentPassword: randomUUID(),
          newPassword,
        })
        assert.equal(wrong.status, 401)
        assert.deepEqual(await wrong.json(), { error: 'INVALID_CREDENTIALS' })
        assert.equal(wrong.headers.has('set-cookie'), false)
        assert.equal(await me(cookie), 200)
        const stored = await prisma.account.findUniqueOrThrow({
          where: { id: user.id },
        })
        assert.ok(stored.passwordHash === passwordHash)
      },
    )

    await t.test(
      'changes a customer password, signs out every device and leaves other customers alone',
      async () => {
        const user = await account()
        const other = cookieOf(await login((await account()).username))
        const first = cookieOf(await login(user.username))
        const second = cookieOf(await login(user.username))
        const response = await change(first)
        assert.equal(response.status, 204)
        assert.equal(await response.text(), '')
        assert.ok(
          response.headers.get('set-cookie')?.startsWith('store_session=;'),
        )
        assert.ok(response.headers.get('set-cookie')?.includes('Max-Age=0'))
        assert.match(response.headers.get('cache-control') ?? '', /no-store/)
        assert.equal(await me(first), 401)
        assert.equal(await me(second), 401)
        assert.equal(await me(other), 200)
        assert.equal((await change(first)).status, 401)
        assert.equal((await login(user.username)).status, 401)
        assert.equal(
          (await login(user.username, newPassword.trim())).status,
          401,
        )
        assert.equal((await login(user.username, newPassword)).status, 200)
      },
    )

    await t.test(
      'administrators must use Admin and a successful change revokes both scopes',
      async () => {
        const owner = await account('ADMIN')
        const store = cookieOf(await login(owner.username))
        const back = cookieOf(
          await login(owner.username, currentPassword, admin),
        )
        const denied = await change(store)
        assert.equal(denied.status, 403)
        assert.deepEqual(await denied.json(), {
          error: 'ADMIN_SESSION_REQUIRED',
        })
        assert.equal(await me(store), 200)
        const response = await send(
          '/admin/auth/change-password',
          admin,
          back,
          credentials,
        )
        assert.equal(response.status, 204)
        assert.ok(
          response.headers.get('set-cookie')?.startsWith('admin_session=;'),
        )
        assert.equal((await send('/admin/auth/me', admin, back)).status, 401)
        assert.equal(await me(store), 401)
        assert.equal(
          (await login(owner.username, newPassword, admin)).status,
          200,
        )
      },
    )

    await t.test(
      'a logout during hashing cancels the write without affecting another session',
      async (step) => {
        const user = await account()
        const first = cookieOf(await login(user.username))
        const second = cookieOf(await login(user.username))
        const hash = passwords.hashPassword
        step.mock.method(passwords, 'hashPassword', async (value: string) => {
          assert.equal(
            (await send('/auth/logout', shop, first, {})).status,
            204,
          )
          return hash(value)
        })
        assert.equal((await change(first)).status, 401)
        assert.equal(await me(first), 401)
        assert.equal(await me(second), 200)
        assert.equal((await login(user.username)).status, 200)
      },
    )

    await t.test(
      'only one concurrent change wins and a racing login cannot retain access with the old password',
      async () => {
        const user = await account()
        const cookie = cookieOf(await login(user.username))
        const alternative = randomUUID()
        const [one, two, racing] = await Promise.all([
          change(cookie),
          change(cookie, { currentPassword, newPassword: alternative }),
          login(user.username),
        ])
        assert.deepEqual([one.status, two.status].sort(), [204, 401])
        assert.ok([200, 401].includes(racing.status))
        if (racing.ok) assert.equal(await me(cookieOf(racing)), 401)
        assert.equal(
          await prisma.authSession.count({
            where: { accountId: user.id, revokedAt: null },
          }),
          0,
        )
        const winner = one.ok ? newPassword : alternative
        assert.equal((await login(user.username, winner)).status, 200)
      },
    )

    await t.test(
      'a session expiring during hashing cannot authorize a password change',
      async (step) => {
        const user = await account()
        const cookie = cookieOf(await login(user.username))
        const hash = passwords.hashPassword
        step.mock.method(passwords, 'hashPassword', async (value: string) => {
          t.mock.timers.tick(7 * 24 * 60 * 60_000)
          return hash(value)
        })
        assert.equal((await change(cookie)).status, 401)
        assert.equal(await me(cookie), 401)
        assert.equal((await login(user.username)).status, 200)
      },
    )

    await t.test(
      'current password guesses share login throttling',
      async () => {
        const user = await account()
        const cookie = cookieOf(await login(user.username))
        for (let n = 0; n < 5; n++) {
          const wrong = await change(cookie, {
            currentPassword: randomUUID(),
            newPassword,
          })
          assert.equal(wrong.status, 401)
        }
        assert.equal((await change(cookie)).status, 429)
        assert.equal((await login(user.username)).status, 429)
        assert.equal(await me(cookie), 200)
        t.mock.timers.tick(60_000)
        assert.equal((await change(cookie)).status, 204)
      },
    )
  },
)
