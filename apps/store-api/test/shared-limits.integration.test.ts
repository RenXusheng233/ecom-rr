import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'

function visitorIp() {
  return '2001:db8::' + randomBytes(8).toString('hex').match(/.{4}/g)!.join(':')
}

test(
  'independent Store APIs enforce one authentication allowance',
  {
    skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required',
  },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const origin = 'https://shop.example'
    const secret = randomBytes(32).toString('hex')
    Object.assign(process.env, {
      VERCEL: '1',
      STORE_CHECKOUT_RETURN_ORIGIN: origin,
      STORE_STOREFRONT_PROXY_SECRET: secret,
      STORE_ADMIN_PROXY_SECRET: randomBytes(32).toString('hex'),
    })
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { RateLimitStore } =
      require('../dist/modules/auth/rate-limit-store.js') as typeof import('../src/modules/auth/rate-limit-store')
    const start = async () => {
      const app = await createStoreApp({ logger: false })
      await app.listen(0, '127.0.0.1')
      t.after(() => app.close())
      const base = await app.getUrl()
      const post = async (path: string, ip: string, body: object = {}) => {
        const result = await fetch(base + '/auth/' + path, {
          method: 'POST',
          headers: {
            origin,
            'Content-Type': 'application/json',
            'x-store-proxy-secret': secret,
            'x-store-client-ip': ip,
          },
          body: JSON.stringify(body),
        })
        return result.status
      }
      return { post, store: app.get(RateLimitStore) }
    }
    const { post: first, store } = await start()
    const { post: second, store: other } = await start()
    const ip = visitorIp()
    await t.test(
      'login failures follow the username across instances and IPs',
      async () => {
        const username = randomUUID().slice(0, 24)
        const password = randomUUID()
        for (let i = 0; i < 5; i++) {
          assert.equal(await first('login', ip, { username, password }), 401)
        }
        assert.equal(
          await second('login', visitorIp(), {
            username: username.toUpperCase(),
            password,
          }),
          429,
        )
        assert.equal(await second('reset-password', ip), 400)
        assert.equal(await first('login', ip, { username, password }), 429)
      },
    )
    await t.test(
      'only one instance admits the last registration attempt',
      async () => {
        for (let i = 0; i < 4; i++)
          assert.equal(await first('register', ip), 400)
        const results = await Promise.all([
          first('register', ip),
          second('register', ip),
        ])
        assert.deepEqual(results.sort(), [400, 429])
        const { post: fresh } = await start()
        assert.equal(await fresh('register', ip), 429)
      },
    )
    await t.test(
      'reset and login have separate IP limits shared across instances',
      async () => {
        const address = visitorIp()
        for (let i = 0; i < 30; i++)
          assert.equal(await first('reset-password', address), 400)
        assert.equal(await second('reset-password', address), 429)
        assert.equal(await second('login', address), 401)
        for (let i = 0; i < 28; i++)
          assert.equal(await first('login', address), 401)
        const last = await Promise.all([
          first('login', address),
          second('login', address),
        ])
        assert.deepEqual(last.sort(), [401, 429])
      },
    )

    await t.test(
      'a late success cannot clear failures or reservations in a newer window',
      async (t) => {
        const { Prisma } =
          require('../dist/generated/prisma/client.js') as typeof import('../src/generated/prisma/client')
        let time = Date.now()
        for (const instance of [store, other]) {
          t.mock.method(
            instance,
            'now',
            () => Prisma.sql`${new Date(time).toISOString()}::timestamptz`,
          )
        }
        const key = store.key('test', randomUUID())
        const ipKey = store.key('test', visitorIp())
        const ipWindow = await store.consume(ipKey, 'ip')
        assert.ok(ipWindow)
        time += 15_000
        const old = await store.consume(key, 'username')
        assert.ok(old)
        time += 45_000
        const nextIp = await other.consume(ipKey, 'ip')
        assert.ok(nextIp && nextIp.expiresAt > ipWindow.expiresAt)
        assert.deepEqual(await other.consume(key, 'username'), old)
        time += 15_000
        const checks = await Promise.all(
          Array.from({ length: 6 }, (_, i) =>
            (i % 2 ? store : other).consume(key, 'username'),
          ),
        )
        const admitted = checks.filter((check) => check !== undefined)
        assert.equal(admitted.length, 5)
        await other.finish(key, admitted[0]!.expiresAt, false)
        await store.finish(key, old.expiresAt, true)
        assert.equal(await other.consume(key, 'username'), undefined)
        time += 60_000
        assert.ok(await store.consume(key, 'username'))
      },
    )

    await t.test(
      'new traffic reclaims expired counters and registration attempts',
      async () => {
        const key = store.key('test', randomUUID())
        const id = randomUUID()
        const past = new Date(0)
        await store.prisma.authRateLimit.create({
          data: { key, expiresAt: past },
        })
        await store.prisma.registrationAttempt.create({
          data: { id, ipKey: key, attemptedAt: past, expiresAt: past },
        })
        assert.equal(await second('login', visitorIp()), 401)
        assert.equal(await second('register', visitorIp()), 400)
        assert.equal(
          await store.prisma.authRateLimit.count({ where: { key } }),
          0,
        )
        assert.equal(
          await store.prisma.registrationAttempt.count({ where: { id } }),
          0,
        )
      },
    )

    await t.test(
      'a storage failure stops authentication before checking credentials',
      async (t) => {
        t.mock.method(store, 'consume', async () => {
          throw new Error('storage unavailable')
        })
        assert.equal(await first('login', visitorIp()), 503)
        assert.equal(await first('reset-password', visitorIp()), 503)
      },
    )
  },
)
