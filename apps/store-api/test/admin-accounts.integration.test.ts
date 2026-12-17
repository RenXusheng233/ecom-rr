import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'

test(
  'operator account commands',
  {
    skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required',
  },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const prisma = new PrismaService()
    const usernames: string[] = []
    function username() {
      const name = randomUUID().slice(0, 24)
      usernames.push(name)
      return name
    }
    t.after(async () => {
      try {
        await prisma.account.deleteMany({
          where: { username: { in: usernames } },
        })
      } finally {
        await prisma.$disconnect()
      }
    })
    const { runAdminCommand } = await import('../prisma/admin-accounts.js')
    const { verifyPassword, hashPassword } =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const password = randomUUID()
    const passwordHash = await hashPassword(password)
    const verified = {
      email: randomUUID() + '@example.test',
      emailVerifiedAt: new Date(),
      passwordHash,
    }
    const initialAdmins = await prisma.account.count({
      where: { role: 'ADMIN', disabledAt: null },
    })
    function run(action: string, ...answers: string[]) {
      return runAdminCommand(prisma, action, async () => {
        const answer = answers.shift()
        assert.ok(answer !== undefined, 'unexpected prompt')
        return answer
      })
    }
    const existing = async (name: string) =>
      prisma.account.findUniqueOrThrow({ where: { username: name } })
    const owner = username()
    await t.test(
      'requires confirmation and matching passwords before provisioning',
      async () => {
        await assert.rejects(
          run('create', owner, password, randomUUID()),
          /match/,
        )
        await assert.rejects(
          run('create', owner, password, password, 'no'),
          /cancelled/,
        )
        assert.equal(
          await prisma.account.count({ where: { username: owner } }),
          0,
        )
        await run('create', owner, password, password, 'CREATE')
        const admin = await existing(owner)
        assert.equal(admin.role, 'ADMIN')
        assert.equal(admin.email, null)
        assert.equal(admin.emailVerifiedAt, null)
        assert.ok(await verifyPassword(password, admin.passwordHash))
        await assert.rejects(
          run('create', owner, randomUUID(), password),
          /match|exists/,
        )
        await assert.rejects(
          run('create', owner, password, password, 'CREATE'),
          /exists/,
        )
        assert.deepEqual(await existing(owner), admin)
      },
    )
    await t.test(
      'refuses unknown commands, cancellation and ineligible accounts',
      async () => {
        await assert.rejects(run('create', 'admin'), /username/)
        await assert.rejects(run('promote', 'user@example.test'), /username/)
        const unverified = username()
        const disabled = username()
        const noPassword = username()
        await prisma.account.createMany({
          data: [
            { username: unverified, passwordHash },
            { username: disabled, passwordHash, disabledAt: new Date() },
            {
              username: noPassword,
              email: randomUUID() + '@example.test',
              emailVerifiedAt: new Date(),
            },
          ],
        })
        await assert.rejects(run('invalid'), /command/)
        await assert.rejects(run('promote', username(), 'PROMOTE'), /not found/)
        for (const name of [unverified, disabled, noPassword]) {
          await assert.rejects(
            run('promote', name, 'PROMOTE'),
            /verified|disabled|password/,
          )
          assert.equal((await existing(name)).role, 'CUSTOMER')
        }
        await assert.rejects(
          run('create', unverified, password, password, 'CREATE'),
          /exists/,
        )
        assert.equal((await existing(unverified)).emailVerifiedAt, null)
      },
    )
    await t.test(
      'only changes the confirmed account and revokes sessions in both scopes',
      async () => {
        const name = username()
        const account = await prisma.account.create({
          data: {
            username: name,
            ...verified,
            recoveryCodeHash: randomBytes(32),
            recoveryCodeUpdatedAt: new Date(),
          },
        })
        const sessions = async () =>
          prisma.authSession.count({
            where: { accountId: account.id, revokedAt: null },
          })
        const addSession = (scope: 'STOREFRONT' | 'ADMIN') =>
          prisma.authSession.create({
            data: {
              scope,
              accountId: account.id,
              tokenHash: randomBytes(32),
              expiresAt: new Date(Date.now() + 60000),
            },
          })
        await addSession('STOREFRONT')
        await assert.rejects(run('promote', name, 'yes'), /cancelled/)
        assert.equal((await existing(name)).role, 'CUSTOMER')
        assert.equal(await sessions(), 1)
        await run('promote', name.toUpperCase(), 'PROMOTE')
        assert.equal((await existing(name)).role, 'ADMIN')
        assert.ok(!(await existing(name)).recoveryCodeHash)
        assert.equal((await existing(name)).recoveryCodeUpdatedAt, null)
        assert.equal(await sessions(), 0)
        await addSession('ADMIN')
        await addSession('STOREFRONT')
        await run('demote', name, 'DEMOTE')
        assert.equal((await existing(name)).role, 'CUSTOMER')
        assert.ok(!(await existing(name)).recoveryCodeHash)
        assert.equal(await sessions(), 0)
        assert.equal((await existing(owner)).role, 'ADMIN')
      },
    )
    await t.test(
      'only the confirmed CLI reset changes an active administrator password and revokes both scopes',
      async () => {
        const target = await existing(owner)
        const replacement = randomUUID()
        for (const scope of ['ADMIN', 'STOREFRONT'] as const) {
          await prisma.authSession.create({
            data: {
              scope,
              accountId: target.id,
              tokenHash: randomBytes(32),
              expiresAt: new Date(Date.now() + 60_000),
            },
          })
        }
        const reset = (name: string, confirmation = 'RESET') =>
          run('reset-password', name, replacement, replacement, confirmation)
        const remaining = () =>
          prisma.authSession.count({
            where: { accountId: target.id, revokedAt: null },
          })
        await assert.rejects(reset(owner, 'no'), /cancelled/)
        await assert.rejects(
          run('reset-password', owner, replacement, randomUUID()),
          /match/,
        )
        assert.equal(await remaining(), 2)
        assert.ok((await existing(owner)).passwordHash === target.passwordHash)
        const customer = username()
        const disabled = username()
        await prisma.account.createMany({
          data: [
            { username: customer, passwordHash },
            {
              username: disabled,
              role: 'ADMIN',
              passwordHash,
              disabledAt: new Date(),
            },
          ],
        })
        for (const name of [customer, disabled]) {
          await assert.rejects(reset(name), /administrator/)
          assert.ok((await existing(name)).passwordHash === passwordHash)
        }
        await reset(owner)
        assert.equal(await remaining(), 0)
        const updated = await existing(owner)
        assert.equal(updated.role, 'ADMIN')
        assert.ok(await verifyPassword(replacement, updated.passwordHash))
      },
    )
    await t.test(
      'cannot re-promote a demoted CLI administrator without a verified email',
      async () => {
        const name = username()
        await run('create', name, password, password, 'CREATE')
        await run('demote', name, 'DEMOTE')
        await assert.rejects(run('promote', name, 'PROMOTE'), /verified email/)
        assert.equal((await existing(name)).role, 'CUSTOMER')
      },
    )
    await t.test(
      'concurrent demotions preserve one active administrator with a password',
      {
        skip:
          initialAdmins > 0 &&
          'Run with an isolated database without existing admins',
      },
      async () => {
        const second = username()
        await prisma.account.createMany({
          data: [
            { username: second, passwordHash, role: 'ADMIN' },
            {
              username: username(),
              passwordHash,
              role: 'ADMIN',
              disabledAt: new Date(),
            },
            { username: username(), role: 'ADMIN' },
            {
              username: username(),
              email: randomUUID() + '@example.test',
              passwordHash,
              role: 'ADMIN',
            },
          ],
        })
        const results = await Promise.allSettled([
          run('demote', owner, 'DEMOTE'),
          run('demote', second, 'DEMOTE'),
        ])
        assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
        const failure = results.find((r) => r.status === 'rejected')
        assert.match(failure?.reason.message, /last active/)
        assert.equal(
          await prisma.account.count({
            where: { username: { in: [owner, second] }, role: 'ADMIN' },
          }),
          1,
        )
      },
    )
  },
)
