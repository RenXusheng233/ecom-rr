import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import type { StripeCheckoutConfirmation } from '../src/modules/checkout/stripe-checkout.gateway'

test(
  'previews and backfills only verified Store API orders',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const { StripeCheckoutGateway } =
      require('../dist/modules/checkout/stripe-checkout.gateway.js') as typeof import('../src/modules/checkout/stripe-checkout.gateway')
    const { backfillPaymentIntents } =
      require('../dist/modules/payments/payment-intent-backfill.js') as typeof import('../src/modules/payments/payment-intent-backfill')
    const prisma = new PrismaService()
    const gateway = new StripeCheckoutGateway()
    const userId = `payment-link-test-${randomUUID()}`
    const sandboxAccountId = 'acct_backfill_test'
    const sessions = new Map<string, StripeCheckoutConfirmation>()
    const lookedUpSessions: string[] = []

    t.after(async () => {
      try {
        await prisma.order.deleteMany({ where: { userId } })
        await prisma.checkoutAttempt.deleteMany({ where: { userId } })
      } finally {
        await prisma.$disconnect()
      }
    })
    t.mock.method(gateway, 'getSandboxAccountId', async () => sandboxAccountId)
    t.mock.method(gateway, 'retrieveForConfirmation', async (id: string) => {
      lookedUpSessions.push(id)
      const session = sessions.get(id)
      if (!session) throw new Error('Simulated Stripe lookup failure')
      return session
    })

    async function createCheckout({
      order = true,
      stripeAccountId = sandboxAccountId,
      existingIntentId,
    }: {
      order?: boolean
      stripeAccountId?: string
      existingIntentId?: string
    } = {}) {
      const id = randomUUID()
      const stripeSessionId = `cs_test_${randomUUID()}`
      const amountTotal = 5000n
      const currency = 'usd'
      const session: StripeCheckoutConfirmation = {
        id: stripeSessionId,
        stripePaymentIntentId: existingIntentId ?? `pi_${randomUUID()}`,
        checkoutAttemptId: id,
        clientReferenceId: id,
        amountTotal: Number(amountTotal),
        currency,
        mode: 'payment',
        paymentStatus: 'paid',
        livemode: false,
      }
      await prisma.checkoutAttempt.create({
        data: {
          id,
          userId,
          clientRequestId: randomUUID(),
          requestHash: 'payment-link-test',
          amountTotal,
          currency,
          itemsSnapshot: [],
          stripeRequest: {},
          stripeAccountId,
          stripeSessionId,
          stripePaymentIntentId: existingIntentId,
          order: order
            ? { create: { userId, amountTotal, currency, itemsSnapshot: [] } }
            : undefined,
        },
      })
      sessions.set(stripeSessionId, session)
      return { id, session }
    }

    const valid = await createCheckout()
    const noOrder = await createCheckout({ order: false })
    const otherSandbox = await createCheckout({
      stripeAccountId: 'acct_other_sandbox',
    })
    const wrongAmount = await createCheckout()
    wrongAmount.session.amountTotal = 6000
    const wrongReference = await createCheckout()
    wrongReference.session.clientReferenceId = randomUUID()
    const missingIntent = await createCheckout()
    missingIntent.session.stripePaymentIntentId = null
    const linkedIntent = `pi_${randomUUID()}`
    const alreadyLinked = await createCheckout({
      existingIntentId: linkedIntent,
    })
    const conflicting = await createCheckout()
    conflicting.session.stripePaymentIntentId = linkedIntent
    const duplicateFirst = await createCheckout()
    const duplicateSecond = await createCheckout()
    duplicateSecond.session.stripePaymentIntentId =
      duplicateFirst.session.stripePaymentIntentId
    const unavailable = await createCheckout()
    sessions.delete(unavailable.session.id)

    const readLink = async (id: string) => {
      const checkout = await prisma.checkoutAttempt.findUniqueOrThrow({
        where: { id },
        select: { stripePaymentIntentId: true },
      })
      return checkout.stripePaymentIntentId
    }

    const preview = await backfillPaymentIntents(prisma, gateway)
    assert.equal(preview.wouldLink, 2)
    assert.equal(preview.linked, 0)
    assert.equal(preview.needsReview, 6)
    assert.equal(preview.lookupFailed, 1)
    assert.equal(await readLink(valid.id), null)
    for (const checkout of [noOrder, otherSandbox, alreadyLinked]) {
      assert.ok(!lookedUpSessions.includes(checkout.session.id))
    }

    const applied = await backfillPaymentIntents(prisma, gateway, {
      apply: true,
    })
    assert.equal(applied.linked, 2)
    assert.equal(applied.needsReview, preview.needsReview)
    assert.equal(await readLink(valid.id), valid.session.stripePaymentIntentId)
    assert.equal(await readLink(alreadyLinked.id), linkedIntent)
    const duplicateLinks = await Promise.all([
      readLink(duplicateFirst.id),
      readLink(duplicateSecond.id),
    ])
    assert.equal(duplicateLinks.filter(Boolean).length, 1)
    assert.ok(
      duplicateLinks.includes(duplicateFirst.session.stripePaymentIntentId),
    )
    for (const checkout of [
      noOrder,
      otherSandbox,
      wrongAmount,
      wrongReference,
      missingIntent,
      conflicting,
      unavailable,
    ]) {
      assert.equal(await readLink(checkout.id), null)
    }
    assert.equal(
      (await backfillPaymentIntents(prisma, gateway, { apply: true })).linked,
      0,
    )
  },
)
