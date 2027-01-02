import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'

test(
  'Store API registration',
  {
    skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required',
  },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const origin = 'http://localhost:3000'
    process.env.STORE_CHECKOUT_RETURN_ORIGIN = origin
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const username = 'ab_cd-' + randomUUID().slice(0, 24)
    const usernames = [
      username,
      randomUUID().slice(0, 24),
      randomUUID().slice(0, 24),
    ]
    const password = ' ' + randomUUID() + ' '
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
    const { RegistrationLimiter } =
      require('../dist/modules/auth/registration-limiter.js') as typeof import('../src/modules/auth/registration-limiter')
    const limiter = app.get(RegistrationLimiter)
    await t.test(
      'registration limits isolate IPs and release all four slots after errors',
      async () => {
        const first = '192.0.2.1'
        const second = '192.0.2.2'
        let release!: () => void
        const gate = new Promise<void>((resolve) => {
          release = resolve
        })
        const prepare = async () => async () => {}
        const pending = Array.from({ length: 4 }, () =>
          assert.rejects(
            limiter.run(first, async () => {
              await gate
              throw new Error('registration failed')
            }),
            { status: 503 },
          ),
        )
        await assert.rejects(limiter.run(second, prepare), { status: 503 })
        release()
        await Promise.all(pending)
        await limiter.run(first, prepare)
        await assert.rejects(limiter.run(first, prepare), { status: 429 })
        await limiter.run(second, prepare)
      },
    )

    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/auth/register'
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    const minute = 60_000
    await t.test(
      'an expired reservation rolls back the account insert',
      async () => {
        const name = randomUUID().slice(0, 24)
        usernames.push(name)
        await assert.rejects(
          limiter.run('192.0.2.3', async () => {
            t.mock.timers.tick(minute)
            return async (tx) => tx.account.create({ data: { username: name } })
          }),
          { status: 503 },
        )
        assert.equal(
          await prisma.account.count({ where: { username: name } }),
          0,
        )
      },
    )
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          ...headers,
        },
        body: JSON.stringify(body),
      })

    await t.test(
      'rejects invalid credentials and extra fields including role and email verification',
      async () => {
        for (const invalid of [
          { username, password, role: 'ADMIN' },
          { username, password, emailVerifiedAt: new Date() },
          { username, password, id: 'user_existing' },
          { email: 'shopper@example.test', password },
          { username, email: 'shopper@example.test', password },
          ...[
            'abc',
            'a'.repeat(31),
            'a@b.c',
            'a.b.c',
            'two words',
            'rOoT',
            ' ADMIN ',
            'system',
            'Kelp',
          ].map((username) => ({ username, password })),
          { username, password: 'short' },
          { username, password: ' '.repeat(20) },
          { username, password: 'a'.repeat(129) },
          { username, password: 123 },
        ]) {
          t.mock.timers.tick(minute)
          const response = await post(invalid)
          assert.equal(response.status, 400)
          assert.deepEqual(await response.json(), {
            error: 'INVALID_REGISTRATION',
          })
        }
        t.mock.timers.tick(minute)
        assert.equal(await prisma.account.count({ where: { username } }), 0)
      },
    )
    await t.test(
      'returns a recovery code once without starting a session or returning account data',
      async () => {
        const response = await post({
          username: ' ' + username.toUpperCase() + ' ',
          password,
        })
        assert.equal(response.status, 202)
        assert.equal(
          response.headers.get('access-control-allow-origin'),
          origin,
        )
        assert.equal(
          response.headers.get('access-control-allow-credentials'),
          'true',
        )
        assert.equal(response.headers.get('set-cookie'), null)
        assert.match(response.headers.get('cache-control') ?? '', /no-store/)
        const result = await response.json()
        assert.deepEqual(Object.keys(result).sort(), ['recoveryCode', 'status'])
        assert.equal(result.status, 'accepted')
        assert.ok(/^(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/.test(result.recoveryCode))
        const row = await prisma.account.findUniqueOrThrow({
          where: { username },
          include: { sessions: true },
        })
        assert.equal(row.role, 'CUSTOMER')
        assert.equal(row.email, null)
        assert.equal(row.emailVerifiedAt, null)
        assert.equal(row.sessions.length, 0)
        assert.ok(row.passwordHash?.startsWith('$argon2id$'))
        const replay = await post({ username, password: randomUUID() })
        assert.equal(replay.status, 409)
        assert.deepEqual(await replay.json(), { error: 'USERNAME_UNAVAILABLE' })
        const current = await prisma.account.findUniqueOrThrow({
          where: { username },
        })
        assert.ok(current.passwordHash === row.passwordHash)
        assert.ok(row.recoveryCodeHash && current.recoveryCodeHash)
        assert.ok(
          Buffer.from(row.recoveryCodeHash).equals(current.recoveryCodeHash),
        )
      },
    )
    await t.test(
      'concurrent registration creates only one account',
      async () => {
        const name = usernames[1]!
        const results = await Promise.all([
          post({ username: name, password }),
          post({ username: name.toUpperCase(), password }),
        ])
        const [created, conflict] = results.sort((a, b) => a.status - b.status)
        assert.equal(created!.status, 202)
        assert.ok((await created!.json()).recoveryCode)
        assert.equal(conflict!.status, 409)
        assert.deepEqual(await conflict!.json(), {
          error: 'USERNAME_UNAVAILABLE',
        })
        assert.equal(
          await prisma.account.count({ where: { username: name } }),
          1,
        )
      },
    )
    await t.test(
      'registration cannot overwrite an existing administrator',
      async () => {
        const name = usernames[2]!
        const admin = await prisma.account.create({
          data: { username: name, role: 'ADMIN', disabledAt: new Date() },
        })
        const response = await post({ username: name, password })
        assert.equal(response.status, 409)
        assert.deepEqual(await response.json(), {
          error: 'USERNAME_UNAVAILABLE',
        })
        const current = await prisma.account.findUniqueOrThrow({
          where: { id: admin.id },
        })
        assert.deepEqual(current, admin)
      },
    )
    await t.test(
      'counts invalid submissions and ignores forwarded IPs until the oldest attempt expires',
      async () => {
        t.mock.timers.tick(minute)
        assert.equal((await post({})).status, 400)
        t.mock.timers.tick(1)
        for (let n = 0; n < 4; n++) {
          assert.equal((await post({ username, password })).status, 409)
        }
        const name = randomUUID().slice(0, 24)
        usernames.push(name)
        const register = () =>
          post(
            { username: name, password },
            {
              'X-Forwarded-For': '192.0.2.1',
              Forwarded: 'for=192.0.2.1',
            },
          )
        t.mock.timers.tick(minute - 2)
        const blocked = await register()
        assert.equal(blocked.status, 429)
        assert.deepEqual(await blocked.json(), {
          error: 'REGISTRATION_RATE_LIMITED',
        })
        assert.equal(
          await prisma.account.count({ where: { username: name } }),
          0,
        )
        t.mock.timers.tick(1)
        assert.equal((await register()).status, 202)
        assert.equal((await register()).status, 429)
      },
    )
    await t.test(
      'only successful registrations consume hourly slots and concurrent requests share the last one',
      async () => {
        t.mock.timers.tick(60 * minute)
        const names = Array.from({ length: 11 }, () =>
          randomUUID().slice(0, 24),
        )
        usernames.push(...names)
        const register = (name: string) => post({ username: name, password })
        assert.equal((await register(username)).status, 409)
        for (const name of names.slice(0, 4)) {
          assert.equal((await register(name)).status, 202)
        }
        t.mock.timers.tick(minute)
        for (const name of names.slice(4, 9)) {
          assert.equal((await register(name)).status, 202)
        }
        t.mock.timers.tick(minute)
        const responses = await Promise.all(names.slice(9).map(register))
        assert.deepEqual(responses.map((r) => r.status).sort(), [202, 429])
        assert.equal(
          await prisma.account.count({ where: { username: { in: names } } }),
          10,
        )
        const remaining =
          names[9 + responses.findIndex((r) => r.status === 429)]!
        t.mock.timers.tick(58 * minute - 1)
        assert.equal((await register(remaining)).status, 429)
        t.mock.timers.tick(1)
        assert.equal((await register(remaining)).status, 202)
      },
    )
    await t.test(
      'uses separate salts and verifies the entire password, including whitespace',
      async () => {
        const { verifyPassword } =
          require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
        const rows = await prisma.account.findMany({
          where: { username: { in: usernames.slice(0, 2) } },
        })
        assert.equal(rows.length, 2)
        assert.ok(rows[0]!.passwordHash !== rows[1]!.passwordHash)
        for (const row of rows) {
          assert.ok(await verifyPassword(password, row.passwordHash))
          assert.equal(
            await verifyPassword(password.trim(), row.passwordHash),
            false,
          )
        }
        assert.equal(await verifyPassword(password, null), false)
        assert.equal(await verifyPassword(password, 'invalid'), false)
      },
    )
  },
)
