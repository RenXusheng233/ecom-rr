import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'
import { Test } from '@nestjs/testing'

const shop = 'http://localhost:3000'
const admin = 'http://localhost:3001'

test(
  'commerce authorization with Store API sessions in an isolated application',
  {
    skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required',
  },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    process.env.NODE_ENV = 'development'
    process.env.STORE_CHECKOUT_RETURN_ORIGIN = shop
    process.env.STORE_ADMIN_ORIGIN = admin
    const { AppModule } =
      require('../dist/app.module.js') as typeof import('../src/app.module')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const { hashPassword } =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const { StripeCheckoutGateway } =
      require('../dist/modules/checkout/stripe-checkout.gateway.js') as typeof import('../src/modules/checkout/stripe-checkout.gateway')

    const stripeSession = {
      id: 'cs_test_' + randomUUID(),
      amountTotal: 2500,
      currency: 'usd',
      livemode: false,
      status: 'open',
      clientSecret: 'fixture',
    }
    const statusLookup = t.mock.fn(async (): Promise<unknown> => {
      throw new Error('Stripe unavailable')
    })
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(StripeCheckoutGateway)
      .useValue({
        getSandboxAccountId: async () => 'acct_fixture',
        getReturnUrl: () => shop + '/return',
        create: async () => stripeSession,
        retrieve: async () => stripeSession,
        retrieveForStatus: statusLookup,
      })
      .compile()
    const app = moduleRef.createNestApplication({ logger: false })
    const prisma = app.get(PrismaService)
    const password = randomUUID()
    const passwordHash = await hashPassword(password)
    const ids: string[] = []
    const slug = 'guard-test-' + randomUUID()
    const clientRequestId = randomUUID()
    t.after(async () => {
      try {
        await prisma.order.deleteMany({ where: { userId: { in: ids } } })
        await prisma.checkoutAttempt.deleteMany({ where: { clientRequestId } })
        await prisma.category.deleteMany({ where: { slug } })
        await prisma.account.deleteMany({ where: { id: { in: ids } } })
      } finally {
        await app.close()
      }
    })
    isolateRateLimits(t, app)
    await app.listen(0, '127.0.0.1')
    const base = await app.getUrl()
    function send(
      path: string,
      origin: string,
      cookie = '',
      body?: object,
      key = clientRequestId,
    ) {
      return fetch(base + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          Origin: origin,
          Cookie: cookie,
          ...(body && {
            'Content-Type': 'application/json',
            'Idempotency-Key': key,
          }),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
    }
    async function signIn(role: 'CUSTOMER' | 'ADMIN') {
      const username = randomUUID().slice(0, 24)
      const account = await prisma.account.create({
        data: { username, passwordHash, role },
      })
      ids.push(account.id)
      const backOffice = role === 'ADMIN'
      const response = await send(
        backOffice ? '/admin/auth/login' : '/auth/login',
        backOffice ? admin : shop,
        '',
        { username, password },
      )
      assert.equal(response.status, 200)
      const cookie = response.headers.get('set-cookie')?.split(';')[0]
      assert.ok(cookie)
      return {
        id: account.id,
        cookie,
        sessionId: (await response.json()).sessionId,
      }
    }
    const buyer = await signIn('CUSTOMER')
    const other = await signIn('CUSTOMER')
    const manager = await signIn('ADMIN')

    await t.test(
      'binds checkout and order history to the authenticated customer',
      async () => {
        const product = await prisma.product.findFirstOrThrow({
          where: { name: 'CoreFit T-Shirt', archivedAt: null },
        })
        const body = {
          cart: [
            {
              productId: String(product.id),
              quantity: 1,
              selectedSize: 'm',
              selectedColor: 'green',
            },
          ],
        }
        const checkout = '/sessions/create-checkout-session'
        assert.equal((await send(checkout, shop, '', body)).status, 401)
        assert.equal(
          (await send(checkout, admin, buyer.cookie, body)).status,
          403,
        )
        assert.equal(
          (await send(checkout, shop, buyer.cookie, body)).status,
          200,
        )
        const stale = await fetch(base + checkout, {
          method: 'POST',
          headers: {
            Origin: shop,
            Cookie: other.cookie,
            'X-Store-Session-Id': buyer.sessionId,
            'Content-Type': 'application/json',
            'Idempotency-Key': clientRequestId,
          },
          body: JSON.stringify(body),
        })
        assert.equal(stale.status, 401)
        assert.equal(
          await prisma.checkoutAttempt.count({ where: { clientRequestId } }),
          1,
        )
        const attempt = await prisma.checkoutAttempt.findUniqueOrThrow({
          where: { stripeSessionId: stripeSession.id },
        })
        assert.equal(attempt.userId, buyer.id)
        const status = '/sessions/' + stripeSession.id
        const poll = status + '?view=order'
        assert.equal((await send(status, shop, other.cookie)).status, 404)
        assert.equal((await send(poll, shop, other.cookie)).status, 404)
        assert.deepEqual(await (await send(poll, shop, buyer.cookie)).json(), {
          orderStatus: 'PENDING',
        })
        assert.equal(statusLookup.mock.callCount(), 0)

        const snapshot = {
          id: stripeSession.id,
          mode: 'payment',
          livemode: false,
          checkoutAttemptId: attempt.id,
          clientReferenceId: attempt.id,
          amountTotal: 2500,
          currency: 'usd',
          status: 'open',
          paymentStatus: 'unpaid',
          stripePaymentIntentId: null,
          intentStatus: null,
          hasPaymentError: false,
        }
        async function expectPayment(expected: string) {
          const response = await send(status, shop, buyer.cookie)
          assert.equal(response.status, 200)
          const result = await response.json()
          assert.equal(result.orderId, null)
          assert.equal(result.orderStatus, 'PENDING')
          assert.equal(result.paymentStatus, expected)
        }
        await expectPayment('UNKNOWN')
        for (const [changes, expected] of [
          [{}, 'OPEN'],
          [{ status: 'expired' }, 'EXPIRED'],
          [{ status: 'complete', paymentStatus: 'paid' }, 'PROCESSING'],
          [{ status: 'complete', intentStatus: 'processing' }, 'PROCESSING'],
          [
            {
              status: 'complete',
              intentStatus: 'requires_payment_method',
              hasPaymentError: true,
            },
            'FAILED',
          ],
          [
            { intentStatus: 'requires_payment_method', hasPaymentError: true },
            'OPEN',
          ],
          [
            { status: 'complete', intentStatus: 'requires_payment_method' },
            'UNKNOWN',
          ],
          [{ status: 'expired', paymentStatus: 'paid' }, 'UNKNOWN'],
          [{ id: 'cs_test_other' }, 'UNKNOWN'],
          [{ clientReferenceId: randomUUID() }, 'UNKNOWN'],
          [{ amountTotal: 5000 }, 'UNKNOWN'],
          [{ livemode: true }, 'UNKNOWN'],
        ] as const) {
          statusLookup.mock.mockImplementation(async () => ({
            ...snapshot,
            stripePaymentIntentId: 'intentStatus' in changes ? 'pi_test' : null,
            ...changes,
          }))
          await expectPayment(expected)
        }
        const decision = { attemptId: attempt.id, action: 'resume' }
        const repeat = (cookie: string, extra: object) =>
          send(
            checkout,
            shop,
            cookie,
            { ...body, source: 'cart', ...extra },
            randomUUID(),
          )
        assert.equal(
          (await repeat(buyer.cookie, { source: 'other' })).status,
          400,
        )
        assert.equal(
          (
            await repeat(buyer.cookie, {
              decision: { ...decision, action: 'force' },
            })
          ).status,
          400,
        )
        const forbidden = await repeat(other.cookie, { decision })
        assert.equal(forbidden.status, 409)
        assert.deepEqual(await forbidden.json(), {
          error: { code: 'CHECKOUT_REVIEW_STALE' },
        })
        assert.equal(
          (await repeat(buyer.cookie, { source: 'buy-now', decision })).status,
          409,
        )
        for (const [changes, expected, action] of [
          [{}, 'OPEN', 'resume'],
          [{ status: 'expired' }, 'EXPIRED', 'new'],
          [
            {
              status: 'complete',
              intentStatus: 'requires_payment_method',
              hasPaymentError: true,
            },
            'FAILED',
            'new',
          ],
          [{ status: 'complete', paymentStatus: 'paid' }, 'PROCESSING', null],
          [{ amountTotal: 1 }, 'UNKNOWN', null],
        ] as const) {
          statusLookup.mock.mockImplementation(async () => ({
            ...snapshot,
            ...changes,
          }))
          const response = await repeat(buyer.cookie, {
            decision: { ...decision, action: 'check' },
          })
          assert.equal(response.status, 409)
          const result = await response.json()
          assert.equal(result.review.paymentStatus, expected)
          assert.equal(result.review.action, action)
          assert.equal(result.checkoutSessionClientSecret, undefined)
        }
        statusLookup.mock.mockImplementation(async () => snapshot)
        const resumed = await repeat(buyer.cookie, { decision })
        assert.equal(resumed.status, 200)
        assert.deepEqual(await resumed.json(), {
          checkoutSessionClientSecret: stripeSession.clientSecret,
        })
        const lookups = statusLookup.mock.callCount()
        const order = await prisma.order.create({
          data: {
            checkoutAttemptId: attempt.id,
            userId: buyer.id,
            amountTotal: attempt.amountTotal,
            currency: attempt.currency,
            itemsSnapshot: attempt.itemsSnapshot!,
          },
        })
        const confirmed = await (await send(status, shop, buyer.cookie)).json()
        assert.equal(confirmed.orderId, order.id)
        assert.equal(confirmed.paymentStatus, 'SUCCEEDED')
        assert.deepEqual(await (await send(poll, shop, buyer.cookie)).json(), {
          orderStatus: 'CONFIRMED',
        })
        assert.equal(statusLookup.mock.callCount(), lookups)
        assert.equal((await send(status, shop, other.cookie)).status, 404)
        const orders = await (
          await send('/user-orders', shop, buyer.cookie)
        ).json()
        assert.deepEqual(
          orders.map((row: { orderId: string }) => row.orderId),
          [order.id],
        )
        assert.deepEqual(
          await (
            await send('/user-orders?userId=' + buyer.id, shop, other.cookie)
          ).json(),
          [],
        )
        assert.equal(
          (await send('/user-orders', shop, manager.cookie)).status,
          401,
        )
      },
    )

    await t.test(
      'keeps public browsing open and enforces admin scope on every admin resource',
      async () => {
        assert.equal((await send('/products', shop)).status, 200)
        const renamed = buyer.cookie.replace('store_session', 'admin_session')
        for (const path of [
          '/products/admin',
          '/categories/admin',
          '/orders',
          '/admin/dashboard',
          '/admin/payment-issues',
        ]) {
          assert.equal((await send(path, admin)).status, 401, path)
          assert.equal((await send(path, admin, renamed)).status, 401, path)
          assert.equal(
            (await send(path, shop, manager.cookie)).status,
            403,
            path,
          )
          assert.equal(
            (await send(path, admin, manager.cookie)).status,
            200,
            path,
          )
        }
      },
    )

    await t.test(
      'requires an active admin for writes and immediately rejects a demoted admin',
      async () => {
        const body = { slug, name: 'Guard Test' }
        assert.equal(
          (await send('/categories', admin, buyer.cookie, body)).status,
          401,
        )
        assert.equal(
          (await send('/categories', shop, manager.cookie, body)).status,
          403,
        )
        assert.equal(await prisma.category.count({ where: { slug } }), 0)
        assert.equal(
          (await send('/categories', admin, manager.cookie, body)).status,
          201,
        )
        await prisma.account.update({
          where: { id: manager.id },
          data: { role: 'CUSTOMER' },
        })
        assert.equal(
          (await send('/categories', admin, manager.cookie, body)).status,
          401,
        )
        assert.equal((await send('/orders', admin, manager.cookie)).status, 401)
      },
    )

    await t.test(
      'rechecks revoked and disabled storefront sessions on business routes',
      async () => {
        assert.equal(
          (await send('/user-orders', shop, buyer.cookie)).status,
          200,
        )
        assert.equal(
          (await send('/user-orders', shop, other.cookie)).status,
          200,
        )
        assert.equal(
          (await send('/auth/logout', shop, buyer.cookie, {})).status,
          204,
        )
        assert.equal(
          (await send('/user-orders', shop, buyer.cookie)).status,
          401,
        )
        await prisma.account.update({
          where: { id: other.id },
          data: { disabledAt: new Date() },
        })
        assert.equal(
          (await send('/user-orders', shop, other.cookie)).status,
          401,
        )
      },
    )
  },
)
