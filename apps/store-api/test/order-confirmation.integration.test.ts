import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import Stripe from 'stripe'
import type { Prisma } from '../src/generated/prisma/client'
import type { StripeCheckoutConfirmation } from '../src/modules/checkout/stripe-checkout.gateway'

test(
  'confirms orders from the durable Stripe webhook inbox',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const { CatalogService } =
      require('../dist/modules/catalog/catalog.service.js') as typeof import('../src/modules/catalog/catalog.service')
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
    const processor = app.get(StripeOrderConfirmationService)
    const userId = `order-test-${randomUUID()}`
    const eventIds: string[] = []
    const productIds: number[] = []
    const secret = `whsec_${randomUUID()}`
    const previousSecret = process.env.STRIPE_WEBHOOK_SECRET
    process.env.STRIPE_WEBHOOK_SECRET = secret
    t.after(async () => {
      if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET
      else process.env.STRIPE_WEBHOOK_SECRET = previousSecret
      try {
        await prisma.order.deleteMany({ where: { userId } })
        await prisma.checkoutAttempt.deleteMany({ where: { userId } })
        await prisma.stripeWebhookInboxEvent.deleteMany({
          where: { id: { in: eventIds } },
        })
        await prisma.product.deleteMany({ where: { id: { in: productIds } } })
      } finally {
        await app.close()
      }
    })
    await app.listen(0, '127.0.0.1')

    const accountId = 'acct_confirmation_test'
    const items = [
      {
        productId: '1',
        name: 'Original Shirt',
        unitAmount: 2500,
        quantity: 2,
        selectedSize: 'm',
        selectedColor: 'gray',
      },
    ]
    const sessions = new Map<string, StripeCheckoutConfirmation>()
    const failedLookups = new Set<string>()
    t.mock.method(gateway, 'getSandboxAccountId', async () => accountId)
    t.mock.method(gateway, 'retrieveForConfirmation', async (id: string) => {
      if (failedLookups.delete(id)) throw new Error('Simulated Stripe timeout')
      const session = sessions.get(id)
      if (!session)
        throw Object.assign(new Error('Session not found'), {
          statusCode: 404,
          code: 'resource_missing',
        })
      return session
    })

    async function checkout({
      bindSession = true,
      stripeAccountId = accountId,
      itemsSnapshot = items,
    } = {}) {
      const stripeSessionId = `cs_test_${randomUUID()}`
      const attempt = await prisma.checkoutAttempt.create({
        data: {
          id: randomUUID(),
          userId,
          clientRequestId: randomUUID(),
          requestHash: 'test',
          amountTotal: 5000,
          currency: 'usd',
          itemsSnapshot,
          stripeRequest: {},
          stripeAccountId,
          stripeSessionId: bindSession ? stripeSessionId : null,
        },
      })
      const session: StripeCheckoutConfirmation = {
        id: stripeSessionId,
        stripePaymentIntentId: `pi_${randomUUID()}`,
        checkoutAttemptId: attempt.id,
        clientReferenceId: attempt.id,
        amountTotal: 5000,
        currency: 'usd',
        mode: 'payment',
        paymentStatus: 'paid',
        livemode: false,
      }
      sessions.set(stripeSessionId, session)
      return { attempt, session }
    }

    async function deliver(
      sessionId: string,
      eventType = 'checkout.session.completed',
    ) {
      const id = `evt_${randomUUID()}`
      eventIds.push(id)
      const payload = JSON.stringify({
        id,
        type: eventType,
        object: 'event',
        created: Math.floor(Date.now() / 1000),
        livemode: false,
        data: { object: { id: sessionId, object: 'checkout.session' } },
      })
      const response = await fetch(`${await app.getUrl()}/webhooks/stripe`, {
        method: 'POST',
        body: payload,
        headers: {
          'Content-Type': 'application/json',
          'Stripe-Signature': Stripe.webhooks.generateTestHeaderString({
            payload,
            secret,
          }),
        },
      })
      assert.equal(response.status, 200)
      return prisma.stripeWebhookInboxEvent.findUniqueOrThrow({ where: { id } })
    }

    // Never let a test worker pick up unrelated webhooks from the local database.
    function fixtureWorker(eventId: string) {
      const fixtureDatabase = prisma.$extends({
        query: {
          stripeWebhookInboxEvent: {
            findMany({ args, query }) {
              return query({
                ...args,
                where: { ...args.where, id: eventId },
              })
            },
          },
        },
      })
      const workerPrisma = fixtureDatabase as unknown as InstanceType<
        typeof PrismaService
      >
      const restarted = new StripeOrderConfirmationService(
        workerPrisma,
        gateway,
      )
      return new StripeWebhookWorker(
        workerPrisma,
        restarted,
        app.get(StripeRefundService),
        app.get(StripeDisputeService),
      )
    }

    await t.test(
      'Vercel retries pending orders without duplicating a completed checkout',
      async () => {
        const { attempt, session } = await checkout()
        const event = await deliver(session.id)
        const worker = app.get(StripeWebhookWorker)
        failedLookups.add(session.id)
        const retry = await worker.processById(event.id)
        assert.ok(retry && retry.getTime() > Date.now())
        assert.deepEqual(await worker.processById(event.id), retry)
        assert.equal(
          await prisma.order.count({
            where: { checkoutAttemptId: attempt.id },
          }),
          0,
        )
        await prisma.stripeWebhookInboxEvent.update({
          where: { id: event.id },
          data: { nextAttemptAt: new Date(0) },
        })
        await Promise.all([
          worker.processById(event.id),
          worker.processById(event.id),
        ])
        assert.equal(await worker.processById(event.id), null)
        assert.equal(
          await prisma.order.count({
            where: { checkoutAttemptId: attempt.id },
          }),
          1,
        )
      },
    )

    await t.test(
      'Vercel recovery requires a secret and handles stranded work even without queue delivery',
      async (testContext) => {
        const { attempt, session } = await checkout()
        const event = await deliver(session.id)
        const worker = fixtureWorker(event.id)
        testContext.mock.method(
          app.get(StripeWebhookWorker),
          'recoverOverdue',
          () => worker.recoverOverdue(),
        )
        const key = randomUUID()
        const recover = async (token: string) =>
          (
            await fetch((await app.getUrl()) + '/internal/stripe/recover', {
              method: 'POST',
              headers: { authorization: 'Bearer ' + token },
            })
          ).status
        const previous = {
          vercel: process.env.VERCEL,
          secret: process.env.CRON_SECRET,
        }
        try {
          delete process.env.VERCEL
          process.env.CRON_SECRET = key
          assert.equal(await recover(key), 404)
          process.env.VERCEL = '1'
          delete process.env.CRON_SECRET
          assert.equal(await recover('undefined'), 403)
          process.env.CRON_SECRET = key
          assert.equal(await recover('wrong'), 403)
          assert.equal(await recover(key), 200)
          assert.equal(
            await prisma.order.count({
              where: { checkoutAttemptId: attempt.id },
            }),
            0,
          )
          await prisma.stripeWebhookInboxEvent.update({
            where: { id: event.id },
            data: { nextAttemptAt: new Date(0) },
          })
          assert.equal(await recover(key), 200)
          assert.equal(
            await prisma.order.count({
              where: { checkoutAttemptId: attempt.id },
            }),
            1,
          )
        } finally {
          if (previous.vercel === undefined) delete process.env.VERCEL
          else process.env.VERCEL = previous.vercel
          if (previous.secret === undefined) delete process.env.CRON_SECRET
          else process.env.CRON_SECRET = previous.secret
        }
      },
    )

    await t.test(
      'records one order at the saved price when two events are processed concurrently',
      async () => {
        const product = await prisma.product.create({
          data: {
            name: 'Order confirmation test shirt',
            shortDescription: 'A local checkout test product.',
            description: 'Temporary order confirmation fixture.',
            price: 25,
            sizes: ['m'],
            colors: ['gray'],
            images: { gray: '/products/1g.png' },
            categorySlug: 'clothing',
          },
        })
        productIds.push(product.id)
        const snapshot = [
          { ...items[0]!, productId: String(product.id), name: product.name },
        ]
        const { attempt, session } = await checkout({
          bindSession: false,
          itemsSnapshot: snapshot,
        })
        const edited = await app
          .get(CatalogService)
          .updateProduct(product.id, { price: 27 })
        assert.equal(edited.price, 27)
        const completed = await deliver(session.id)
        const paid = await deliver(
          session.id,
          'checkout.session.async_payment_succeeded',
        )
        await Promise.all([
          processor.processEvent(completed),
          processor.processEvent(paid),
          processor.processEvent(completed),
        ])
        const orders = await prisma.order.findMany({
          where: { checkoutAttemptId: attempt.id },
        })
        assert.equal(orders.length, 1)
        assert.equal(orders[0]?.userId, userId)
        assert.equal(orders[0]?.amountTotal, 5000n)
        assert.equal(orders[0]?.currency, 'usd')
        assert.deepEqual(orders[0]?.itemsSnapshot, snapshot)
        const savedAttempt = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: attempt.id },
        })
        assert.equal(savedAttempt.stripeSessionId, session.id)
        assert.equal(
          savedAttempt.stripePaymentIntentId,
          session.stripePaymentIntentId,
        )
        assert.equal(
          await prisma.stripeWebhookInboxEvent.count({
            where: { id: { in: [completed.id, paid.id] }, status: 'PROCESSED' },
          }),
          2,
        )
      },
    )

    await t.test(
      'flags an already linked PaymentIntent and never replaces its original link',
      async () => {
        const original = await checkout()
        const originalIntent = original.session.stripePaymentIntentId
        await processor.processEvent(await deliver(original.session.id))
        const candidate = await checkout()
        candidate.session.stripePaymentIntentId = originalIntent
        const duplicate = await deliver(candidate.session.id)
        await processor.processEvent(duplicate)

        original.session.stripePaymentIntentId = `pi_${randomUUID()}`
        const mismatch = await deliver(original.session.id)
        await processor.processEvent(mismatch)
        for (const [event, reason] of [
          [duplicate, 'STRIPE_PAYMENT_INTENT_ALREADY_BOUND'],
          [mismatch, 'STRIPE_PAYMENT_INTENT_MISMATCH'],
        ] as const) {
          const saved = await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
            where: { id: event.id },
          })
          assert.equal(saved.status, 'NEEDS_REVIEW')
          assert.equal(saved.lastError, reason)
        }

        const linked = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: original.attempt.id },
          include: { order: true },
        })
        const unlinked = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: candidate.attempt.id },
          include: { order: true },
        })
        assert.equal(linked.stripePaymentIntentId, originalIntent)
        assert.ok(linked.order)
        assert.equal(unlinked.stripePaymentIntentId, null)
        assert.equal(unlinked.order, null)
      },
    )

    await t.test(
      'keeps a verified paid order and flags a missing PaymentIntent for review',
      async () => {
        const { attempt, session } = await checkout()
        session.stripePaymentIntentId = null
        const event = await deliver(session.id)
        await processor.processEvent(event)
        const savedEvent =
          await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
            where: { id: event.id },
          })
        assert.equal(savedEvent.status, 'NEEDS_REVIEW')
        assert.equal(savedEvent.lastError, 'MISSING_STRIPE_PAYMENT_INTENT')
        const savedAttempt = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: attempt.id },
          include: { order: true },
        })
        assert.equal(savedAttempt.stripePaymentIntentId, null)
        assert.ok(savedAttempt.order)
      },
    )

    await t.test(
      'records the confirmation instant when the database session uses a non-UTC timezone',
      async () => {
        const { attempt, session } = await checkout()
        const event = await deliver(session.id)
        let transactionTimezone: string | undefined
        const timezonePrisma = new Proxy(prisma, {
          get(target, property) {
            if (property !== '$transaction')
              return Reflect.get(target, property)
            return (work: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
              target.$transaction(async (tx) => {
                await tx.$executeRaw`SET LOCAL TIME ZONE 'Asia/Shanghai'`
                const [row] = await tx.$queryRaw<
                  { zone: string }[]
                >`SELECT current_setting('TimeZone') AS zone`
                transactionTimezone = row?.zone
                return work(tx)
              })
          },
        })
        const timezoneProcessor = new StripeOrderConfirmationService(
          timezonePrisma,
          gateway,
        )
        const startedAt = Date.now()
        await timezoneProcessor.processEvent(event)
        assert.equal(transactionTimezone, 'Asia/Shanghai')
        const order = await prisma.order.findUniqueOrThrow({
          where: { checkoutAttemptId: attempt.id },
        })
        assert.ok(order.confirmedAt.getTime() >= startedAt)
        assert.ok(order.confirmedAt.getTime() <= Date.now())
      },
    )

    await t.test(
      'waits for delayed payment and confirms when Stripe reports paid',
      async () => {
        const { attempt, session } = await checkout()
        session.paymentStatus = 'unpaid'
        const completed = await deliver(session.id)
        await processor.processEvent(completed)
        assert.equal(
          await prisma.order.count({
            where: { checkoutAttemptId: attempt.id },
          }),
          0,
        )
        const paid = await deliver(
          session.id,
          'checkout.session.async_payment_succeeded',
        )
        await processor.processEvent(paid)
        const retry = await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
          where: { id: paid.id },
        })
        assert.equal(retry.status, 'PENDING')
        assert.equal(retry.attemptCount, 1)
        session.paymentStatus = 'paid'
        const due = await prisma.stripeWebhookInboxEvent.update({
          where: { id: paid.id },
          data: { nextAttemptAt: new Date(0) },
        })
        await processor.processEvent(due)
        assert.equal(
          await prisma.order.count({
            where: { checkoutAttemptId: attempt.id },
          }),
          1,
        )
      },
    )

    await t.test(
      'records mismatched payment amounts and accounts for review',
      async () => {
        const wrongAmount = await checkout()
        wrongAmount.session.amountTotal = 5400
        const wrongAccount = await checkout({
          stripeAccountId: 'acct_other_test',
        })
        for (const { attempt, session } of [wrongAmount, wrongAccount]) {
          const event = await deliver(session.id)
          await processor.processEvent(event)
          assert.equal(
            await prisma.order.count({
              where: { checkoutAttemptId: attempt.id },
            }),
            0,
          )
          assert.equal(
            (
              await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
                where: { id: event.id },
              })
            ).status,
            'NEEDS_REVIEW',
          )
        }
      },
    )

    await t.test(
      'sends missing or already bound Stripe Sessions to review',
      async () => {
        const missing = await deliver(`cs_test_${randomUUID()}`)
        await processor.processEvent(missing)
        const owner = await checkout()
        const candidate = await checkout({ bindSession: false })
        sessions.set(owner.session.id, {
          ...candidate.session,
          id: owner.session.id,
        })
        const conflict = await deliver(owner.session.id)
        await processor.processEvent(conflict)

        for (const event of [missing, conflict]) {
          const saved = await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
            where: { id: event.id },
          })
          assert.equal(saved.status, 'NEEDS_REVIEW')
          assert.equal(saved.attemptCount, 0)
        }
        const stillBound = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { stripeSessionId: owner.session.id },
        })
        assert.equal(stillBound.id, owner.attempt.id)
        assert.equal(
          await prisma.order.count({
            where: {
              checkoutAttemptId: {
                in: [owner.attempt.id, candidate.attempt.id],
              },
            },
          }),
          0,
        )
      },
    )

    await t.test(
      'a fresh worker picks up a saved event after a Stripe timeout',
      async () => {
        const { attempt, session } = await checkout()
        const event = await deliver(session.id)
        failedLookups.add(session.id)
        await processor.processEvent(event)
        const pending = await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
          where: { id: event.id },
        })
        assert.equal(pending.status, 'PENDING')
        assert.equal(pending.lastError, 'STRIPE_LOOKUP_FAILED')
        assert.ok(pending.nextAttemptAt > pending.receivedAt)
        await prisma.stripeWebhookInboxEvent.update({
          where: { id: event.id },
          data: { nextAttemptAt: new Date(0) },
        })

        const worker = fixtureWorker(event.id)
        try {
          await worker.start()
        } finally {
          await worker.onModuleDestroy()
        }
        assert.equal(
          await prisma.order.count({
            where: { checkoutAttemptId: attempt.id },
          }),
          1,
        )
        assert.equal(
          (
            await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
              where: { id: event.id },
            })
          ).status,
          'PROCESSED',
        )
      },
    )

    await t.test(
      'rolls back the order and payment link when marking the webhook processed fails, then recovers',
      async () => {
        const { attempt, session } = await checkout({ bindSession: false })
        const event = await deliver(session.id)
        const writeFailure = prisma.$extends({
          query: {
            stripeWebhookInboxEvent: {
              update({ args, query }) {
                if (
                  args.where.id === event.id &&
                  args.data.status === 'PROCESSED'
                )
                  throw new Error('Simulated inbox update failure')
                return query(args)
              },
            },
          },
        })
        const interrupted = new StripeOrderConfirmationService(
          writeFailure as unknown as InstanceType<typeof PrismaService>,
          gateway,
        )
        await interrupted.processEvent(event)
        assert.equal(
          await prisma.order.count({
            where: { checkoutAttemptId: attempt.id },
          }),
          0,
        )
        const interruptedAttempt =
          await prisma.checkoutAttempt.findUniqueOrThrow({
            where: { id: attempt.id },
          })
        assert.equal(interruptedAttempt.stripeSessionId, null)
        assert.equal(interruptedAttempt.stripePaymentIntentId, null)
        const retry = await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
          where: { id: event.id },
        })
        assert.equal(retry.status, 'PENDING')
        assert.equal(retry.attemptCount, 1)
        const due = await prisma.stripeWebhookInboxEvent.update({
          where: { id: event.id },
          data: { nextAttemptAt: new Date(0) },
        })
        await processor.processEvent(due)
        assert.equal(
          await prisma.order.count({
            where: { checkoutAttemptId: attempt.id },
          }),
          1,
        )
        const recoveredAttempt = await prisma.checkoutAttempt.findUniqueOrThrow(
          {
            where: { id: attempt.id },
          },
        )
        assert.equal(
          recoveredAttempt.stripePaymentIntentId,
          session.stripePaymentIntentId,
        )
      },
    )
  },
)
