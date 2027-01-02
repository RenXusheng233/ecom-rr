import 'dotenv/config'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'

const shop = 'http://localhost:3000'
const admin = 'http://localhost:3001'

test(
  'local account sessions over HTTP',
  {
    skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required',
  },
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
    const { hashPassword } =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const password = randomUUID()
    const passwordHash = await hashPassword(password)
    const usernames: string[] = []
    async function account(role: 'CUSTOMER' | 'ADMIN') {
      const username = randomUUID().slice(0, 24)
      usernames.push(username)
      return prisma.account.create({
        data: {
          username,
          passwordHash,
          role,
        },
      })
    }
    t.after(async () => {
      try {
        await prisma.account.deleteMany({
          where: { username: { in: usernames } },
        })
      } finally {
        await app.close()
      }
    })
    isolateRateLimits(t, app)
    await t.test(
      'one successful login cannot clear a concurrent check from another IP',
      async () => {
        const { LoginLimiter } =
          require('../dist/modules/auth/login-limiter.js') as typeof import('../src/modules/auth/login-limiter')
        const limiter = app.get(LoginLimiter)
        const login = async (ip: string, check: () => Promise<void>) => {
          await limiter.checkIp(ip)
          return limiter.run('shopper', check)
        }
        const fail = async () => {
          throw new Error('invalid credentials')
        }
        const succeed = async () => {}
        const first = '192.0.2.1'
        const second = '192.0.2.2'
        for (let i = 0; i < 3; i++)
          await assert.rejects(login(first, fail), /invalid credentials/)
        let release!: () => void
        const gate = new Promise<void>((resolve) => {
          release = resolve
        })
        let started!: () => void
        const ready = new Promise<void>((resolve) => {
          started = resolve
        })
        const pending = login(first, () => {
          started()
          return gate
        })
        await ready
        await login(second, succeed)
        for (let i = 0; i < 4; i++)
          await assert.rejects(login(second, fail), /invalid credentials/)
        await assert.rejects(login(first, succeed), { status: 429 })
        release()
        await pending
        await login(first, succeed)
      },
    )

    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    const user = await account('CUSTOMER')
    const owner = await account('ADMIN')
    function request(
      path: string,
      origin: string,
      cookie = '',
      body?: Record<string, unknown>,
    ) {
      return fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          ...(origin && { Origin: origin }),
          ...(cookie && { Cookie: cookie }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
    }
    const login = (username: string, origin = shop, cookie = '') =>
      request(
        origin === admin ? '/admin/auth/login' : '/auth/login',
        origin,
        cookie,
        { username, password },
      )
    function cookieOf(response: Response) {
      assert.equal(response.status, 200)
      const header = response.headers.get('set-cookie')
      assert.ok(header?.includes('HttpOnly') && header.includes('SameSite=Lax'))
      return header!.split(';')[0]!
    }
    const digest = (cookie: string) =>
      createHash('sha256').update(cookie.split('=')[1]!).digest()
    const session = (cookie: string) =>
      prisma.authSession.findUniqueOrThrow({
        where: { tokenHash: digest(cookie) },
      })

    await t.test(
      'only accepts the configured app origin on each session route',
      async () => {
        for (const [path, origin] of [
          ['/auth/login', admin],
          ['/admin/auth/login', shop],
          ['/auth/login', ''],
          ['/auth/login', 'null'],
          ['/auth/login', shop + '.example.test'],
        ] as const) {
          const response = await request(path, origin, '', {
            username: owner.username,
            password,
          })
          assert.equal(response.status, 403)
          assert.equal(response.headers.has('set-cookie'), false)
        }
        const preflight = await fetch(base + '/auth/login', {
          method: 'OPTIONS',
          headers: {
            Origin: shop,
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type',
          },
        })
        assert.equal(
          preflight.headers.get('access-control-allow-credentials'),
          'true',
        )
        assert.equal(preflight.headers.get('access-control-allow-origin'), shop)
        assert.equal(
          await prisma.authSession.count({ where: { accountId: owner.id } }),
          0,
        )
      },
    )

    await t.test(
      'authenticates a local customer, rotates the cookie, and revokes it on logout',
      async () => {
        const response = await login(' ' + user.username.toUpperCase() + ' ')
        const cookie = cookieOf(response)
        assert.ok(cookie.startsWith('store_session='))
        assert.ok(
          response.headers.get('set-cookie')?.includes('Max-Age=604800'),
        )
        assert.ok(!response.headers.get('set-cookie')?.includes('Secure'))
        const row = await session(cookie)
        assert.equal(row.scope, 'STOREFRONT')
        assert.ok(
          Math.abs(row.expiresAt.getTime() - Date.now() - 604800000) < 10000,
        )
        const expected = {
          sessionId: row.id,
          account: {
            id: user.id,
            username: user.username,
            role: 'CUSTOMER',
          },
        }
        assert.deepEqual(await response.json(), expected)
        const me = await request('/auth/me', shop, cookie)
        assert.equal(me.status, 200)
        assert.match(me.headers.get('cache-control') ?? '', /no-store/)
        assert.deepEqual(await me.json(), expected)
        assert.equal(
          (await request('/auth/me', shop, 'store_session=' + row.id)).status,
          401,
        )
        assert.equal((await request('/auth/me', admin, cookie)).status, 403)
        assert.equal(
          (await request('/auth/logout', admin, cookie, {})).status,
          403,
        )
        assert.equal(
          (await request('/auth/logout', '', cookie, {})).status,
          403,
        )
        assert.equal((await request('/auth/me', shop, cookie)).status, 200)
        const replacement = cookieOf(await login(user.username, shop, cookie))
        assert.ok(replacement !== cookie)
        assert.equal((await request('/auth/me', shop, cookie)).status, 401)
        const out = await request('/auth/logout', shop, replacement, {})
        assert.equal(out.status, 204)
        assert.ok(out.headers.get('set-cookie')?.includes('Max-Age=0'))
        assert.ok((await session(replacement)).revokedAt)
        assert.equal((await request('/auth/me', shop, replacement)).status, 401)
        assert.equal(
          (await request('/auth/logout', shop, replacement, {})).status,
          204,
        )
      },
    )

    await t.test(
      'isolates admin and storefront cookies, even for one account',
      async () => {
        const [store, back] = await Promise.all([
          login(owner.username),
          login(owner.username, admin),
        ])
        const storeCookie = cookieOf(store)
        const adminCookie = cookieOf(back)
        assert.ok(adminCookie.startsWith('admin_session='))
        assert.ok(back.headers.get('set-cookie')?.includes('Max-Age=28800'))
        assert.equal((await session(adminCookie)).scope, 'ADMIN')
        const both = storeCookie + '; ' + adminCookie
        assert.equal((await request('/admin/auth/me', admin, both)).status, 200)
        assert.equal((await request('/auth/me', shop, both)).status, 200)
        assert.equal((await request('/user-orders', shop, both)).status, 200)
        assert.equal((await request('/orders', admin, both)).status, 200)
        assert.equal((await request('/orders', admin, storeCookie)).status, 401)
        assert.equal(
          (
            await request(
              '/orders',
              admin,
              storeCookie.replace('store_session', 'admin_session'),
            )
          ).status,
          401,
        )
        assert.equal(
          (
            await request(
              '/admin/auth/me',
              admin,
              storeCookie.replace('store_session', 'admin_session'),
            )
          ).status,
          401,
        )
        assert.equal(
          (
            await request(
              '/auth/me',
              shop,
              adminCookie.replace('admin_session', 'store_session'),
            )
          ).status,
          401,
        )
        assert.equal(
          (await request('/auth/me', shop, both + '; ' + storeCookie)).status,
          401,
        )
        assert.equal(
          (await request('/admin/auth/logout', admin, both, {})).status,
          204,
        )
        assert.equal((await request('/admin/auth/me', admin, both)).status, 401)
        assert.equal((await request('/orders', admin, both)).status, 401)
        assert.equal((await request('/auth/me', shop, both)).status, 200)
      },
    )

    await t.test(
      'keeps login failures generic across unknown, disabled, passwordless and unauthorized accounts',
      async () => {
        const imported = await account('CUSTOMER')
        const unverifiedAdmin = await account('ADMIN')
        await prisma.account.update({
          where: { id: unverifiedAdmin.id },
          data: { email: randomUUID() + '@example.test' },
        })
        const email = randomUUID() + '@example.test'
        await prisma.account.update({
          where: { id: imported.id },
          data: { passwordHash: null },
        })
        const disabled = await account('CUSTOMER')
        await prisma.account.update({
          where: { id: disabled.id },
          data: { disabledAt: new Date() },
        })
        const customer = await account('CUSTOMER')
        await prisma.account.update({
          where: { id: customer.id },
          data: { email, emailVerifiedAt: new Date() },
        })
        for (const response of [
          await login(randomUUID().slice(0, 24)),
          await login(disabled.username),
          await login(customer.username, admin),
          await login(imported.username),
          await login(unverifiedAdmin.username, admin),
          await login(unverifiedAdmin.username),
          await request('/auth/login', shop, '', { email, password }),
          await login(email),
          await request('/auth/login', shop, '', {
            username: customer.username,
            password: randomUUID(),
          }),
          await request('/auth/login', shop, '', {
            username: customer.username,
            password,
            role: 'ADMIN',
          }),
        ]) {
          assert.equal(response.status, 401)
          assert.deepEqual(await response.json(), {
            error: 'INVALID_CREDENTIALS',
          })
          assert.equal(response.headers.has('set-cookie'), false)
        }
      },
    )

    await t.test(
      'rechecks eligibility, expiration and revocation on every request',
      async () => {
        const target = await account('ADMIN')
        const cookie = cookieOf(await login(target.username, admin))
        const check = async (status: number) => {
          for (const path of ['/admin/auth/me', '/orders']) {
            assert.equal(
              (await request(path, admin, cookie)).status,
              status,
              path,
            )
          }
        }
        await check(200)
        for (const data of [
          { disabledAt: new Date() },
          { disabledAt: null, passwordHash: null },
          { passwordHash, role: 'CUSTOMER' as const },
        ]) {
          await prisma.account.update({ where: { id: target.id }, data })
          await check(401)
        }
        for (const [path, origin, value] of [
          ['/orders', admin, cookieOf(await login(owner.username, admin))],
          ['/auth/me', shop, cookieOf(await login(target.username))],
        ] as const) {
          await prisma.authSession.update({
            where: { tokenHash: digest(value) },
            data: {
              createdAt: new Date(Date.now() - 10000),
              expiresAt: new Date(Date.now() - 1000),
            },
          })
          assert.equal((await request(path, origin, value)).status, 401, path)
        }
      },
    )

    await t.test(
      'accepts username-only accounts and requires secure cookies outside local development',
      async () => {
        const target = await account('CUSTOMER')
        function expectSecure(response: Response) {
          assert.equal(response.status, 200)
          assert.ok(response.headers.get('set-cookie')?.includes('Secure'))
        }
        try {
          const remote = 'https://shop.example.test'
          process.env.STORE_CHECKOUT_RETURN_ORIGIN = remote
          expectSecure(await login(target.username, remote))
          process.env.STORE_CHECKOUT_RETURN_ORIGIN = shop
          delete process.env.NODE_ENV
          expectSecure(await login(target.username))
          process.env.NODE_ENV = 'production'
          expectSecure(await login(target.username))
          expectSecure(await login(owner.username, admin))
        } finally {
          process.env.NODE_ENV = 'development'
          process.env.STORE_CHECKOUT_RETURN_ORIGIN = shop
        }
      },
    )

    await t.test(
      'keeps simultaneous devices independent and revokes all sessions on promotion',
      async () => {
        const customer = await account('CUSTOMER')
        const [first, second] = await Promise.all([
          login(customer.username),
          login(customer.username),
        ])
        const one = cookieOf(first)
        const two = cookieOf(second)
        assert.ok(one !== two)
        assert.equal((await request('/auth/logout', shop, one, {})).status, 204)
        assert.equal((await request('/auth/me', shop, two)).status, 200)
        const { runAdminCommand } = await import('../prisma/admin-accounts.js')
        const prompts = () => {
          const answers = [customer.username, 'PROMOTE']
          return async () => answers.shift()!
        }
        await assert.rejects(
          runAdminCommand(prisma, 'promote', prompts()),
          /verified/,
        )
        assert.equal((await request('/auth/me', shop, two)).status, 200)
        await prisma.account.update({
          where: { id: customer.id },
          data: {
            email: randomUUID() + '@example.test',
            emailVerifiedAt: new Date(),
          },
        })
        await runAdminCommand(prisma, 'promote', prompts())
        assert.equal((await request('/auth/me', shop, two)).status, 401)
        assert.ok((await session(two)).revokedAt)
        assert.equal((await login(customer.username, admin)).status, 200)
      },
    )

    await t.test(
      'racing an admin login against demotion leaves no usable admin session',
      async () => {
        const target = await account('ADMIN')
        const { runAdminCommand } = await import('../prisma/admin-accounts.js')
        const answers = [target.username, 'DEMOTE']
        const [response] = await Promise.all([
          login(target.username, admin),
          runAdminCommand(prisma, 'demote', async () => answers.shift()!),
        ])
        assert.ok([200, 401].includes(response.status))
        if (response.ok)
          assert.equal(
            (await request('/admin/auth/me', admin, cookieOf(response))).status,
            401,
          )
        assert.equal(
          await prisma.authSession.count({
            where: { accountId: target.id, revokedAt: null },
          }),
          0,
        )
      },
    )

    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 60_000 })
    await t.test(
      'throttles failures across normalized usernames and both scopes without locking out another user',
      async () => {
        const name = randomUUID().slice(0, 24)
        for (let n = 0; n < 5; n++)
          assert.equal((await login(name)).status, 401)
        assert.equal((await login(name.toUpperCase(), admin)).status, 429)
        assert.equal((await login(user.username)).status, 200)
        t.mock.timers.tick(60_000)
        assert.equal((await login(name)).status, 401)
      },
    )
    await t.test(
      'limits login requests per socket IP across scopes, including invalid bodies and successful logins',
      async () => {
        t.mock.timers.tick(60_000)
        for (let n = 0; n < 29; n++) {
          const response = await request('/auth/login', shop, '', {})
          assert.equal(response.status, 401)
        }
        assert.equal((await login(user.username)).status, 200)
        const blocked = await login(owner.username, admin)
        assert.equal(blocked.status, 429)
        assert.deepEqual(await blocked.json(), { error: 'LOGIN_RATE_LIMITED' })
        assert.equal(blocked.headers.has('set-cookie'), false)
        t.mock.timers.tick(60_000)
        assert.equal((await login(owner.username, admin)).status, 200)
      },
    )
  },
)
