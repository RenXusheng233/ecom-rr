import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import test from 'node:test'

test(
  'stores accounts and scoped sessions in PostgreSQL',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const prisma = new PrismaService()
    const email = () => `auth-${randomUUID()}@example.test`
    const storefrontSession = (accountId: string) => ({
      accountId,
      tokenHash: randomBytes(32),
      scope: 'STOREFRONT' as const,
      expiresAt: new Date(Date.now() + 60_000),
    })
    const accountIds: string[] = []
    t.after(async () => {
      try {
        if (accountIds.length) {
          await prisma.account.deleteMany({ where: { id: { in: accountIds } } })
        }
      } finally {
        await prisma.$disconnect()
      }
    })

    await t.test(
      'defaults to a customer and requires a unique canonical email',
      async () => {
        const address = email()
        const account = await prisma.account.create({
          data: { email: address },
        })
        accountIds.push(account.id)
        assert.equal(account.role, 'CUSTOMER')
        assert.equal(account.emailVerifiedAt, null)
        assert.equal(account.passwordHash, null)
        assert.equal(account.disabledAt, null)
        await assert.rejects(
          prisma.account.create({ data: { email: address } }),
          { code: 'P2002' },
        )
        for (const invalid of [address.toUpperCase(), ` ${address}`, '']) {
          await assert.rejects(
            prisma.account.create({ data: { email: invalid } }),
            /Account_email_canonical/,
          )
        }
      },
    )

    await t.test(
      'keeps an existing checkout owner ID when importing an account',
      async () => {
        const userId = `user_${randomUUID()}`
        const clientRequestId = randomUUID()
        const attempt = await prisma.checkoutAttempt.create({
          data: {
            id: randomUUID(),
            userId,
            clientRequestId,
            requestHash: 'auth-schema-test',
            amountTotal: 1000n,
            currency: 'usd',
            itemsSnapshot: [],
            stripeRequest: {},
          },
        })
        try {
          const account = await prisma.account.create({
            data: { id: userId, email: email() },
          })
          accountIds.push(account.id)
          const retry = await prisma.checkoutAttempt.findUniqueOrThrow({
            where: {
              userId_clientRequestId: { userId: account.id, clientRequestId },
            },
          })
          assert.equal(retry.id, attempt.id)
        } finally {
          await prisma.checkoutAttempt.delete({ where: { id: attempt.id } })
        }
      },
    )

    await t.test(
      'separates storefront and Admin sessions for the same account',
      async () => {
        const account = await prisma.account.create({
          data: { email: email(), role: 'ADMIN' },
        })
        accountIds.push(account.id)
        const session = storefrontSession(account.id)
        const shop = await prisma.authSession.create({ data: session })
        await assert.rejects(
          prisma.authSession.create({ data: { ...session, scope: 'ADMIN' } }),
          { code: 'P2002' },
        )
        const admin = await prisma.authSession.create({
          data: { ...session, scope: 'ADMIN', tokenHash: randomBytes(32) },
        })
        assert.equal(admin.scope, 'ADMIN')
        assert.deepEqual(admin.expiresAt, session.expiresAt)
        await prisma.authSession.update({
          where: { id: admin.id },
          data: { revokedAt: new Date() },
        })
        const remaining = await prisma.authSession.findMany({
          where: { accountId: account.id, revokedAt: null },
          select: { id: true, scope: true },
        })
        assert.deepEqual(remaining, [{ id: shop.id, scope: 'STOREFRONT' }])
        await prisma.account.delete({ where: { id: account.id } })
        assert.equal(
          await prisma.authSession.count({ where: { accountId: account.id } }),
          0,
        )
      },
    )

    await t.test(
      'rejects orphaned sessions, malformed digests and invalid expiry times',
      async () => {
        const account = await prisma.account.create({
          data: { email: email() },
        })
        accountIds.push(account.id)
        const session = storefrontSession(account.id)
        await assert.rejects(
          prisma.authSession.create({
            data: { ...session, accountId: randomUUID() },
          }),
          { code: 'P2003' },
        )
        await assert.rejects(
          prisma.authSession.create({
            data: { ...session, tokenHash: randomBytes(31) },
          }),
          /AuthSession_tokenHash_length/,
        )
        await assert.rejects(
          prisma.authSession.create({
            data: { ...session, expiresAt: new Date(0) },
          }),
          /AuthSession_expiry/,
        )
      },
    )
  },
)
