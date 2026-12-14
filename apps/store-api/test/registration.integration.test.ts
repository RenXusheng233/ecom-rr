import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'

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
    const emails = Array.from(
      { length: 3 },
      () => randomUUID() + '@example.test',
    )
    const email = emails[0]!
    const password = ' ' + randomUUID() + ' '
    t.after(async () => {
      try {
        await prisma.account.deleteMany({ where: { email: { in: emails } } })
      } finally {
        await app.close()
      }
    })
    await app.listen(0, '127.0.0.1')
    const url = (await app.getUrl()) + '/auth/register'
    const post = (body: unknown) =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify(body),
      })

    await t.test(
      'rejects invalid credentials and extra fields including role and email verification',
      async () => {
        for (const invalid of [
          { email, password, role: 'ADMIN' },
          { email, password, emailVerifiedAt: new Date() },
          { email, password, id: 'user_existing' },
          { email: 'invalid', password },
          { email, password: 'short' },
          { email, password: ' '.repeat(20) },
          { email, password: 'a'.repeat(129) },
          { email, password: 123 },
        ]) {
          const response = await post(invalid)
          assert.equal(response.status, 400)
          assert.deepEqual(await response.json(), {
            error: 'INVALID_REGISTRATION',
          })
        }
        assert.equal(await prisma.account.count({ where: { email } }), 0)
      },
    )
    await t.test(
      'creates an unverified customer without signing in or exposing credentials',
      async () => {
        const response = await post({
          email: ' ' + email.toUpperCase() + ' ',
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
        assert.deepEqual(await response.json(), { status: 'accepted' })
        const row = await prisma.account.findUniqueOrThrow({
          where: { email },
          include: { sessions: true },
        })
        assert.equal(row.role, 'CUSTOMER')
        assert.equal(row.emailVerifiedAt, null)
        assert.equal(row.sessions.length, 0)
        assert.ok(row.passwordHash?.startsWith('$argon2id$'))
        const replay = await post({ email, password: randomUUID() })
        assert.equal(replay.status, 202)
        assert.deepEqual(await replay.json(), { status: 'accepted' })
        const current = await prisma.account.findUniqueOrThrow({
          where: { email },
        })
        assert.ok(current.passwordHash === row.passwordHash)
      },
    )
    await t.test(
      'concurrent registration creates only one account',
      async () => {
        const address = emails[1]!
        const results = await Promise.all([
          post({ email: address, password }),
          post({ email: address.toUpperCase(), password }),
        ])
        for (const result of results) {
          assert.equal(result.status, 202)
          assert.deepEqual(await result.json(), { status: 'accepted' })
        }
        assert.equal(
          await prisma.account.count({ where: { email: address } }),
          1,
        )
      },
    )
    await t.test(
      'registration cannot overwrite an existing administrator',
      async () => {
        const address = emails[2]!
        const admin = await prisma.account.create({
          data: { email: address, role: 'ADMIN', disabledAt: new Date() },
        })
        const response = await post({ email: address, password })
        assert.equal(response.status, 202)
        assert.deepEqual(await response.json(), { status: 'accepted' })
        const current = await prisma.account.findUniqueOrThrow({
          where: { id: admin.id },
        })
        assert.deepEqual(current, admin)
      },
    )
    await t.test(
      'uses separate salts and verifies the entire password, including whitespace',
      async () => {
        const { verifyPassword } =
          require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
        const rows = await prisma.account.findMany({
          where: { email: { in: emails.slice(0, 2) } },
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
