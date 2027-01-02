import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'

test(
  'Admin account management',
  {
    skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required',
  },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const shop = 'http://localhost:3000'
    const admin = 'http://localhost:3001'
    process.env.NODE_ENV = 'development'
    process.env.STORE_ADMIN_ORIGIN = admin
    process.env.STORE_CHECKOUT_RETURN_ORIGIN = shop
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const { hashPassword } =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const { issueRecoveryCode } =
      require('../dist/modules/auth/recovery-code.js') as typeof import('../src/modules/auth/recovery-code')
    const recovery = issueRecoveryCode()
    const app = await createStoreApp({ logger: false })
    const db = app.get(PrismaService)
    const prefix = randomUUID().slice(0, 16)
    const password = randomUUID()
    const passwordHash = await hashPassword(password)
    const customer = prefix + '_buyer'
    const manager = prefix + '_manager'
    const second = prefix + 'xmanager'
    const names = [customer, manager, second]
    t.after(async () => {
      try {
        await db.account.deleteMany({ where: { username: { in: names } } })
      } finally {
        await app.close()
      }
    })
    isolateRateLimits(t, app)
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    const account = await db.account.create({
      data: {
        username: customer,
        passwordHash,
        ...recovery.data,
        email: prefix + '@example.test',
      },
    })
    const operator = await db.account.create({
      data: { username: manager, passwordHash, role: 'ADMIN' },
    })
    const peer = await db.account.create({
      data: { username: second, passwordHash, role: 'ADMIN' },
    })

    function send(
      path: string,
      cookie = '',
      body?: object,
      origin = admin,
      method = body ? 'PUT' : 'GET',
    ) {
      return fetch(base + path, {
        method,
        headers: {
          Origin: origin,
          Cookie: cookie,
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      })
    }
    const login = (username: string, back = false) =>
      send(
        back ? '/admin/auth/login' : '/auth/login',
        '',
        { username, password },
        back ? admin : shop,
        'POST',
      )
    async function cookie(response: Response) {
      assert.equal(response.status, 200)
      const result = response.headers.get('set-cookie')?.split(';')[0]
      assert.ok(result)
      return result
    }
    const operatorCookie = await cookie(await login(manager, true))
    const first = await cookie(await login(customer))
    const other = await cookie(await login(customer))
    const root = '/admin/accounts'
    const path = root + '/' + account.id
    const status = path + '/status'
    const disable = { disabled: true }

    await t.test(
      'requires a local Admin session and trusted origin for every action',
      async () => {
        for (const [route, body] of [
          [root, undefined],
          [path, undefined],
          [status, disable],
        ] as const) {
          for (const value of [
            '',
            first,
            first.replace('store_session', 'admin_session'),
          ]) {
            assert.equal((await send(route, value, body)).status, 401)
          }
          assert.equal(
            (await send(route, operatorCookie, body, shop)).status,
            403,
          )
        }
        assert.equal(
          (await send('/auth/me', first, undefined, shop)).status,
          200,
        )
      },
    )

    await t.test(
      'paginates literal case-insensitive username matches and exposes only public account fields',
      async () => {
        const fields = ['createdAt', 'disabledAt', 'id', 'role', 'username']
        const ids = new Set<string>()
        for (const page of [1, 2]) {
          const res = await send(
            root +
              '?pageSize=1&page=' +
              page +
              '&search=' +
              prefix.toUpperCase() +
              '_',
            operatorCookie,
          )
          assert.equal(res.status, 200)
          assert.equal(res.headers.get('cache-control'), 'private, no-store')
          const list = await res.json()
          assert.equal(list.total, 2)
          assert.equal(list.pageSize, 1)
          assert.equal(list.items.length, 1)
          assert.deepEqual(Object.keys(list.items[0]).sort(), fields)
          ids.add(list.items[0].id)
        }
        assert.deepEqual(ids, new Set([operator.id, account.id]))
        const detail = await send(path, operatorCookie)
        assert.equal(detail.headers.get('cache-control'), 'private, no-store')
        const item = await detail.json()
        assert.deepEqual(Object.keys(item).sort(), fields)
        assert.equal(item.username, customer)
        assert.equal(item.role, 'CUSTOMER')
        assert.equal(item.disabledAt, null)
        for (const query of [
          'page=0',
          'page=-1',
          'pageSize=51',
          'page=1.5',
          'search=a&search=b',
          'search=%25',
        ]) {
          assert.equal(
            (await send(root + '?' + query, operatorCookie)).status,
            400,
            query,
          )
        }
        const missing = root + '/' + randomUUID()
        assert.equal((await send(missing, operatorCookie)).status, 404)
        assert.equal(
          (await send(missing + '/status', operatorCookie, disable)).status,
          404,
        )
      },
    )

    await t.test(
      'cannot modify administrators, grant roles or delete accounts',
      async () => {
        for (const id of [operator.id, peer.id]) {
          for (const disabled of [true, false]) {
            assert.equal(
              (
                await send(root + '/' + id + '/status', operatorCookie, {
                  disabled,
                })
              ).status,
              403,
            )
          }
        }
        for (const body of [
          { disabled: 'false' },
          {},
          { disabled: true, role: 'ADMIN' },
          { disabled: true, id: peer.id },
        ]) {
          assert.equal((await send(status, operatorCookie, body)).status, 400)
        }
        assert.equal(
          (await send(path, operatorCookie, undefined, admin, 'DELETE')).status,
          404,
        )
        assert.equal(
          (await send('/auth/me', other, undefined, shop)).status,
          200,
        )
      },
    )

    await t.test(
      'concurrent disables revoke all devices, and reactivation never revives an old session',
      async () => {
        const results = await Promise.all([
          send(status, operatorCookie, disable),
          send(status, operatorCookie, disable),
        ])
        for (const res of results) assert.equal(res.status, 200)
        const records = await Promise.all(results.map((res) => res.json()))
        assert.ok(records[0].disabledAt)
        assert.equal(records[0].disabledAt, records[1].disabledAt)
        assert.equal(
          await db.authSession.count({
            where: { accountId: account.id, revokedAt: null },
          }),
          0,
        )
        assert.equal((await login(customer)).status, 401)
        const reset = await send(
          '/auth/reset-password',
          '',
          {
            username: customer,
            recoveryCode: recovery.recoveryCode,
            newPassword: randomUUID(),
          },
          shop,
          'POST',
        )
        assert.equal(reset.status, 401)
        assert.equal(
          (await send('/user-orders', first, undefined, shop)).status,
          401,
        )
        const enabled = await send(status, operatorCookie, { disabled: false })
        assert.equal(enabled.status, 200)
        assert.equal((await enabled.json()).disabledAt, null)
        for (const old of [first, other]) {
          assert.equal(
            (await send('/auth/me', old, undefined, shop)).status,
            401,
          )
        }
        const fresh = await cookie(await login(customer))
        assert.equal(
          (await send('/auth/me', fresh, undefined, shop)).status,
          200,
        )
        assert.equal((await send('/admin/auth/me', operatorCookie)).status, 200)
      },
    )
  },
)
