import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'

test(
  'Vercel sessions require the correct site, proxy and visitor IP',
  {
    skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required',
  },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const shop = 'https://shop.example'
    const admin = 'https://admin.example'
    const shopKey = randomBytes(32).toString('hex')
    const adminKey = randomBytes(32).toString('hex')
    Object.assign(process.env, {
      VERCEL: '1',
      STORE_ADMIN_ORIGIN: admin,
      STORE_CHECKOUT_RETURN_ORIGIN: shop,
      STORE_STOREFRONT_PROXY_SECRET: shopKey,
      STORE_ADMIN_PROXY_SECRET: adminKey,
    })
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const { hashPassword } =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const password = randomUUID()
    const username = randomUUID().slice(0, 24)
    const owner = randomUUID().slice(0, 24)
    t.after(async () => {
      try {
        await prisma.account.deleteMany({
          where: { username: { in: [username, owner] } },
        })
      } finally {
        await app.close()
      }
    })
    isolateRateLimits(t, app)
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    const visit = (
      path: string,
      headers: Record<string, string>,
      body?: object,
    ) =>
      fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body && JSON.stringify(body),
      })
    const storeHeaders = {
      origin: shop,
      'x-store-proxy-secret': shopKey,
      'x-store-client-ip': '192.0.2.1',
    }
    const adminHeaders = {
      origin: admin,
      'x-store-proxy-secret': adminKey,
      'x-store-client-ip': '2001:db8::1',
    }

    await t.test(
      'rejects direct requests and swapped credentials before processing the body',
      async () => {
        for (const path of [
          '/auth/login',
          '/auth/register',
          '/auth/reset-password',
        ]) {
          for (const headers of [
            { origin: shop },
            { ...storeHeaders, origin: admin },
            { ...storeHeaders, 'x-store-proxy-secret': adminKey },
            { ...storeHeaders, 'x-store-client-ip': '192.0.2.1, 192.0.2.2' },
          ]) {
            const result = await visit(path, headers, {})
            assert.equal(result.status, 403)
            assert.equal(result.headers.has('set-cookie'), false)
          }
        }
        assert.equal(
          (
            await visit('/admin/auth/me', {
              ...adminHeaders,
              'x-store-proxy-secret': shopKey,
            })
          ).status,
          403,
        )
        process.env.STORE_ADMIN_PROXY_SECRET = shopKey
        assert.equal((await visit('/auth/me', storeHeaders)).status, 503)
        delete process.env.STORE_ADMIN_PROXY_SECRET
        assert.equal((await visit('/admin/auth/me', adminHeaders)).status, 503)
        process.env.STORE_ADMIN_PROXY_SECRET = adminKey
        assert.equal((await fetch(base + '/categories')).status, 200)
      },
    )

    await t.test(
      'counts the authenticated visitor IP and ignores other forwarded IPs',
      async () => {
        for (let i = 0; i < 6; i++) {
          const response = await visit(
            '/auth/register',
            { ...storeHeaders, 'x-forwarded-for': '198.51.100.' + i },
            {},
          )
          assert.equal(response.status, i === 5 ? 429 : 400)
        }
        assert.equal(
          (
            await visit(
              '/auth/register',
              { ...storeHeaders, 'x-store-client-ip': '192.0.2.2' },
              { username, password },
            )
          ).status,
          202,
        )
      },
    )

    await t.test(
      'preserves secure cookies, session isolation, role checks and logout',
      async () => {
        const login = async (isAdmin: boolean, name: string) => {
          const response = await visit(
            isAdmin ? '/admin/auth/login' : '/auth/login',
            isAdmin ? adminHeaders : storeHeaders,
            { username: name, password },
          )
          assert.equal(response.status, 200)
          const value = response.headers.get('set-cookie')!
          assert.ok(
            value.includes('; Secure') &&
              value.includes('HttpOnly') &&
              value.includes('SameSite=Lax') &&
              !value.includes('Domain='),
          )
          return value.split(';')[0]!
        }
        await prisma.account.create({
          data: {
            username: owner,
            role: 'ADMIN',
            passwordHash: await hashPassword(password),
          },
        })
        const customerCookie = await login(false, username)
        const adminCookie = await login(true, owner)
        assert.equal(
          (
            await visit('/admin/auth/login', adminHeaders, {
              username,
              password,
            })
          ).status,
          401,
        )
        assert.equal(
          (
            await visit('/admin/auth/me', {
              ...adminHeaders,
              cookie: customerCookie,
            })
          ).status,
          401,
        )
        assert.equal(
          (await visit('/auth/me', { ...storeHeaders, cookie: adminCookie }))
            .status,
          401,
        )
        for (const [path, headers] of [
          ['/auth', { ...storeHeaders, cookie: customerCookie }],
          ['/admin/auth', { ...adminHeaders, cookie: adminCookie }],
        ] as const) {
          assert.equal((await visit(path + '/me', headers)).status, 200)
          assert.equal((await visit(path + '/logout', headers, {})).status, 204)
          assert.equal((await visit(path + '/me', headers)).status, 401)
        }
      },
    )
  },
)
