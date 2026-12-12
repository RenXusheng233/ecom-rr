import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import Stripe from 'stripe'
import type { StripeRefundSnapshot } from '../src/modules/checkout/stripe-checkout.gateway'

test(
  'syncs Stripe refunds through the durable webhook inbox',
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
    const { StripeRefundService } =
      require('../dist/modules/payments/stripe-refund.service.js') as typeof import('../src/modules/payments/stripe-refund.service')
    const { StripeWebhookWorker } =
      require('../dist/modules/payments/stripe-webhook.worker.js') as typeof import('../src/modules/payments/stripe-webhook.worker')
    const secret = `whsec_${randomUUID()}`
    process.env.STRIPE_WEBHOOK_SECRET = secret
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const gateway = app.get(StripeCheckoutGateway)
    const processor = app.get(StripeRefundService)
    const userId = `refund-test-${randomUUID()}`
    const sandboxAccountId = 'acct_refund_test'
    const eventIds: string[] = []
    const refunds = new Map<string, StripeRefundSnapshot>()
    t.mock.method(gateway, 'getSandboxAccountId', async () => sandboxAccountId)
    t.mock.method(gateway, 'retrieveRefund', async (id: string) => {
      const refund = refunds.get(id)
      assert.ok(refund)
      return refund
    })
    t.after(async () => {
      try {
        await prisma.stripeRefund.deleteMany({ where: { order: { userId } } })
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

    async function createOrder(
      stripePaymentIntentId = `pi_${randomUUID()}`,
      stripeAccountId = sandboxAccountId,
    ) {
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
          requestHash: 'refund-test',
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

    function makeRefund(
      stripePaymentIntentId: string,
      amount: number,
      status: string,
    ) {
      const refund = {
        id: `re_${randomUUID()}`,
        stripePaymentIntentId,
        amount,
        status,
        currency: 'usd',
      }
      refunds.set(refund.id, refund)
      return refund
    }

    function send(event: object) {
      const payload = JSON.stringify(event)
      return fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': Stripe.webhooks.generateTestHeaderString({
            secret,
            payload,
          }),
        },
        body: payload,
      })
    }

    function inboxEvent(id: string) {
      return prisma.stripeWebhookInboxEvent.findUniqueOrThrow({ where: { id } })
    }

    async function deliver(
      refund: StripeRefundSnapshot,
      type = 'refund.created',
      { replay = false, ageSeconds = 0 } = {},
    ) {
      const id = `evt_${randomUUID()}`
      eventIds.push(id)
      const event = {
        id,
        object: 'event',
        livemode: false,
        type,
        created: Math.floor(Date.now() / 1000) - ageSeconds,
        data: { object: { id: refund.id, object: 'refund', amount: 1 } },
      }
      assert.equal((await send(event)).status, 200)
      if (replay) assert.equal((await send(event)).status, 200)
      return inboxEvent(id)
    }

    async function dueAgain(id: string) {
      return prisma.stripeWebhookInboxEvent.update({
        where: { id },
        data: { nextAttemptAt: new Date(0) },
      })
    }

    function refundState(id: string) {
      return prisma.stripeRefund.findUniqueOrThrow({ where: { id } })
    }

    async function refundedAmount(orderId: string) {
      const { _sum } = await prisma.stripeRefund.aggregate({
        where: { orderId, status: 'succeeded' },
        _sum: { amount: true },
      })
      return _sum.amount ?? 0n
    }

    await t.test(
      'requires signed refund events to carry a refund ID',
      async () => {
        const id = `evt_${randomUUID()}`
        eventIds.push(id)
        const response = await send({
          id,
          object: 'event',
          livemode: false,
          type: 'refund.updated',
          created: Math.floor(Date.now() / 1000),
          data: { object: { id: 'not_a_refund', object: 'charge' } },
        })
        assert.equal(response.status, 400)
        assert.equal(
          await prisma.stripeWebhookInboxEvent.count({ where: { id } }),
          0,
        )
      },
    )

    await t.test(
      'dispatches and counts multiple successful refunds once',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder()
        const first = makeRefund(stripePaymentIntentId, 1500, 'succeeded')
        const firstEvent = await deliver(first, 'refund.created', {
          replay: true,
        })
        assert.equal(firstEvent.stripeRefundId, first.id)
        assert.equal(firstEvent.stripeSessionId, null)
        const worker = app.get(StripeWebhookWorker)
        try {
          await worker.start()
        } finally {
          await worker.onModuleDestroy()
        }
        assert.equal((await inboxEvent(firstEvent.id)).status, 'PROCESSED')
        assert.equal(await refundedAmount(order.id), 1500n)

        const repeated = await deliver(first, 'refund.updated', {
          ageSeconds: 60,
        })
        const rest = makeRefund(stripePaymentIntentId, 3500, 'succeeded')
        const secondEvent = await deliver(rest)
        await Promise.all([
          processor.processEvent(repeated),
          processor.processEvent(secondEvent),
        ])
        assert.equal(await refundedAmount(order.id), 5000n)
        assert.equal(
          await prisma.stripeRefund.count({ where: { orderId: order.id } }),
          2,
        )
        assert.equal(
          (await prisma.order.findUniqueOrThrow({ where: { id: order.id } }))
            .amountTotal,
          5000n,
        )
      },
    )

    await t.test(
      'records pending, failed, and canceled refunds without counting them',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder()
        const pending = makeRefund(stripePaymentIntentId, 1000, 'pending')
        await processor.processEvent(await deliver(pending))
        assert.equal((await refundState(pending.id)).status, 'pending')

        pending.status = 'failed'
        const failed = await deliver(pending, 'refund.failed')
        const late = await deliver(pending, 'refund.created', {
          ageSeconds: 60,
        })
        await processor.processEvent(failed)
        await processor.processEvent(late)
        assert.equal((await refundState(pending.id)).status, 'failed')

        const canceled = makeRefund(stripePaymentIntentId, 1000, 'canceled')
        await processor.processEvent(await deliver(canceled, 'refund.updated'))
        assert.equal((await refundState(canceled.id)).status, 'canceled')
        assert.equal(await refundedAmount(order.id), 0n)
      },
    )

    await t.test(
      'retries a lookup overtaken by a newer refund write',
      async (t) => {
        const { order, stripePaymentIntentId } = await createOrder()
        const refund = makeRefund(stripePaymentIntentId, 2000, 'pending')
        const older = await deliver(refund)
        const newer = await deliver(refund, 'refund.updated')
        let lookupStarted!: () => void
        let releaseLookup!: (value: StripeRefundSnapshot) => void
        const started = new Promise<void>((resolve) => {
          lookupStarted = resolve
        })
        const release = new Promise<StripeRefundSnapshot>((resolve) => {
          releaseLookup = resolve
        })
        const lookup = t.mock.method(gateway, 'retrieveRefund', () => {
          if (lookup.mock.callCount() === 0) {
            lookupStarted()
            return release
          }
          return Promise.resolve(refund)
        })
        const oldProcessing = processor.processEvent(older)
        await Promise.race([started, oldProcessing])
        const stale = { ...refund }
        try {
          refund.status = 'succeeded'
          await processor.processEvent(newer)
          assert.equal((await refundState(refund.id)).status, 'succeeded')
        } finally {
          releaseLookup(stale)
          await oldProcessing
          lookup.mock.restore()
        }
        const retry = await inboxEvent(older.id)
        assert.equal(retry.status, 'PENDING')
        assert.equal(retry.lastError, 'REFUND_STATE_CHANGED')
        assert.equal(await refundedAmount(order.id), 2000n)
        await processor.processEvent(await dueAgain(older.id))
        assert.equal((await inboxEvent(older.id)).status, 'PROCESSED')
        assert.equal(await refundedAmount(order.id), 2000n)
      },
    )

    await t.test(
      'commits refund and processed event together after a failed write',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder()
        const refund = makeRefund(stripePaymentIntentId, 1500, 'succeeded')
        const event = await deliver(refund)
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
        const interruptedProcessor = new StripeRefundService(
          faultyPrisma as unknown as InstanceType<typeof PrismaService>,
          gateway,
        )
        await interruptedProcessor.processEvent(event)
        assert.equal(
          await prisma.stripeRefund.count({ where: { orderId: order.id } }),
          0,
        )
        const pending = await inboxEvent(event.id)
        assert.equal(pending.status, 'PENDING')
        assert.equal(pending.lastError, 'REFUND_TRANSACTION_FAILED')
        assert.ok(pending.nextAttemptAt > event.nextAttemptAt)

        await processor.processEvent(await dueAgain(event.id))
        assert.equal((await inboxEvent(event.id)).status, 'PROCESSED')
        assert.equal(await refundedAmount(order.id), 1500n)
      },
    )

    await t.test(
      'retries a refund until its order is linked and flags unmatched refunds for review',
      async () => {
        const paymentIntentId = `pi_${randomUUID()}`
        const early = makeRefund(paymentIntentId, 1000, 'succeeded')
        const event = await deliver(early)
        await processor.processEvent(event)
        const pending = await inboxEvent(event.id)
        assert.equal(pending.status, 'PENDING')
        assert.equal(pending.lastError, 'REFUND_ORDER_NOT_LINKED')

        const { order } = await createOrder(paymentIntentId)
        await processor.processEvent(await dueAgain(event.id))
        assert.equal((await inboxEvent(event.id)).status, 'PROCESSED')
        assert.equal(await refundedAmount(order.id), 1000n)

        const unmatched = makeRefund(`pi_${randomUUID()}`, 1000, 'succeeded')
        const unmatchedEvent = await deliver(unmatched)
        await prisma.stripeWebhookInboxEvent.update({
          where: { id: unmatchedEvent.id },
          data: { attemptCount: 5 },
        })
        await processor.processEvent(await dueAgain(unmatchedEvent.id))
        const review = await inboxEvent(unmatchedEvent.id)
        assert.equal(review.status, 'NEEDS_REVIEW')
        assert.equal(review.lastError, 'REFUND_ORDER_NOT_LINKED')
        assert.equal(review.stripeRefundId, unmatched.id)
      },
    )

    await t.test(
      'flags a refund for an order in a different Stripe sandbox',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder(
          undefined,
          'acct_other_sandbox',
        )
        const refund = makeRefund(stripePaymentIntentId, 1000, 'succeeded')
        const event = await deliver(refund)
        await processor.processEvent(event)
        const review = await inboxEvent(event.id)
        assert.equal(review.status, 'NEEDS_REVIEW')
        assert.equal(review.lastError, 'REFUND_ORDER_MISMATCH')
        assert.equal(
          await prisma.stripeRefund.count({ where: { orderId: order.id } }),
          0,
        )
      },
    )

    await t.test(
      'serializes successful refunds so the total cannot exceed the order amount',
      async () => {
        const { order, stripePaymentIntentId } = await createOrder()
        const first = await deliver(
          makeRefund(stripePaymentIntentId, 3000, 'succeeded'),
        )
        const second = await deliver(
          makeRefund(stripePaymentIntentId, 3000, 'succeeded'),
        )
        await Promise.all([
          processor.processEvent(first),
          processor.processEvent(second),
        ])
        assert.equal(await refundedAmount(order.id), 3000n)
        const events = await Promise.all([
          inboxEvent(first.id),
          inboxEvent(second.id),
        ])
        assert.deepEqual(events.map(({ status }) => status).sort(), [
          'NEEDS_REVIEW',
          'PROCESSED',
        ])
        assert.equal(
          events.find(({ status }) => status === 'NEEDS_REVIEW')?.lastError,
          'REFUND_TOTAL_EXCEEDS_ORDER',
        )
      },
    )
  },
)
