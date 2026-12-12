import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import Stripe from 'stripe'
import type { StripeDisputeSnapshot } from '../src/modules/checkout/stripe-checkout.gateway'

test(
  'syncs Stripe disputes through the PostgreSQL webhook inbox',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const { StripeCheckoutGateway } =
      require('../dist/modules/checkout/stripe-checkout.gateway.js') as typeof import('../src/modules/checkout/stripe-checkout.gateway')
    const { StripeDisputeService } =
      require('../dist/modules/payments/stripe-dispute.service.js') as typeof import('../src/modules/payments/stripe-dispute.service')
    const { StripeOrderConfirmationService } =
      require('../dist/modules/payments/stripe-order-confirmation.service.js') as typeof import('../src/modules/payments/stripe-order-confirmation.service')
    const { StripeRefundService } =
      require('../dist/modules/payments/stripe-refund.service.js') as typeof import('../src/modules/payments/stripe-refund.service')
    const { StripeWebhookWorker } =
      require('../dist/modules/payments/stripe-webhook.worker.js') as typeof import('../src/modules/payments/stripe-webhook.worker')

    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const gateway = app.get(StripeCheckoutGateway)
    const processor = app.get(StripeDisputeService)
    const userId = `dispute-test-${randomUUID()}`
    const sandboxAccountId = 'acct_dispute_test'
    const disputes = new Map<string, StripeDisputeSnapshot>()
    const eventIds: string[] = []
    const secret = `whsec_${randomUUID()}`
    const previousSecret = process.env.STRIPE_WEBHOOK_SECRET
    process.env.STRIPE_WEBHOOK_SECRET = secret

    t.mock.method(gateway, 'getSandboxAccountId', async () => sandboxAccountId)
    t.mock.method(gateway, 'retrieveDispute', async (id: string) => {
      const dispute = disputes.get(id)
      assert.ok(dispute)
      return { ...dispute }
    })
    t.after(async () => {
      if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET
      else process.env.STRIPE_WEBHOOK_SECRET = previousSecret
      try {
        await prisma.stripeDispute.deleteMany({ where: { order: { userId } } })
        await prisma.order.deleteMany({ where: { userId } })
        await prisma.checkoutAttempt.deleteMany({ where: { userId } })
        await prisma.stripeWebhookInboxEvent.deleteMany({
          where: { id: { in: eventIds } },
        })
      } finally {
        await app.close()
      }
    })
    await app.listen(0, '127.0.0.1')
    const endpoint = `${await app.getUrl()}/webhooks/stripe`

    async function createOrder({
      stripePaymentIntentId = `pi_${randomUUID()}`,
      stripeAccountId = sandboxAccountId,
    } = {}) {
      const order = {
        userId,
        amountTotal: 5000n,
        currency: 'usd',
        itemsSnapshot: [],
      }
      const attempt = await prisma.checkoutAttempt.create({
        data: {
          ...order,
          id: randomUUID(),
          clientRequestId: randomUUID(),
          requestHash: 'dispute-test',
          stripeRequest: {},
          stripeAccountId,
          stripePaymentIntentId,
          order: { create: order },
        },
        include: { order: true },
      })
      assert.ok(attempt.order)
      return { order: attempt.order, stripePaymentIntentId }
    }

    function makeDispute(
      stripePaymentIntentId: string,
      status = 'needs_response',
    ) {
      const dispute = {
        id: `du_${randomUUID()}`,
        stripePaymentIntentId,
        status,
        created: Math.floor(Date.now() / 1000),
        livemode: false,
      }
      disputes.set(dispute.id, dispute)
      return dispute
    }

    function inboxEvent(id: string) {
      return prisma.stripeWebhookInboxEvent.findUniqueOrThrow({ where: { id } })
    }

    async function deliver(
      dispute: StripeDisputeSnapshot,
      {
        id = `evt_${randomUUID()}`,
        type = 'charge.dispute.created',
        replay = false,
        created = Math.floor(Date.now() / 1000),
      } = {},
    ) {
      eventIds.push(id)
      const payload = JSON.stringify({
        id,
        object: 'event',
        livemode: false,
        type,
        created,
        data: {
          object: {
            id: dispute.id,
            object: 'dispute',
            status: 'needs_response',
          },
        },
      })
      const send = () =>
        fetch(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'stripe-signature': Stripe.webhooks.generateTestHeaderString({
              payload,
              secret,
            }),
          },
          body: payload,
        })
      assert.equal((await send()).status, 200)
      if (replay) assert.equal((await send()).status, 200)
      return inboxEvent(id)
    }

    function disputeState(id: string) {
      return prisma.stripeDispute.findUniqueOrThrow({ where: { id } })
    }

    function retryNow(id: string) {
      return prisma.stripeWebhookInboxEvent.update({
        where: { id },
        data: { nextAttemptAt: new Date(0) },
      })
    }

    await t.test(
      'tracks the current Stripe status through opening, update, and closure',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder()
        const dispute = makeDispute(stripePaymentIntentId)
        const created = await deliver(dispute, { replay: true })
        assert.equal(created.stripeDisputeId, dispute.id)
        const fixtureDatabase = prisma.$extends({
          query: {
            stripeWebhookInboxEvent: {
              findMany({ args, query }) {
                return query({
                  ...args,
                  where: { ...args.where, id: created.id },
                })
              },
            },
          },
        })
        const worker = new StripeWebhookWorker(
          fixtureDatabase as unknown as InstanceType<typeof PrismaService>,
          app.get(StripeOrderConfirmationService),
          app.get(StripeRefundService),
          processor,
        )
        try {
          await worker.start()
        } finally {
          await worker.onModuleDestroy()
        }
        const opened = await disputeState(dispute.id)
        assert.equal(opened.orderId, order.id)
        assert.equal(opened.status, 'needs_response')
        assert.equal((await inboxEvent(created.id)).status, 'PROCESSED')

        dispute.status = 'under_review'
        const updated = await deliver(dispute, {
          type: 'charge.dispute.updated',
        })
        await processor.processEvent(updated)
        assert.equal((await disputeState(dispute.id)).status, 'under_review')

        dispute.status = 'won'
        const closed = await deliver(dispute, { type: 'charge.dispute.closed' })
        await processor.processEvent(closed)
        const late = await deliver(dispute, {
          type: 'charge.dispute.updated',
          created: dispute.created - 60,
        })
        await processor.processEvent(late)
        assert.equal((await disputeState(dispute.id)).status, 'won')
        assert.equal(
          await prisma.stripeDispute.count({ where: { orderId: order.id } }),
          1,
        )
        assert.equal((await inboxEvent(closed.id)).status, 'PROCESSED')
        assert.equal((await inboxEvent(late.id)).status, 'PROCESSED')
      },
    )

    await t.test(
      'recovers a previously recorded dispute event on a signed resend',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder()
        for (const reviewBeforeReplay of [false, true]) {
          const dispute = makeDispute(stripePaymentIntentId)
          const id = `evt_${randomUUID()}`
          eventIds.push(id)
          const original = await prisma.stripeWebhookInboxEvent.create({
            data: {
              id,
              eventType: 'charge.dispute.created',
              stripeCreatedAt: new Date(dispute.created * 1000),
            },
          })
          if (reviewBeforeReplay) {
            await processor.processEvent(original)
            assert.equal((await inboxEvent(id)).status, 'NEEDS_REVIEW')
          }
          const replay = { id, created: dispute.created }
          const recovered = await deliver(dispute, replay)
          assert.equal(recovered.stripeDisputeId, dispute.id)

          await processor.processEvent(original)
          assert.equal((await inboxEvent(id)).status, 'PENDING')
          await processor.processEvent(recovered)
          assert.equal((await disputeState(dispute.id)).orderId, order.id)
          assert.equal((await deliver(dispute, replay)).status, 'PROCESSED')
        }
      },
    )

    await t.test(
      'retries a stale concurrent lookup after a newer dispute status is saved',
      async (t) => {
        const { stripePaymentIntentId } = await createOrder()
        const dispute = makeDispute(stripePaymentIntentId)
        const older = await deliver(dispute)
        const newer = await deliver(dispute, { type: 'charge.dispute.closed' })
        let lookupStarted!: () => void
        let releaseLookup!: (value: StripeDisputeSnapshot) => void
        const started = new Promise<void>((resolve) => {
          lookupStarted = resolve
        })
        const release = new Promise<StripeDisputeSnapshot>((resolve) => {
          releaseLookup = resolve
        })
        const stale = { ...dispute }
        const lookup = t.mock.method(gateway, 'retrieveDispute', async () => {
          if (lookup.mock.callCount() === 0) {
            lookupStarted()
            return release
          }
          return { ...dispute }
        })
        const pending = processor.processEvent(older)
        await Promise.race([started, pending])
        try {
          dispute.status = 'lost'
          await processor.processEvent(newer)
        } finally {
          releaseLookup(stale)
          await pending
          lookup.mock.restore()
        }

        const retry = await inboxEvent(older.id)
        assert.equal(retry.status, 'PENDING')
        assert.equal(retry.lastError, 'DISPUTE_STATE_CHANGED')
        assert.equal((await disputeState(dispute.id)).status, 'lost')
        await processor.processEvent(await retryNow(older.id))
        assert.equal((await inboxEvent(older.id)).status, 'PROCESSED')
        assert.equal((await disputeState(dispute.id)).status, 'lost')
      },
    )

    await t.test(
      'rolls back a status update if marking the event processed fails',
      async () => {
        const { stripePaymentIntentId } = await createOrder()
        const dispute = makeDispute(stripePaymentIntentId, 'under_review')
        await processor.processEvent(await deliver(dispute))
        dispute.status = 'lost'
        const event = await deliver(dispute, { type: 'charge.dispute.closed' })
        const faultyPrisma = prisma.$extends({
          query: {
            stripeWebhookInboxEvent: {
              update({ args, query }) {
                if (
                  args.where.id === event.id &&
                  args.data.status === 'PROCESSED'
                ) {
                  throw new Error('Simulated inbox write failure')
                }
                return query(args)
              },
            },
          },
        })
        const interrupted = new StripeDisputeService(
          faultyPrisma as unknown as InstanceType<typeof PrismaService>,
          gateway,
        )
        await interrupted.processEvent(event)
        assert.equal((await disputeState(dispute.id)).status, 'under_review')
        const retry = await inboxEvent(event.id)
        assert.equal(retry.status, 'PENDING')
        assert.equal(retry.lastError, 'DISPUTE_TRANSACTION_FAILED')
        assert.ok(retry.nextAttemptAt > event.nextAttemptAt)

        await processor.processEvent(await retryNow(event.id))
        assert.equal((await disputeState(dispute.id)).status, 'lost')
        assert.equal((await inboxEvent(event.id)).status, 'PROCESSED')
      },
    )

    await t.test(
      'retries an early dispute and flags one that never matches an order',
      async () => {
        const stripePaymentIntentId = `pi_${randomUUID()}`
        const early = makeDispute(stripePaymentIntentId)
        const event = await deliver(early)
        await processor.processEvent(event)
        assert.equal((await inboxEvent(event.id)).status, 'PENDING')
        assert.equal(
          (await inboxEvent(event.id)).lastError,
          'DISPUTE_ORDER_NOT_LINKED',
        )
        const { order } = await createOrder({ stripePaymentIntentId })
        await processor.processEvent(await retryNow(event.id))
        assert.equal((await disputeState(early.id)).orderId, order.id)
        assert.equal((await inboxEvent(event.id)).status, 'PROCESSED')

        const unmatched = makeDispute(`pi_${randomUUID()}`)
        const unmatchedEvent = await deliver(unmatched)
        await prisma.stripeWebhookInboxEvent.update({
          where: { id: unmatchedEvent.id },
          data: { attemptCount: 5 },
        })
        await processor.processEvent(await retryNow(unmatchedEvent.id))
        const issue = await inboxEvent(unmatchedEvent.id)
        assert.equal(issue.status, 'NEEDS_REVIEW')
        assert.equal(issue.stripeDisputeId, unmatched.id)
      },
    )

    await t.test(
      'flags a dispute matched to a different Stripe sandbox',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder({
          stripeAccountId: 'acct_other_sandbox',
        })
        const event = await deliver(makeDispute(stripePaymentIntentId))
        await processor.processEvent(event)
        const issue = await inboxEvent(event.id)
        assert.equal(issue.status, 'NEEDS_REVIEW')
        assert.equal(issue.lastError, 'DISPUTE_ORDER_MISMATCH')
        assert.equal(
          await prisma.stripeDispute.count({ where: { orderId: order.id } }),
          0,
        )
      },
    )
  },
)
