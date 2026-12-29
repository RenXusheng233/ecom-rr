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
    await prisma.account.create({
      data: { id: userId, username: randomUUID().slice(0, 20) },
    })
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
        await prisma.order.deleteMany({ where: { userId } })
        await prisma.checkoutAttempt.deleteMany({ where: { userId } })
        await prisma.account.delete({ where: { id: userId } })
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
    t.mock.method(gateway, 'retrieveForStatus', async (id: string) => {
      const session = [...sessions.values()].find((entry) => entry.id === id)!
      const attempt = await prisma.checkoutAttempt.findUniqueOrThrow({
        where: { stripeSessionId: id },
      })
      return {
        ...session,
        checkoutAttemptId: attempt.id,
        clientReferenceId: attempt.id,
        mode: 'payment',
        paymentStatus: 'unpaid',
        stripePaymentIntentId: null,
        intentStatus: null,
        hasPaymentError: false,
      }
    })
    const input = {
      source: 'cart' as const,
      userId,
      clientRequestId: randomUUID(),
      request: { cart: [item, item] },
    }
    const separateCart = (quantity: number) => ({
      ...input,
      clientRequestId: randomUUID(),
      request: { cart: [{ ...item, quantity }] },
    })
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
          source: 'buy-now',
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
        const request = separateCart(3)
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
        const request = separateCart(4)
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
        await assert.rejects(
          checkout.createOrResume({
            ...separateCart(4),
            decision: { attemptId: attempt.id, action: 'resume' },
          }),
          (error: unknown) => {
            assert.ok(error instanceof HttpException)
            assert.equal(error.getStatus(), 409)
            assert.partialDeepStrictEqual(error.getResponse(), {
              error: { code: 'CHECKOUT_REVIEW_REQUIRED' },
              review: {
                attemptId: attempt.id,
                paymentStatus: 'UNKNOWN',
                action: null,
                requiresReconciliation: true,
              },
            })
            return true
          },
        )
        assert.equal(createCalls, callsBeforeRecovery)
        assert.equal(attempt.stripeSessionId, null)

        const confirmed = await checkout.createOrResume(separateCart(5))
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
            ...separateCart(5),
            clientRequestId: persisted.clientRequestId,
          }),
          409,
          'CHECKOUT_REVIEW_REQUIRED',
        )
      },
    )

    await t.test(
      'checks live session status after recovering a cached creation result',
      async () => {
        const request = separateCart(6)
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
          'CHECKOUT_REVIEW_REQUIRED',
        )
        const persisted = await prisma.checkoutAttempt.findUniqueOrThrow({
          where,
        })
        assert.equal(persisted.stripeSessionId, session.id)
      },
    )

    await t.test('rejects a retry in a different Stripe sandbox', async () => {
      const request = separateCart(7)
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
      assert.equal(confirmation.amountTotal, 7 * 2700)
    })

    await t.test(
      'recovers when Stripe creates the Session and the local confirmation fails',
      async () => {
        const request = separateCart(8)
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
      'an older unscoped attempt can be replaced after explicit confirmation with its original key',
      async () => {
        const original = separateCart(13)
        const first = await checkout.createOrResume(original)
        const row = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { id: first.checkoutAttemptId },
        })
        await prisma.checkoutAttempt.update({
          where: { id: row.id },
          data: { requestHash: row.requestHash.slice('cart:'.length) },
        })
        assert.deepEqual(await checkout.createOrResume(original), first)
        sessions.get(`checkout-session:${row.id}:v1`)!.status = 'expired'
        await rejectsWith(
          checkout.createOrResume(original),
          409,
          'CHECKOUT_REVIEW_REQUIRED',
        )
        const result = await checkout.createOrResume({
          ...separateCart(13),
          decision: { attemptId: row.id, action: 'new' },
        })
        assert.notEqual(result.checkoutAttemptId, row.id)
      },
    )

    await t.test(
      'two tabs arriving together can start only one matching checkout',
      async () => {
        const before = sessions.size
        const results = await Promise.allSettled(
          [separateCart(10), separateCart(10)].map((tab) =>
            checkout.createOrResume(tab),
          ),
        )
        const blocked = results.find((r) => r.status === 'rejected')
        assert.ok(blocked && blocked.reason instanceof HttpException)
        assert.equal(blocked.reason.getStatus(), 409)
        assert.partialDeepStrictEqual(blocked.reason.getResponse(), {
          error: { code: 'CHECKOUT_REVIEW_REQUIRED' },
        })
        assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
        assert.equal(sessions.size, before + 1)
      },
    )

    await t.test(
      'a new tab can retry interrupted setup only within the same Stripe key window',
      async () => {
        const before = sessions.size
        const tab = separateCart(11)
        loseResponse = true
        await rejectsWith(
          checkout.createOrResume(tab),
          503,
          'CHECKOUT_CREATION_RETRYABLE',
        )
        const pending = await prisma.checkoutAttempt.findFirstOrThrow({
          where: { userId, clientRequestId: tab.clientRequestId },
        })
        const next = separateCart(11)
        const decision = { attemptId: pending.id, action: 'resume' as const }
        await rejectsWith(
          checkout.createOrResume(next),
          409,
          'CHECKOUT_REVIEW_REQUIRED',
        )
        await rejectsWith(
          checkout.createOrResume({
            ...next,
            decision: { ...decision, action: 'new' },
          }),
          409,
          'CHECKOUT_REVIEW_REQUIRED',
        )
        const recovered = await checkout.createOrResume({ ...next, decision })
        assert.equal(recovered.checkoutAttemptId, pending.id)
        assert.equal(sessions.size, before + 1)
      },
    )

    await t.test(
      'a confirmed order older than one day does not block a new purchase',
      async () => {
        const first = await checkout.createOrResume(separateCart(12))
        await prisma.order.create({
          data: {
            userId,
            checkoutAttemptId: first.checkoutAttemptId,
            itemsSnapshot: [],
            currency: 'usd',
            amountTotal: BigInt(first.amountTotal),
            confirmedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
          },
        })
        const next = await checkout.createOrResume(separateCart(12))
        assert.notEqual(next.checkoutAttemptId, first.checkoutAttemptId)
      },
    )

    await t.test(
      'matches a new tab by owner, normalized cart and purchase source',
      async () => {
        const variant = { ...item, selectedSize: 'l' }
        const start = () => ({
          ...separateCart(2),
          request: { cart: [variant, variant] },
        })
        const original = start()
        const first = await checkout.createOrResume(original)
        const attemptId = first.checkoutAttemptId
        const next = {
          ...start(),
          request: { cart: [{ ...variant, quantity: 2 }] },
        }
        const resume = { attemptId, action: 'resume' as const }
        const buyAgain = { attemptId, action: 'new' as const }
        const snapshot = {
          id: first.stripeSessionId,
          checkoutAttemptId: attemptId,
          clientReferenceId: attemptId,
          mode: 'payment',
          livemode: false,
          amountTotal: first.amountTotal,
          currency: 'usd',
          stripePaymentIntentId: null,
          status: 'open',
          paymentStatus: 'unpaid',
          intentStatus: null,
          hasPaymentError: false,
        }
        const lookup = t.mock.method(
          gateway,
          'retrieveForStatus',
          async () => snapshot,
        )
        const review = async (
          promise: Promise<unknown>,
          paymentStatus: string,
          action: string | null,
        ) => {
          await assert.rejects(promise, (error: unknown) => {
            assert.ok(error instanceof HttpException)
            assert.equal(error.getStatus(), 409)
            const body = error.getResponse() as {
              error: { code: string }
              review: Record<string, unknown>
            }
            assert.equal(body.error.code, 'CHECKOUT_REVIEW_REQUIRED')
            assert.deepEqual(body.review, {
              attemptId,
              paymentStatus,
              action,
              amountTotal: first.amountTotal,
              currency: 'usd',
              createdAt: body.review.createdAt,
            })
            assert.ok(Date.parse(String(body.review.createdAt)))
            return true
          })
        }
        const before = sessions.size
        await review(checkout.createOrResume(next), 'OPEN', 'resume')
        await review(
          checkout.createOrResume({ ...next, decision: buyAgain }),
          'OPEN',
          'resume',
        )
        assert.deepEqual(
          await checkout.createOrResume({ ...next, decision: resume }),
          first,
        )
        assert.deepEqual(await checkout.createOrResume(original), first)
        snapshot.status = 'complete'
        snapshot.paymentStatus = 'paid'
        await review(
          checkout.createOrResume({ ...next, decision: resume }),
          'PROCESSING',
          null,
        )
        await review(
          checkout.createOrResume({ ...next, decision: buyAgain }),
          'PROCESSING',
          null,
        )
        snapshot.id = 'unexpected'
        await review(checkout.createOrResume(next), 'UNKNOWN', null)
        assert.equal(sessions.size, before)
        await checkout.createOrResume({ ...start(), source: 'buy-now' })
        await checkout.createOrResume({ ...start(), request: { cart: [item] } })
        assert.equal(sessions.size, before + 2)
        await prisma.order.create({
          data: {
            userId,
            checkoutAttemptId: attemptId,
            itemsSnapshot: [],
            currency: 'usd',
            amountTotal: BigInt(first.amountTotal),
          },
        })
        const lookups = lookup.mock.callCount()
        await review(checkout.createOrResume(next), 'SUCCEEDED', 'new')
        assert.equal(lookup.mock.callCount(), lookups)
        const race = await Promise.allSettled(
          [start(), start()].map((tab) =>
            checkout.createOrResume({ ...tab, decision: buyAgain }),
          ),
        )
        assert.equal(race.filter((r) => r.status === 'fulfilled').length, 1)
        assert.equal(sessions.size, before + 3)
        await rejectsWith(
          checkout.createOrResume({ ...next, decision: buyAgain }),
          409,
          'CHECKOUT_REVIEW_REQUIRED',
        )
        assert.equal(sessions.size, before + 3)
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
              source: 'cart',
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
            checkout.createOrResume(separateCart(9)),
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
