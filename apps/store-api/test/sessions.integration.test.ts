import 'dotenv/config'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import test from 'node:test'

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
    const emails: string[] = []
    async function account(role: 'CUSTOMER' | 'ADMIN', verified: boolean) {
      const email = randomUUID() + '@example.test'
      emails.push(email)
      return prisma.account.create({
        data: {
          email,
          passwordHash,
          role,
          emailVerifiedAt: verified ? new Date() : null,
        },
      })
    }
    t.after(async () => {
      try {
        await prisma.account.deleteMany({ where: { email: { in: emails } } })
      } finally {
        await app.close()
      }
    })
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    const user = await account('CUSTOMER', false)
    const owner = await account('ADMIN', true)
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
    const login = (email: string, origin = shop, cookie = '') =>
      request(
        origin === admin ? '/admin/auth/login' : '/auth/login',
        origin,
        cookie,
        { email, password },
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
            email: owner.email,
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
        const response = await login(' ' + user.email.toUpperCase() + ' ')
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
            email: user.email,
            role: 'CUSTOMER',
            emailVerified: false,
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
        const replacement = cookieOf(await login(user.email, shop, cookie))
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
          login(owner.email),
          login(owner.email, admin),
        ])
        const storeCookie = cookieOf(store)
        const adminCookie = cookieOf(back)
        assert.ok(adminCookie.startsWith('admin_session='))
        assert.ok(back.headers.get('set-cookie')?.includes('Max-Age=28800'))
        assert.equal((await session(adminCookie)).scope, 'ADMIN')
        const both = storeCookie + '; ' + adminCookie
        assert.equal((await request('/admin/auth/me', admin, both)).status, 200)
        assert.equal((await request('/auth/me', shop, both)).status, 200)
        // Commerce routes remain Clerk-only until the storefront and Admin cutover.
        assert.equal((await request('/user-orders', shop, both)).status, 401)
        assert.equal((await request('/orders', admin, both)).status, 401)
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
        assert.equal((await request('/auth/me', shop, both)).status, 200)
      },
    )

    await t.test(
      'keeps login failures generic across unknown, disabled, unverified admin and invalid credentials',
      async () => {
        const unverified = await account('ADMIN', false)
        const disabled = await account('CUSTOMER', true)
        await prisma.account.update({
          where: { id: disabled.id },
          data: { disabledAt: new Date() },
        })
        const customer = await account('CUSTOMER', true)
        for (const response of [
          await login(randomUUID() + '@example.test'),
          await login(disabled.email),
          await login(customer.email, admin),
          await login(unverified.email, admin),
          await login(unverified.email),
          await request('/auth/login', shop, '', {
            email: customer.email,
            password: randomUUID(),
          }),
          await request('/auth/login', shop, '', {
            email: customer.email,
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
        const target = await account('ADMIN', true)
        const cookie = cookieOf(await login(target.email, admin))
        const check = async () =>
          (await request('/admin/auth/me', admin, cookie)).status
        assert.equal(await check(), 200)
        for (const data of [
          { disabledAt: new Date() },
          { disabledAt: null, emailVerifiedAt: null },
          { emailVerifiedAt: new Date(), role: 'CUSTOMER' as const },
        ]) {
          await prisma.account.update({ where: { id: target.id }, data })
          assert.equal(await check(), 401)
        }
        const fresh = cookieOf(await login(target.email))
        await prisma.authSession.update({
          where: { tokenHash: digest(fresh) },
          data: {
            createdAt: new Date(Date.now() - 10000),
            expiresAt: new Date(Date.now() - 1000),
          },
        })
        assert.equal((await request('/auth/me', shop, fresh)).status, 401)
      },
    )

    await t.test(
      'limits the email exception to local development and uses secure cookies otherwise',
      async () => {
        const target = await account('CUSTOMER', false)
        const local = cookieOf(await login(target.email))
        try {
          process.env.STORE_CHECKOUT_RETURN_ORIGIN = 'https://shop.example.test'
          assert.equal(
            (await login(target.email, 'https://shop.example.test')).status,
            401,
          )
          process.env.STORE_CHECKOUT_RETURN_ORIGIN = shop
          delete process.env.NODE_ENV
          assert.equal((await login(target.email)).status, 401)
          process.env.NODE_ENV = 'production'
          assert.equal((await login(target.email)).status, 401)
          assert.equal((await request('/auth/me', shop, local)).status, 401)
          const response = await login(owner.email, admin)
          assert.equal(response.status, 200)
          assert.ok(response.headers.get('set-cookie')?.includes('Secure'))
        } finally {
          process.env.NODE_ENV = 'development'
          process.env.STORE_CHECKOUT_RETURN_ORIGIN = shop
        }
      },
    )

    await t.test(
      'keeps simultaneous devices independent and revokes all sessions on promotion',
      async () => {
        const customer = await account('CUSTOMER', true)
        const [first, second] = await Promise.all([
          login(customer.email),
          login(customer.email),
        ])
        const one = cookieOf(first)
        const two = cookieOf(second)
        assert.ok(one !== two)
        assert.equal((await request('/auth/logout', shop, one, {})).status, 204)
        assert.equal((await request('/auth/me', shop, two)).status, 200)
        const { runAdminCommand } = await import('../prisma/admin-accounts.js')
        const answers = [customer.email, 'PROMOTE']
        await runAdminCommand(prisma, 'promote', async () => answers.shift()!)
        assert.equal((await request('/auth/me', shop, two)).status, 401)
        assert.ok((await session(two)).revokedAt)
        assert.equal((await login(customer.email, admin)).status, 200)
      },
    )

    await t.test(
      'racing an admin login against demotion leaves no usable admin session',
      async () => {
        const target = await account('ADMIN', true)
        const { runAdminCommand } = await import('../prisma/admin-accounts.js')
        const answers = [target.email, 'DEMOTE']
        const [response] = await Promise.all([
          login(target.email, admin),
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

    await t.test(
      'throttles repeated failures across normalized addresses without locking out another user',
      async () => {
        const address = randomUUID() + '@example.test'
        for (let n = 0; n < 5; n++)
          assert.equal((await login(address)).status, 401)
        assert.equal((await login(address.toUpperCase())).status, 429)
        assert.equal((await login(user.email)).status, 200)
      },
    )
  },
)
