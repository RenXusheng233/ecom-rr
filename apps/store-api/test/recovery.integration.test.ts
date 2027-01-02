import 'dotenv/config'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'

const shop = 'http://localhost:3000'
const admin = 'http://localhost:3001'
const resetPath = '/auth/reset-password'
const regeneratePath = '/auth/recovery-code/regenerate'

test(
  'customer recovery over HTTP',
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
    const passwords =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const names: string[] = []
    const password = randomUUID()
    const newPassword = randomUUID()
    const passwordHash = await passwords.hashPassword(password)
    t.after(async () => {
      try {
        await prisma.account.deleteMany({ where: { username: { in: names } } })
      } finally {
        await app.close()
      }
    })
    isolateRateLimits(t, app)
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
    t.beforeEach(() => t.mock.timers.tick(60 * 60_000))
    function name() {
      const username = randomUUID().slice(0, 24)
      names.push(username)
      return username
    }
    function send(path: string, body?: object, cookie = '', origin = shop) {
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
    async function readCode(response: Response, status = 200): Promise<string> {
      assert.equal(response.status, status)
      assert.match(response.headers.get('cache-control') ?? '', /no-store/)
      assert.equal(response.headers.has('set-cookie'), false)
      const body = await response.json()
      assert.deepEqual(
        Object.keys(body).sort(),
        status === 202 ? ['recoveryCode', 'status'] : ['recoveryCode'],
      )
      assert.ok(/^(?:[0-9A-F]{4}-){7}[0-9A-F]{4}$/.test(body.recoveryCode))
      return body.recoveryCode
    }
    async function register() {
      const username = name()
      const recoveryCode = await readCode(
        await send('/auth/register', { username, password }),
        202,
      )
      return { username, recoveryCode }
    }
    async function login(username: string, secret: string = password) {
      const response = await send('/auth/login', { username, password: secret })
      assert.equal(response.status, 200)
      const cookie = response.headers.get('set-cookie')?.split(';')[0]
      assert.ok(cookie)
      assert.ok(!/recovery/i.test(await response.text()))
      return cookie
    }
    const regenerate = (cookie: string, currentPassword: string = password) =>
      send(regeneratePath, { currentPassword }, cookie)
    const reset = (username: string, recoveryCode: string) =>
      send(resetPath, { username, recoveryCode, newPassword })
    const account = (username: string) =>
      prisma.account.findUniqueOrThrow({ where: { username } })
    const me = (cookie: string) => send('/auth/me', undefined, cookie)
    async function denied(response: Response) {
      assert.equal(response.status, 401)
      assert.deepEqual(await response.json(), { error: 'INVALID_RECOVERY' })
      assert.equal(response.headers.has('set-cookie'), false)
    }

    await t.test(
      'stores a digest and only replaces it with an active session and current password',
      async () => {
        const { username, recoveryCode } = await register()
        const row = await account(username)
        assert.ok(row.recoveryCodeUpdatedAt)
        const digest = createHash('sha256')
          .update(recoveryCode.replaceAll('-', ''))
          .digest()
        assert.ok(row.recoveryCodeHash && digest.equals(row.recoveryCodeHash))
        const cookie = await login(username)
        assert.ok(!/recovery/i.test(await (await me(cookie)).text()))
        assert.equal((await regenerate('')).status, 401)
        assert.equal((await regenerate(cookie, randomUUID())).status, 401)
        assert.equal(
          (
            await send(
              regeneratePath,
              { currentPassword: password },
              cookie,
              admin,
            )
          ).status,
          403,
        )
        assert.equal(
          (
            await send(
              regeneratePath,
              { currentPassword: password, username },
              cookie,
            )
          ).status,
          400,
        )
        assert.ok(digest.equals((await account(username)).recoveryCodeHash!))
        const next = await readCode(await regenerate(cookie))
        assert.ok(next !== recoveryCode)
        assert.equal((await me(cookie)).status, 200)
        await denied(await reset(username, recoveryCode))
        const replacement = await readCode(
          await reset(
            username.toUpperCase(),
            next.replaceAll('-', '').toLowerCase(),
          ),
        )
        assert.ok(replacement !== next)
        assert.equal((await me(cookie)).status, 401)
        await denied(await reset(username, next))
        await readCode(
          await send(resetPath, {
            username,
            recoveryCode: replacement,
            newPassword: randomUUID(),
          }),
        )
      },
    )

    await t.test(
      'a single reset wins a race, changes the password, and revokes only that customer’s sessions',
      async () => {
        const { username, recoveryCode } = await register()
        const other = await register()
        const first = await login(username)
        const second = await login(username)
        const unrelated = await login(other.username)
        const row = await account(username)
        await prisma.authSession.create({
          data: {
            accountId: row.id,
            scope: 'ADMIN',
            tokenHash: randomBytes(32),
            expiresAt: new Date(Date.now() + 60_000),
          },
        })
        await denied(await reset(other.username, recoveryCode))
        const responses = await Promise.all([
          reset(username, recoveryCode),
          reset(username, recoveryCode),
        ])
        assert.deepEqual(responses.map((r) => r.status).sort(), [200, 401])
        await readCode(responses.find((r) => r.ok)!)
        await denied(responses.find((r) => !r.ok)!)
        assert.equal(
          await prisma.authSession.count({
            where: { accountId: row.id, revokedAt: null },
          }),
          0,
        )
        assert.equal((await me(first)).status, 401)
        assert.equal((await me(second)).status, 401)
        assert.equal((await me(unrelated)).status, 200)
        assert.equal(
          (await send('/auth/login', { username, password })).status,
          401,
        )
        await login(username, newPassword)
      },
    )

    await t.test(
      'refuses invalid requests, disabled customers and administrators without disclosing account status',
      async () => {
        const { username, recoveryCode } = await register()
        const body = { username, recoveryCode, newPassword }
        assert.equal((await send(resetPath, body, '', admin)).status, 403)
        for (const invalid of [
          { ...body, role: 'ADMIN' },
          { ...body, newPassword: 'short' },
          { ...body, recoveryCode: 'bad' },
        ]) {
          assert.equal((await send(resetPath, invalid)).status, 400)
        }
        await denied(await reset(name(), recoveryCode))
        const manager = name()
        await prisma.account.create({
          data: { username: manager, role: 'ADMIN', passwordHash },
        })
        await denied(await reset(manager, recoveryCode))
        assert.equal((await regenerate(await login(manager))).status, 403)
        await prisma.account.update({
          where: { username },
          data: { disabledAt: new Date() },
        })
        await denied(await reset(username, recoveryCode))
        await prisma.account.update({
          where: { username },
          data: { disabledAt: null },
        })
        await readCode(await reset(username, recoveryCode))
      },
    )

    await t.test(
      'existing customers can enroll but logout during password verification cancels issuance',
      async (step) => {
        const username = name()
        await prisma.account.create({ data: { username, passwordHash } })
        const first = await login(username)
        const second = await login(username)
        const verify = passwords.verifyPassword
        const check = step.mock.method(
          passwords,
          'verifyPassword',
          async (value: string, stored: string | null) => {
            assert.equal((await send('/auth/logout', {}, first)).status, 204)
            return verify(value, stored)
          },
        )
        assert.equal((await regenerate(first)).status, 401)
        check.mock.restore()
        assert.ok(!(await account(username)).recoveryCodeHash)
        await readCode(await regenerate(second))
      },
    )

    await t.test(
      'replacing the code cancels an in-progress reset with the previous code',
      async (step) => {
        const { username, recoveryCode } = await register()
        const cookie = await login(username)
        const hash = passwords.hashPassword
        let replacement = ''
        const hashing = step.mock.method(
          passwords,
          'hashPassword',
          async (value: string) => {
            replacement = await readCode(await regenerate(cookie))
            return hash(value)
          },
        )
        await denied(await reset(username, recoveryCode))
        hashing.mock.restore()
        assert.equal((await me(cookie)).status, 200)
        await login(username)
        await readCode(await reset(username, replacement))
      },
    )

    await t.test(
      'regeneration shares the login budget for current password checks',
      async () => {
        const { username } = await register()
        const cookie = await login(username)
        for (let i = 0; i < 5; i++) {
          assert.equal((await regenerate(cookie, randomUUID())).status, 401)
        }
        assert.equal(
          (await send('/auth/login', { username, password })).status,
          429,
        )
        assert.equal((await regenerate(cookie)).status, 429)
        t.mock.timers.tick(60_000)
        await readCode(await regenerate(cookie))
      },
    )

    await t.test(
      'failed recovery attempts are throttled without blocking password login',
      async () => {
        const { username, recoveryCode } = await register()
        for (let i = 0; i < 5; i++)
          await denied(await reset(username, randomBytes(16).toString('hex')))
        assert.equal(
          (await reset(username.toUpperCase(), recoveryCode)).status,
          429,
        )
        await login(username)
        t.mock.timers.tick(60_000)
        for (let i = 0; i < 30; i++)
          await denied(await reset(name(), recoveryCode))
        assert.equal((await reset(username, recoveryCode)).status, 429)
        t.mock.timers.tick(60_000)
        await readCode(await reset(username, recoveryCode))
      },
    )
  },
)
