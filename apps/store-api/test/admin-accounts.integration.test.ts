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
    const emails: string[] = []
    function email() {
      const address = randomUUID() + '@example.test'
      emails.push(address)
      return address
    }
    t.after(async () => {
      try {
        await prisma.account.deleteMany({ where: { email: { in: emails } } })
      } finally {
        await prisma.$disconnect()
      }
    })
    const { runAdminCommand } = await import('../prisma/admin-accounts.js')
    const { verifyPassword, hashPassword } =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const password = randomUUID()
    const passwordHash = await hashPassword(password)
    const verified = { emailVerifiedAt: new Date(), passwordHash }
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
    const existing = async (address: string) =>
      prisma.account.findUniqueOrThrow({ where: { email: address } })
    const owner = email()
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
        assert.equal(await prisma.account.count({ where: { email: owner } }), 0)
        await run('create', owner, password, password, 'CREATE')
        const admin = await existing(owner)
        assert.equal(admin.role, 'ADMIN')
        assert.ok(admin.emailVerifiedAt)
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
        const unverified = email()
        const disabled = email()
        const noPassword = email()
        await prisma.account.createMany({
          data: [
            { email: unverified, passwordHash },
            { email: disabled, ...verified, disabledAt: new Date() },
            { email: noPassword, emailVerifiedAt: new Date() },
          ],
        })
        await assert.rejects(run('invalid'), /command/)
        await assert.rejects(run('promote', email(), 'PROMOTE'), /not found/)
        for (const address of [unverified, disabled, noPassword]) {
          await assert.rejects(
            run('promote', address, 'PROMOTE'),
            /verified|disabled|password/,
          )
          assert.equal((await existing(address)).role, 'CUSTOMER')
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
        const address = email()
        const account = await prisma.account.create({
          data: { email: address, ...verified },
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
        await assert.rejects(run('promote', address, 'yes'), /cancelled/)
        assert.equal((await existing(address)).role, 'CUSTOMER')
        assert.equal(await sessions(), 1)
        await run('promote', address.toUpperCase(), 'PROMOTE')
        assert.equal((await existing(address)).role, 'ADMIN')
        assert.equal(await sessions(), 0)
        await addSession('ADMIN')
        await addSession('STOREFRONT')
        await run('demote', address, 'DEMOTE')
        assert.equal((await existing(address)).role, 'CUSTOMER')
        assert.equal(await sessions(), 0)
        assert.equal((await existing(owner)).role, 'ADMIN')
      },
    )
    await t.test(
      'concurrent demotions preserve one active, verified admin',
      {
        skip:
          initialAdmins > 0 &&
          'Run with an isolated database without existing admins',
      },
      async () => {
        const second = email()
        await prisma.account.createMany({
          data: [
            { email: second, ...verified, role: 'ADMIN' },
            {
              email: email(),
              ...verified,
              role: 'ADMIN',
              disabledAt: new Date(),
            },
            { email: email(), passwordHash, role: 'ADMIN' },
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
            where: { email: { in: [owner, second] }, role: 'ADMIN' },
          }),
          1,
        )
      },
    )
  },
)
