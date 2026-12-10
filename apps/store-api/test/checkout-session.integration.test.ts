import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { HttpException } from '@nestjs/common'
import type Stripe from 'stripe'
import type { StripeCheckoutSession } from '../src/modules/checkout/stripe-checkout.gateway'

test(
  'persists and reuses a checkout attempt before calling Stripe',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const { CheckoutSessionService } =
      require('../dist/modules/checkout/checkout-session.service.js') as typeof import('../src/modules/checkout/checkout-session.service')
    const { CheckoutPricingService } =
      require('../dist/modules/checkout/checkout-pricing.service.js') as typeof import('../src/modules/checkout/checkout-pricing.service')
    const { StripeCheckoutGateway } =
      require('../dist/modules/checkout/stripe-checkout.gateway.js') as typeof import('../src/modules/checkout/stripe-checkout.gateway')

    const app = await createStoreApp({ logger: false })
    await app.init()
    const prisma = app.get(PrismaService)
    const checkout = app.get(CheckoutSessionService)
    const gateway = app.get(StripeCheckoutGateway)
    const userId = `checkout-test-${randomUUID()}`
    const product = await prisma.product.create({
      data: {
        name: 'Checkout Session Test Shirt',
        shortDescription:
          'A temporary product for the checkout integration test.',
        description: 'A gray shirt for testing checkout attempt retries.',
        price: 25,
        sizes: ['m', 'l'],
        colors: ['gray'],
        images: { gray: '/products/1g.png' },
        categorySlug: 'clothing',
      },
    })
    t.after(async () => {
      try {
        await prisma.checkoutAttempt.deleteMany({ where: { userId } })
        await prisma.product.delete({ where: { id: product.id } })
      } finally {
        await app.close()
      }
    })

    type StripeRequest = Stripe.Checkout.SessionCreateParams
    const sessions = new Map<string, StripeCheckoutSession>()
    const requests = new Map<string, StripeRequest>()
    let createCalls = 0
    let loseResponse = false
    let invalidStripeRequest = false
    let sandboxAccountId = 'acct_checkout_original_fixture'
    t.mock.method(gateway, 'getSandboxAccountId', async () => sandboxAccountId)
    t.mock.method(
      gateway,
      'getReturnUrl',
      () => 'http://localhost:3002/return?session_id={CHECKOUT_SESSION_ID}',
    )
    t.mock.method(
      gateway,
      'create',
      async (params: StripeRequest, key: string) => {
        createCalls += 1
        const persisted = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: params.metadata?.checkoutAttemptId as string },
        })
        assert.equal(key, `checkout-session:${persisted.id}:v1`)
        assert.deepEqual(persisted.stripeRequest, params)
        if (invalidStripeRequest) {
          throw Object.assign(new Error('Invalid Stripe request'), {
            type: 'StripeInvalidRequestError',
            statusCode: 400,
          })
        }
        const existing = sessions.get(key)
        if (existing) {
          assert.deepEqual(params, requests.get(key))
          return { ...existing, status: 'open' }
        }
        const amountTotal = (params.line_items ?? []).reduce(
          (sum, item) => sum + item.price_data!.unit_amount! * item.quantity!,
          0,
        )
        const session: StripeCheckoutSession = {
          id: `cs_test_${randomUUID()}`,
          clientSecret: 'checkout_test_secret',
          amountTotal,
          currency: 'usd',
          status: 'open',
          livemode: false,
        }
        requests.set(key, params)
        sessions.set(key, session)
        if (loseResponse) {
          loseResponse = false
          throw Object.assign(new Error('Connection interrupted'), {
            type: 'StripeConnectionError',
          })
        }
        return session
      },
    )
    t.mock.method(gateway, 'retrieve', async (id: string) => {
      const session = [...sessions.values()].find((entry) => entry.id === id)
      assert.ok(session)
      return session
    })

    const item = {
      productId: String(product.id),
      quantity: 1,
      selectedSize: 'm',
      selectedColor: 'gray',
    }
    const input = {
      userId,
      clientRequestId: randomUUID(),
      request: { cart: [item, item] },
    }
    const rejectsWith = (
      promise: Promise<unknown>,
      status: number,
      code: string,
    ) =>
      assert.rejects(promise, (error: unknown) => {
        assert.ok(error instanceof HttpException)
        assert.equal(error.getStatus(), status)
        assert.equal(
          (error.getResponse() as { error: { code: string } }).error.code,
          code,
        )
        return true
      })

    await t.test(
      'freezes the price before Stripe and reuses equivalent carts across retries',
      async () => {
        loseResponse = true
        await rejectsWith(
          checkout.createOrResume(input),
          503,
          'CHECKOUT_CREATION_RETRYABLE',
        )
        const pending = await prisma.checkoutAttempt.findFirstOrThrow({
          where: { userId },
        })
        assert.equal(pending.stripeSessionId, null)
        assert.equal(pending.amountTotal, 5000n)

        await prisma.product.update({
          where: { id: product.id },
          data: { price: 27 },
        })
        const retry = await checkout.createOrResume({
          ...input,
          request: { cart: [{ ...item, quantity: 2 }] },
        })
        assert.equal(retry.checkoutAttemptId, pending.id)
        assert.equal(retry.amountTotal, 5000)
        assert.equal(sessions.size, 1)
        const callsAfterRetry = createCalls
        assert.deepEqual(await checkout.createOrResume(input), retry)
        assert.equal(createCalls, callsAfterRetry)

        await rejectsWith(
          checkout.createOrResume({ ...input, request: { cart: [item] } }),
          409,
          'IDEMPOTENCY_KEY_REUSED',
        )
        const fresh = await checkout.createOrResume({
          ...input,
          clientRequestId: randomUUID(),
        })
        assert.equal(fresh.amountTotal, 5400)
        assert.equal(sessions.size, 2)
        const lineItem = requests.get(
          `checkout-session:${fresh.checkoutAttemptId}:v1`,
        )?.line_items?.[0]
        assert.equal(lineItem?.price_data?.unit_amount, 2700)
        assert.equal(lineItem?.quantity, 2)
      },
    )

    await t.test(
      'concurrent requests create one attempt and one external session',
      async () => {
        const request = { ...input, clientRequestId: randomUUID() }
        const previousSessions = sessions.size
        const results = await Promise.all([
          checkout.createOrResume(request),
          checkout.createOrResume(request),
        ])
        assert.deepEqual(results[0], results[1])
        assert.equal(
          await prisma.checkoutAttempt.count({
            where: { userId, clientRequestId: request.clientRequestId },
          }),
          1,
        )
        assert.equal(sessions.size, previousSessions + 1)
      },
    )

    await t.test(
      'stops retrying unknown old requests and distinguishes confirmed expiry',
      async () => {
        const request = { ...input, clientRequestId: randomUUID() }
        loseResponse = true
        await rejectsWith(
          checkout.createOrResume(request),
          503,
          'CHECKOUT_CREATION_RETRYABLE',
        )
        const where = {
          userId_clientRequestId: {
            userId,
            clientRequestId: request.clientRequestId,
          },
        }
        const attempt = await prisma.checkoutAttempt.update({
          where,
          data: { createdAt: new Date(0) },
        })
        const callsBeforeRecovery = createCalls
        await rejectsWith(
          checkout.createOrResume(request),
          503,
          'CHECKOUT_RECONCILIATION_REQUIRED',
        )
        assert.equal(createCalls, callsBeforeRecovery)
        assert.equal(attempt.stripeSessionId, null)

        const confirmed = await checkout.createOrResume({
          ...input,
          clientRequestId: randomUUID(),
        })
        const existing = sessions.get(
          `checkout-session:${confirmed.checkoutAttemptId}:v1`,
        )
        assert.ok(existing)
        existing.status = 'expired'
        const persisted = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: confirmed.checkoutAttemptId },
        })
        await rejectsWith(
          checkout.createOrResume({
            ...input,
            clientRequestId: persisted.clientRequestId,
          }),
          409,
          'CHECKOUT_SESSION_EXPIRED',
        )
      },
    )

    await t.test(
      'checks live session status after recovering a cached creation result',
      async () => {
        const request = { ...input, clientRequestId: randomUUID() }
        loseResponse = true
        await rejectsWith(
          checkout.createOrResume(request),
          503,
          'CHECKOUT_CREATION_RETRYABLE',
        )
        const where = {
          userId_clientRequestId: {
            userId,
            clientRequestId: request.clientRequestId,
          },
        }
        const attempt = await prisma.checkoutAttempt.findUniqueOrThrow({
          where,
        })
        const session = sessions.get(`checkout-session:${attempt.id}:v1`)
        assert.ok(session)
        session.status = 'expired'

        await rejectsWith(
          checkout.createOrResume(request),
          409,
          'CHECKOUT_SESSION_EXPIRED',
        )
        const persisted = await prisma.checkoutAttempt.findUniqueOrThrow({
          where,
        })
        assert.equal(persisted.stripeSessionId, session.id)
      },
    )

    await t.test('rejects a retry in a different Stripe sandbox', async () => {
      const request = { ...input, clientRequestId: randomUUID() }
      loseResponse = true
      await rejectsWith(
        checkout.createOrResume(request),
        503,
        'CHECKOUT_CREATION_RETRYABLE',
      )
      const previousCalls = createCalls
      sandboxAccountId = 'acct_checkout_other_fixture'
      try {
        await rejectsWith(
          checkout.createOrResume(request),
          503,
          'CHECKOUT_SANDBOX_MISMATCH',
        )
        assert.equal(createCalls, previousCalls)
      } finally {
        sandboxAccountId = 'acct_checkout_original_fixture'
      }
      const confirmation = await checkout.createOrResume(request)
      assert.equal(confirmation.amountTotal, 5400)
    })

    await t.test(
      'recovers when Stripe creates the Session and the local confirmation fails',
      async () => {
        const request = { ...input, clientRequestId: randomUUID() }
        const previousSessions = sessions.size
        let fail = true
        const interruptedDatabase = prisma.$extends({
          query: {
            checkoutAttempt: {
              updateMany({ args, query }) {
                if (!fail) return query(args)
                fail = false
                throw new Error('Local confirmation interrupted')
              },
            },
          },
        })
        const interruptedCheckout = new CheckoutSessionService(
          interruptedDatabase as unknown as InstanceType<typeof PrismaService>,
          app.get(CheckoutPricingService),
          gateway,
        )

        await rejectsWith(
          interruptedCheckout.createOrResume(request),
          503,
          'CHECKOUT_CREATION_RETRYABLE',
        )
        const where = {
          userId_clientRequestId: {
            userId,
            clientRequestId: request.clientRequestId,
          },
        }
        assert.equal(
          (await prisma.checkoutAttempt.findUniqueOrThrow({ where }))
            .stripeSessionId,
          null,
        )
        const recovered = await checkout.createOrResume(request)
        assert.equal(
          (await prisma.checkoutAttempt.findUniqueOrThrow({ where }))
            .stripeSessionId,
          recovered.stripeSessionId,
        )
        assert.equal(sessions.size, previousSessions + 1)
      },
    )

    await t.test(
      'rejects live Stripe credentials before any network request',
      async () => {
        const previousKey = process.env.STORE_STRIPE_TEST_SECRET_KEY
        process.env.STORE_STRIPE_TEST_SECRET_KEY = 'sk_live_checkout_fixture'
        try {
          const realGateway = new StripeCheckoutGateway()
          await rejectsWith(
            realGateway.getSandboxAccountId(),
            503,
            'CHECKOUT_NOT_CONFIGURED',
          )
        } finally {
          if (previousKey === undefined)
            delete process.env.STORE_STRIPE_TEST_SECRET_KEY
          else process.env.STORE_STRIPE_TEST_SECRET_KEY = previousKey
        }
      },
    )

    await t.test(
      'rejects carts outside Stripe limits and treats invalid Stripe parameters as definitive',
      async () => {
        const previousCalls = createCalls
        const previousAttempts = await prisma.checkoutAttempt.count({
          where: { userId },
        })
        for (const request of [
          { cart: [{ ...item, quantity: 40_000 }] },
          {
            cart: Array.from({ length: 101 }, (_, index) => ({
              ...item,
              productId: String(1_000_000 + index),
            })),
          },
        ]) {
          await rejectsWith(
            checkout.createOrResume({
              userId,
              clientRequestId: randomUUID(),
              request,
            }),
            400,
            'CHECKOUT_LIMIT_EXCEEDED',
          )
        }
        assert.equal(createCalls, previousCalls)
        assert.equal(
          await prisma.checkoutAttempt.count({ where: { userId } }),
          previousAttempts,
        )

        invalidStripeRequest = true
        try {
          await rejectsWith(
            checkout.createOrResume({
              ...input,
              clientRequestId: randomUUID(),
            }),
            422,
            'CHECKOUT_CREATION_FAILED',
          )
        } finally {
          invalidStripeRequest = false
        }
      },
    )
  },
)
