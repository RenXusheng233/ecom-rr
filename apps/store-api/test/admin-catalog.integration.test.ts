import 'dotenv/config'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import test from 'node:test'
import { isolateRateLimits } from './rate-limit-fixture'
import { BadRequestException } from '@nestjs/common'
import type { AdminDashboardSummary } from '@repo/types/admin-dashboard'
import type { AdminPaymentIssue } from '@repo/types/admin-payment-issues'
import type {
  AdminCategoryType,
  AdminProductType,
  ProductType,
} from '@repo/types/product'

const adminOrigin = 'http://localhost:3001'
const storefrontOrigin = 'http://localhost:3002'
const adminReadPaths = [
  '/products/admin',
  '/categories/admin',
  '/orders',
  '/admin/dashboard',
  '/admin/payment-issues',
  '/admin/accounts',
]

type Category = { id: number; name: string; slug: string }

test(
  'protects and manages the PostgreSQL catalog over HTTP',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(
      ['localhost', '127.0.0.1', '[::1]'].includes(database.hostname),
      'Catalog write tests require a local database',
    )
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    })
    process.env.NODE_ENV = 'development'
    process.env.STORE_ADMIN_ORIGIN = adminOrigin
    process.env.STORE_CHECKOUT_RETURN_ORIGIN = storefrontOrigin
    // Isolate this process from any real Cloudinary credentials in local .env.
    process.env.STORE_CLOUDINARY_CLOUD_NAME = 'demo'
    process.env.STORE_CLOUDINARY_API_KEY = '12345'
    process.env.STORE_CLOUDINARY_API_SECRET = 'test-only'
    process.env.STORE_CLOUDINARY_UPLOAD_PRESET = 'signed_products'

    function legacyToken(
      role: string,
      origin = adminOrigin,
      userId = 'user_catalog_test',
    ) {
      const now = Math.floor(Date.now() / 1000)
      const encode = (value: object) =>
        Buffer.from(JSON.stringify(value)).toString('base64url')
      const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'catalog-test' })
      const payload = encode({
        iss: 'https://legacy.example.test',
        sub: userId,
        sid: 'sess_catalog_test',
        azp: origin,
        iat: now,
        nbf: now - 1,
        exp: now + 60,
        metadata: { role },
      })
      const message = `${header}.${payload}`
      return `${message}.${sign('RSA-SHA256', Buffer.from(message), privateKey).toString('base64url')}`
    }

    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')
    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const productIds: number[] = []
    const categoryIds: number[] = []
    const checkoutIds: string[] = []
    const accountIds: string[] = []
    t.after(async () => {
      try {
        await prisma.order.deleteMany({
          where: { checkoutAttemptId: { in: checkoutIds } },
        })
        await prisma.checkoutAttempt.deleteMany({
          where: { id: { in: checkoutIds } },
        })
        await prisma.account.deleteMany({ where: { id: { in: accountIds } } })
        await prisma.product.deleteMany({ where: { id: { in: productIds } } })
        await prisma.category.deleteMany({ where: { id: { in: categoryIds } } })
      } finally {
        await app.close()
      }
    })
    isolateRateLimits(t, app)
    await app.listen(0, '127.0.0.1')
    const baseUrl = await app.getUrl()

    function request(
      path: string,
      method: string,
      token?: string | { cookie: string; sessionId: string },
      body?: object,
    ) {
      const storefront =
        path.startsWith('/sessions/') || path === '/user-orders'
      return fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          Origin: storefront ? storefrontOrigin : adminOrigin,
          ...(typeof token === 'object'
            ? {
                Cookie: token.cookie,
                ...(storefront && { 'X-Store-Session-Id': token.sessionId }),
              }
            : token && { Authorization: `Bearer ${token}` }),
          ...(body && { 'Content-Type': 'application/json' }),
        },
        body: body && JSON.stringify(body),
      })
    }

    const { hashPassword } =
      require('../dist/modules/auth/password.js') as typeof import('../src/modules/auth/password')
    const password = randomUUID()
    const passwordHash = await hashPassword(password)
    async function login(
      role: 'ADMIN' | 'CUSTOMER',
      username = randomUUID().slice(0, 24),
    ) {
      const { id } = await prisma.account.create({
        data: { username, passwordHash, role },
      })
      accountIds.push(id)
      const isAdmin = role === 'ADMIN'
      const response = await fetch(
        baseUrl + (isAdmin ? '/admin/auth/login' : '/auth/login'),
        {
          method: 'POST',
          headers: {
            Origin: isAdmin ? adminOrigin : storefrontOrigin,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ username, password }),
        },
      )
      assert.equal(response.status, 200)
      const cookie = response.headers.get('set-cookie')?.split(';')[0]
      assert.ok(cookie)
      return { id, cookie, sessionId: (await response.json()).sessionId }
    }
    const admin = await login('ADMIN')
    const customer = await login('CUSTOMER')
    async function readDashboard() {
      const response = await request('/admin/dashboard', 'GET', admin)
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('cache-control'), 'private, no-store')
      return (await response.json()) as AdminDashboardSummary
    }
    const unique = `catalog-test-${randomUUID()}`
    const productInput = {
      name: `Preview T-Shirt ${unique}`,
      shortDescription: 'A product for the Store API integration test.',
      description: 'A gray cotton T-shirt from the local catalog.',
      price: 29,
      sizes: ['m', 'l'],
      colors: ['gray'],
      images: { gray: '/products/1g.png' },
      categorySlug: 'clothing',
    }

    await t.test(
      'lists recent webhook retries and events that need review only to Admin',
      async (t) => {
        const path = '/admin/payment-issues'
        assert.equal((await request(path, 'GET')).status, 401)
        assert.equal((await request(path, 'GET', customer)).status, 401)

        const receivedAt = new Date()
        const nextAttemptAt = new Date(receivedAt.getTime() + 60_000)
        const fixture = {
          eventType: 'checkout.session.completed',
          stripeCreatedAt: receivedAt,
          receivedAt,
          nextAttemptAt,
        }
        const retry = {
          ...fixture,
          id: `evt_${unique}_retry`,
          stripeSessionId: `cs_test_${unique}_retry`,
          attemptCount: 2,
          lastError: 'STRIPE_LOOKUP_FAILED',
        }
        const review = {
          ...fixture,
          id: `evt_${unique}_review`,
          eventType: 'refund.created',
          stripeRefundId: `re_${unique}_review`,
          status: 'NEEDS_REVIEW' as const,
          attemptCount: 1,
          receivedAt: new Date(receivedAt.getTime() - 1000),
          lastError: 'REFUND_ORDER_NOT_LINKED',
        }
        const disputeReview = {
          ...review,
          id: `evt_${unique}_dispute_review`,
          eventType: 'charge.dispute.created',
          stripeRefundId: null,
          stripeDisputeId: `du_${unique}_review`,
          receivedAt: new Date(receivedAt.getTime() - 1500),
          lastError: 'DISPUTE_ORDER_NOT_LINKED',
        }
        const events = [
          retry,
          review,
          disputeReview,
          { ...fixture, id: `evt_${unique}_fresh` },
          { ...retry, id: `evt_${unique}_done`, status: 'PROCESSED' as const },
          ...Array.from({ length: 25 }, (_, index) => ({
            ...retry,
            id: `evt_${unique}_old_${index}`,
            receivedAt: new Date(receivedAt.getTime() - (index + 2) * 1000),
          })),
        ]
        t.after(async () => {
          await prisma.stripeWebhookInboxEvent.deleteMany({
            where: { id: { in: events.map(({ id }) => id) } },
          })
        })
        await prisma.stripeWebhookInboxEvent.createMany({ data: events })

        const response = await request(path, 'GET', admin)
        assert.equal(response.status, 200)
        assert.equal(response.headers.get('cache-control'), 'private, no-store')
        const issues = await response.json()
        assert.equal(issues.length, 25)
        assert.deepEqual(issues.slice(0, 3), [
          {
            id: review.id,
            eventType: review.eventType,
            stripeSessionId: null,
            stripeRefundId: review.stripeRefundId,
            stripeDisputeId: null,
            status: 'NEEDS_REVIEW',
            isOverdue: false,
            attemptCount: 1,
            lastError: 'REFUND_ORDER_NOT_LINKED',
            receivedAt: review.receivedAt.toISOString(),
            nextRetryAt: null,
          },
          {
            id: disputeReview.id,
            eventType: disputeReview.eventType,
            stripeSessionId: null,
            stripeRefundId: null,
            stripeDisputeId: disputeReview.stripeDisputeId,
            status: 'NEEDS_REVIEW',
            isOverdue: false,
            attemptCount: 1,
            lastError: 'DISPUTE_ORDER_NOT_LINKED',
            receivedAt: disputeReview.receivedAt.toISOString(),
            nextRetryAt: null,
          },
          {
            id: retry.id,
            eventType: retry.eventType,
            stripeSessionId: retry.stripeSessionId,
            stripeRefundId: null,
            stripeDisputeId: null,
            status: 'PENDING',
            isOverdue: false,
            attemptCount: 2,
            lastError: 'STRIPE_LOOKUP_FAILED',
            receivedAt: receivedAt.toISOString(),
            nextRetryAt: nextAttemptAt.toISOString(),
          },
        ])
      },
    )

    await t.test(
      'counts overdue first attempts and retries independently of the 25-row issue list',
      async (t) => {
        const before = await readDashboard()
        const receivedAt = new Date(Date.now() - 180_000)
        const fixture = {
          stripeCreatedAt: receivedAt,
          receivedAt,
          eventType: 'checkout.session.completed',
          nextAttemptAt: new Date(Date.now() - 90_000),
        }
        const first = { ...fixture, id: `evt_${unique}_first` }
        const retry = {
          ...fixture,
          id: `evt_${unique}_late`,
          attemptCount: 2,
          eventType: 'refund.updated',
        }
        const events = [
          first,
          retry,
          {
            ...fixture,
            id: `evt_${unique}_ignored`,
            eventType: 'customer.created',
            attemptCount: 1,
          },
          {
            ...fixture,
            id: `evt_${unique}_processed`,
            status: 'PROCESSED' as const,
          },
          { ...fixture, id: `evt_${unique}_early`, nextAttemptAt: new Date() },
          ...Array.from({ length: 25 }, (_, index) => ({
            ...fixture,
            id: `evt_${unique}_review_${index}`,
            receivedAt: new Date(receivedAt.getTime() - 1000),
            status: 'NEEDS_REVIEW' as const,
            eventType: 'charge.dispute.updated',
          })),
        ]
        const where = { id: { in: events.map(({ id }) => id) } }
        t.after(async () => {
          await prisma.stripeWebhookInboxEvent.deleteMany({ where })
        })
        await prisma.stripeWebhookInboxEvent.createMany({ data: events })
        const saved = await prisma.stripeWebhookInboxEvent.findMany({
          where,
          orderBy: { id: 'asc' },
        })
        const { paymentIssues } = await readDashboard()
        assert.deepEqual(paymentIssues, {
          overdue: before.paymentIssues.overdue + 2,
          needsReview: before.paymentIssues.needsReview + 25,
        })
        const result = await request('/admin/payment-issues', 'GET', admin)
        assert.equal(result.status, 200)
        const issues: AdminPaymentIssue[] = await result.json()
        assert.equal(issues.length, 25)
        assert.deepEqual(
          issues
            .slice(0, 2)
            .map(({ id, isOverdue, attemptCount }) => [
              id,
              isOverdue,
              attemptCount,
            ]),
          [
            [retry.id, true, 2],
            [first.id, true, 0],
          ],
        )
        assert.deepEqual(
          await prisma.stripeWebhookInboxEvent.findMany({
            where,
            orderBy: { id: 'asc' },
          }),
          saved,
        )
      },
    )

    await t.test(
      'returns a bounded dashboard summary only to Admin',
      async () => {
        const path = '/admin/dashboard'
        assert.equal((await request(path, 'GET')).status, 401)
        assert.equal((await request(path, 'GET', customer)).status, 401)

        const before = await readDashboard()
        const extraCustomer = await prisma.account.create({
          data: { username: randomUUID().slice(0, 24), disabledAt: new Date() },
        })
        accountIds.push(extraCustomer.id)
        const extraAdmin = await prisma.account.create({
          data: { username: randomUUID().slice(0, 24), role: 'ADMIN' },
        })
        accountIds.push(extraAdmin.id)
        const emptyCategory = await prisma.category.create({
          data: { name: unique, slug: `${unique}-dashboard` },
        })
        categoryIds.push(emptyCategory.id)
        const now = new Date()
        const firstMonth = Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth() - 7,
          1,
        )
        const firstMonthKey = new Date(firstMonth).toISOString().slice(0, 7)
        const currentMonthKey = now.toISOString().slice(0, 7)
        const dates = [
          ...Array.from({ length: 6 }, () => now),
          new Date(firstMonth),
          new Date(firstMonth - 1),
        ]
        const created = []
        for (const confirmedAt of dates) {
          const attemptId = randomUUID()
          checkoutIds.push(attemptId)
          const attempt = await prisma.checkoutAttempt.create({
            data: {
              id: attemptId,
              userId: unique,
              clientRequestId: randomUUID(),
              requestHash: 'dashboard-test',
              amountTotal: 2900n,
              currency: 'usd',
              itemsSnapshot: [],
              stripeRequest: {},
            },
          })
          created.push(
            await prisma.order.create({
              data: {
                checkoutAttemptId: attempt.id,
                userId: attempt.userId,
                amountTotal: attempt.amountTotal,
                currency: attempt.currency,
                itemsSnapshot: [],
                confirmedAt,
              },
            }),
          )
        }
        const product = await prisma.product.create({
          data: { ...productInput, name: `Dashboard product ${unique}` },
        })
        productIds.push(product.id)
        const archived = await prisma.product.create({
          data: {
            ...productInput,
            archivedAt: now,
            name: `Archived ${unique}`,
          },
        })
        productIds.push(archived.id)

        const summary = await readDashboard()
        assert.deepEqual(summary.totals, {
          customers: before.totals.customers + 1,
          activeProducts: before.totals.activeProducts + 1,
          categories: before.totals.categories + 1,
          confirmedOrders: before.totals.confirmedOrders + 8,
        })
        assert.equal(summary.monthlyOrders.length, 8)
        assert.equal(summary.monthlyOrders[0]?.month, firstMonthKey)
        assert.equal(summary.monthlyOrders.at(-1)?.month, currentMonthKey)
        const differences = summary.monthlyOrders.map(
          ({ month, count }, index) => {
            assert.equal(month, before.monthlyOrders[index]?.month)
            return count - before.monthlyOrders[index]!.count
          },
        )
        assert.deepEqual(differences, [1, 0, 0, 0, 0, 0, 0, 6])
        const mostRecent = created
          .slice(0, 6)
          .sort((left, right) => right.id.localeCompare(left.id))
          .slice(0, 5)
        assert.deepEqual(
          summary.recentOrders,
          mostRecent.map((order) => ({
            id: order.id,
            amountTotal: 2900,
            currency: 'usd',
          })),
        )
        assert.ok(summary.recentProducts.length <= 5)
        assert.deepEqual(
          summary.recentProducts.find(({ id }) => id === product.id),
          {
            id: product.id,
            name: product.name,
            price: 29,
            imageUrl: '/products/1g.png',
          },
        )
        assert.ok(!summary.recentProducts.some(({ id }) => id === archived.id))
      },
    )

    await t.test(
      'keeps legacy orders in Admin without granting access by username',
      async () => {
        const legacyOwner = 'user_' + randomUUID().slice(0, 20)
        const sessionId = 'cs_test_' + randomUUID()
        const snapshot = {
          userId: legacyOwner,
          amountTotal: 2500n,
          currency: 'usd',
          itemsSnapshot: [],
        }
        const attempt = await prisma.checkoutAttempt.create({
          data: {
            ...snapshot,
            id: randomUUID(),
            clientRequestId: randomUUID(),
            requestHash: 'legacy-order',
            stripeRequest: {},
            stripeSessionId: sessionId,
          },
        })
        checkoutIds.push(attempt.id)
        const order = await prisma.order.create({
          data: { ...snapshot, checkoutAttemptId: attempt.id },
        })
        const shopper = await login('CUSTOMER', legacyOwner)
        const history = await request('/user-orders', 'GET', shopper)
        assert.equal(history.status, 200)
        assert.deepEqual(await history.json(), [])
        assert.equal(
          (await request('/sessions/' + sessionId, 'GET', shopper)).status,
          404,
        )
        const all = await request('/orders', 'GET', admin)
        assert.equal(all.status, 200)
        const rows: { orderId: string; userId: string }[] = await all.json()
        assert.equal(
          rows.find((row) => row.orderId === order.id)?.userId,
          legacyOwner,
        )
      },
    )

    await t.test(
      'exposes confirmed orders only to their customer or Admin',
      async (t) => {
        const shopper = customer
        const owner = shopper.id
        const other = await login('CUSTOMER')
        const oldToken = legacyToken('user', storefrontOrigin, owner)
        assert.equal(
          (await request('/user-orders', 'GET', oldToken)).status,
          401,
        )
        assert.equal(
          (
            await request('/user-orders', 'GET', {
              ...other,
              sessionId: shopper.sessionId,
            })
          ).status,
          401,
        )
        const sessionId = `cs_test_${randomUUID()}`
        assert.equal(
          (await request(`/sessions/${sessionId}`, 'GET')).status,
          401,
        )
        const attempt = await prisma.checkoutAttempt.create({
          data: {
            id: randomUUID(),
            userId: owner,
            clientRequestId: randomUUID(),
            requestHash: 'fixture',
            amountTotal: 2500n,
            currency: 'usd',
            itemsSnapshot: [
              {
                productId: '1',
                name: 'Sample Shirt',
                quantity: 1,
                unitAmount: 2500,
                selectedSize: 'm',
                selectedColor: 'gray',
              },
            ],
            stripeRequest: {},
            stripeSessionId: sessionId,
          },
        })
        checkoutIds.push(attempt.id)
        assert.equal(
          (await request(`/sessions/${sessionId}`, 'GET', other)).status,
          404,
        )
        assert.equal(
          (await request(`/sessions/${sessionId}`, 'GET', admin)).status,
          401,
        )
        async function expectCheckoutStatus(
          orderId: string | null,
          refundStatus: string,
          disputeStatus: string,
        ) {
          const response = await request(
            `/sessions/${sessionId}`,
            'GET',
            shopper,
          )
          assert.equal(response.status, 200)
          assert.deepEqual(await response.json(), {
            paymentAttemptId: attempt.id,
            orderId,
            paymentStatus: orderId ? 'SUCCEEDED' : 'UNKNOWN',
            orderStatus: orderId ? 'CONFIRMED' : 'PENDING',
            refundStatus,
            disputeStatus,
            amountTotal: 2500,
            currency: 'usd',
          })
        }
        await expectCheckoutStatus(null, 'NONE', 'NONE')
        assert.deepEqual(
          await (await request('/user-orders', 'GET', shopper)).json(),
          [],
        )
        const order = await prisma.order.create({
          data: {
            checkoutAttemptId: attempt.id,
            userId: owner,
            amountTotal: 2500n,
            currency: 'usd',
            itemsSnapshot: attempt.itemsSnapshot!,
          },
        })
        await expectCheckoutStatus(order.id, 'NONE', 'NONE')
        const customerOrders = await (
          await request('/user-orders', 'GET', shopper)
        ).json()
        assert.equal(customerOrders[0].orderId, order.id)
        assert.equal(customerOrders[0].amountRefunded, 0)
        assert.equal(customerOrders[0].refundStatus, 'NONE')
        assert.equal(customerOrders[0].products[0].name, 'Sample Shirt')
        const otherOrders = await (
          await request('/user-orders', 'GET', other)
        ).json()
        assert.ok(
          !otherOrders.some(
            (row: { orderId: string }) => row.orderId === order.id,
          ),
        )
        assert.equal((await request('/orders', 'GET', customer)).status, 401)
        const adminOrders = await (
          await request('/orders', 'GET', admin)
        ).json()
        assert.ok(
          adminOrders.some(
            (row: { orderId: string }) => row.orderId === order.id,
          ),
        )

        t.after(async () => {
          await prisma.stripeRefund.deleteMany({ where: { orderId: order.id } })
        })
        await prisma.stripeRefund.createMany({
          data: [
            {
              id: `re_${randomUUID()}`,
              orderId: order.id,
              amount: 1000n,
              status: 'succeeded',
            },
            {
              id: `re_${randomUUID()}`,
              orderId: order.id,
              amount: 1500n,
              status: 'failed',
            },
          ],
        })
        async function expectOrderTotals(
          amountRefunded: number,
          refundStatus: string,
        ) {
          await expectCheckoutStatus(order.id, refundStatus, 'NONE')
          for (const [path, token] of [
            ['/user-orders', shopper],
            ['/orders', admin],
          ] as const) {
            const response = await request(path, 'GET', token)
            assert.equal(response.status, 200)
            const orders = await response.json()
            const row = orders.find(
              (row: { orderId: string }) => row.orderId === order.id,
            )
            assert.ok(row)
            assert.equal(row.amountTotal, 2500)
            assert.equal(row.amountRefunded, amountRefunded)
            assert.equal(row.refundStatus, refundStatus)
          }
        }

        await expectOrderTotals(1000, 'PARTIAL')
        await prisma.stripeRefund.create({
          data: {
            id: `re_${randomUUID()}`,
            orderId: order.id,
            amount: 1500n,
            status: 'succeeded',
          },
        })
        await expectOrderTotals(2500, 'FULL')

        await t.test(
          'shows customers a summary and Admin the outcome of a dispute',
          async (t) => {
            t.after(async () => {
              await prisma.stripeDispute.deleteMany({
                where: { orderId: order.id },
              })
            })
            const active = await prisma.stripeDispute.create({
              data: {
                id: `du_${randomUUID()}`,
                orderId: order.id,
                status: 'needs_response',
                stripeCreatedAt: new Date('2026-12-01T00:00:00Z'),
              },
            })
            const recent = await prisma.stripeDispute.create({
              data: {
                id: `du_${randomUUID()}`,
                orderId: order.id,
                status: 'lost',
                stripeCreatedAt: new Date('2026-12-02T00:00:00Z'),
              },
            })

            async function expectDispute(summary: string, rawStatus: string) {
              await expectCheckoutStatus(order.id, 'FULL', summary)
              const userResponse = await request('/user-orders', 'GET', shopper)
              assert.equal(userResponse.status, 200)
              const [userRow] = await userResponse.json()
              assert.equal(userRow.disputeStatus, summary)
              assert.equal(Object.hasOwn(userRow, 'stripeDisputeStatus'), false)
              const adminResponse = await request('/orders', 'GET', admin)
              assert.equal(adminResponse.status, 200)
              const rows = await adminResponse.json()
              const adminRow = rows.find(
                (row: { orderId: string }) => row.orderId === order.id,
              )
              assert.ok(adminRow)
              assert.equal(adminRow.stripeDisputeStatus, rawStatus)
              assert.equal(adminRow.paymentStatus, 'SUCCEEDED')
              assert.equal(adminRow.refundStatus, 'FULL')
              assert.equal(adminRow.amountRefunded, 2500)
            }

            await expectDispute('OPEN', 'needs_response')
            await prisma.stripeDispute.update({
              where: { id: active.id },
              data: { status: 'won' },
            })
            await expectDispute('RESOLVED', 'lost')
            await prisma.stripeDispute.update({
              where: { id: recent.id },
              data: { status: 'warning_closed' },
            })
            await expectDispute('RESOLVED', 'warning_closed')
          },
        )

        const preflight = await fetch(
          `${baseUrl}/sessions/create-checkout-session`,
          {
            method: 'OPTIONS',
            headers: {
              Origin: storefrontOrigin,
              'Access-Control-Request-Method': 'POST',
              'Access-Control-Request-Headers':
                'x-store-session-id,idempotency-key,content-type',
            },
          },
        )
        assert.equal(
          preflight.headers.get('access-control-allow-origin'),
          storefrontOrigin,
        )
        assert.equal(
          preflight.headers.get('access-control-allow-credentials'),
          'true',
        )
        for (const path of ['/user-orders', '/sessions/' + sessionId]) {
          const res = await request(path, 'GET', shopper)
          assert.equal(
            res.headers.get('access-control-allow-credentials'),
            'true',
          )
          assert.equal(
            res.headers.get('access-control-allow-origin'),
            storefrontOrigin,
          )
          assert.match(res.headers.get('cache-control') ?? '', /no-store/)
        }
        const { CheckoutSessionService } =
          require('../dist/modules/checkout/checkout-session.service.js') as typeof import('../src/modules/checkout/checkout-session.service')
        const create = t.mock.method(
          app.get(CheckoutSessionService),
          'createOrResume',
          async (
            input: Parameters<
              InstanceType<typeof CheckoutSessionService>['createOrResume']
            >[0],
          ) => {
            assert.equal(input.userId, owner)
            assert.equal(input.clientRequestId, attempt.clientRequestId)
            return {
              checkoutSessionClientSecret: 'synthetic_test_secret',
              stripeSessionId: sessionId,
              checkoutAttemptId: attempt.id,
              amountTotal: 2500,
              currency: 'usd',
            }
          },
        )
        try {
          const response = await fetch(
            `${baseUrl}/sessions/create-checkout-session`,
            {
              method: 'POST',
              headers: {
                Origin: storefrontOrigin,
                Cookie: shopper.cookie,
                'X-Store-Session-Id': shopper.sessionId,
                'Content-Type': 'application/json',
                'Idempotency-Key': attempt.clientRequestId,
              },
              body: JSON.stringify({
                cart: [
                  {
                    productId: '1',
                    selectedSize: 'm',
                    selectedColor: 'gray',
                    quantity: 1,
                  },
                ],
              }),
            },
          )
          assert.equal(response.status, 200)
          assert.equal(
            (await response.json()).checkoutSessionClientSecret,
            'synthetic_test_secret',
          )
          assert.equal(create.mock.callCount(), 1)
        } finally {
          create.mock.restore()
        }
      },
    )

    await t.test(
      'prevents caching of protected Admin reads after sign-out',
      async () => {
        const product = await prisma.product.findFirstOrThrow()
        for (const path of [
          ...adminReadPaths,
          '/products/admin/' + product.id,
        ]) {
          const res = await request(path, 'GET', admin)
          assert.equal(res.status, 200, path)
          assert.equal(
            res.headers.get('cache-control'),
            'private, no-store',
            path,
          )
        }
      },
    )

    await t.test(
      'allows credentialed reads and writes from the configured Admin origin',
      async () => {
        async function preflight(origin: string) {
          return fetch(`${baseUrl}/categories/1`, {
            method: 'OPTIONS',
            headers: {
              Origin: origin,
              'Access-Control-Request-Method': 'PUT',
              'Access-Control-Request-Headers': 'content-type',
            },
          })
        }
        const allowed = await preflight(adminOrigin)
        assert.equal(allowed.status, 204)
        assert.equal(
          allowed.headers.get('access-control-allow-credentials'),
          'true',
        )
        for (const path of adminReadPaths) {
          const res = await request(path, 'GET', admin)
          assert.equal(res.status, 200, path)
          assert.equal(
            res.headers.get('access-control-allow-origin'),
            adminOrigin,
            path,
          )
          assert.equal(
            res.headers.get('access-control-allow-credentials'),
            'true',
            path,
          )
        }
        assert.equal(
          allowed.headers.get('access-control-allow-origin'),
          adminOrigin,
        )
        assert.match(
          allowed.headers.get('access-control-allow-headers') ?? '',
          /content-type/i,
        )
        assert.equal(
          (await preflight('http://localhost:3002')).headers.get(
            'access-control-allow-origin',
          ),
          null,
        )
      },
    )

    await t.test(
      'rejects signed-out and non-admin requests on every admin route',
      async () => {
        for (const [path, method, body] of [
          ['/categories/admin', 'GET'],
          ['/categories', 'POST', { name: 'Unauthorized', slug: unique }],
          [
            '/categories/2147483647',
            'PUT',
            { name: 'Unauthorized', slug: unique },
          ],
          ['/categories/2147483647', 'DELETE'],
          ['/products/admin', 'GET'],
          ['/products/admin/2147483647', 'GET'],
          ['/products', 'POST', productInput],
          ['/products/2147483647', 'PUT', { price: 30 }],
          ['/products/2147483647/archive', 'PUT', { archived: true }],
          ['/products/2147483647/archive', 'PUT', { archived: false }],
        ] as const) {
          assert.equal(
            (await request(path, method, undefined, body)).status,
            401,
          )
          assert.equal(
            (await request(path, method, customer, body)).status,
            401,
          )
        }
        const publicResponse = await request('/categories', 'GET')
        assert.equal(publicResponse.status, 200)
        const publicCategories = (await publicResponse.json()) as Category[]
        assert.ok(!publicCategories.some(({ slug }) => slug === unique))
        const rejectedProducts = await request(
          `/products?search=${encodeURIComponent(productInput.name)}`,
          'GET',
        )
        assert.equal(rejectedProducts.status, 200)
        assert.deepEqual(await rejectedProducts.json(), [])
      },
    )

    await t.test(
      'rejects a signed bearer token without a local Admin session',
      async () => {
        const token = legacyToken('admin')
        for (const path of adminReadPaths) {
          assert.equal((await request(path, 'GET', token)).status, 401, path)
        }
      },
    )

    await t.test(
      'rejects missing or untrusted origins even with an Admin cookie',
      async () => {
        for (const origin of [
          undefined,
          storefrontOrigin,
          'https://example.org',
        ]) {
          const response = await fetch(baseUrl + '/categories/admin', {
            headers: {
              Cookie: admin.cookie,
              ...(origin && { Origin: origin }),
            },
          })
          assert.equal(response.status, 403)
          assert.equal(
            response.headers.get('access-control-allow-origin'),
            null,
          )
        }
      },
    )

    await t.test(
      'creates a validated category and deletes it while it is empty',
      async () => {
        const invalid = await request('/categories', 'POST', admin, {
          name: 'A reserved category',
          slug: ' All ',
        })
        assert.equal(invalid.status, 400)
        assert.equal((await invalid.json()).error, 'Invalid category')

        const body = { name: 'Accessories Preview', slug: `${unique}-empty` }
        const created = await request('/categories', 'POST', admin, {
          ...body,
          name: ` ${body.name} `,
        })
        assert.equal(created.status, 201)
        const category = (await created.json()) as Category
        categoryIds.push(category.id)
        assert.deepEqual(category, { id: category.id, ...body })
        assert.equal(
          (await request('/categories', 'POST', admin, body)).status,
          409,
        )

        const deleted = await request(
          `/categories/${category.id}`,
          'DELETE',
          admin,
        )
        assert.equal(deleted.status, 200)
        assert.deepEqual(await deleted.json(), category)
        assert.equal(
          (await request(`/categories/${category.id}`, 'DELETE', admin)).status,
          404,
        )
      },
    )

    await t.test(
      'shows a category in the storefront only while it has active products',
      async () => {
        const category = await prisma.category.create({
          data: { name: 'Seasonal', slug: `${unique}-seasonal` },
        })
        categoryIds.push(category.id)

        async function checkCategory(
          productCount: number,
          activeProductCount: number,
        ) {
          const visible = await request('/categories', 'GET')
          assert.equal(visible.status, 200)
          const categories = (await visible.json()) as Category[]
          assert.deepEqual(
            categories.find(({ id }) => id === category.id),
            activeProductCount > 0 ? category : undefined,
          )
          const all = await request('/categories/admin', 'GET', admin)
          assert.equal(all.status, 200)
          const adminCategories = (await all.json()) as AdminCategoryType[]
          assert.deepEqual(
            adminCategories.find(({ id }) => id === category.id),
            { ...category, productCount, activeProductCount },
          )
        }

        await checkCategory(0, 0)
        const active = await prisma.product.create({
          data: { ...productInput, categorySlug: category.slug },
        })
        productIds.push(active.id)
        const archived = await prisma.product.create({
          data: {
            ...productInput,
            categorySlug: category.slug,
            archivedAt: new Date(),
          },
        })
        productIds.push(archived.id)
        await checkCategory(2, 1)

        const archive = (archived: boolean) =>
          request(`/products/${active.id}/archive`, 'PUT', admin, { archived })
        assert.equal((await archive(true)).status, 204)
        await checkCategory(2, 0)
        assert.equal((await archive(false)).status, 204)
        await checkCategory(2, 1)
      },
    )

    await t.test(
      'renames a category, keeps its product linked, and returns 409 if deleted',
      async () => {
        const category = await prisma.category.create({
          data: { name: 'Demo Shoes', slug: unique },
        })
        categoryIds.push(category.id)
        const product = await prisma.product.create({
          data: {
            name: 'Demo Sneaker',
            shortDescription: 'A sample for the Admin category tests.',
            description: 'A sample sneaker for the Admin category tests.',
            price: 45,
            colors: ['gray'],
            sizes: ['40'],
            images: { gray: '/products/6g.png' },
            categorySlug: category.slug,
            createdAt: new Date('2026-01-02T00:00:00.001Z'),
          },
        })
        productIds.push(product.id)

        const adminList = await request('/categories/admin', 'GET', admin)
        assert.equal(adminList.status, 200)
        const categories = (await adminList.json()) as AdminCategoryType[]
        assert.deepEqual(
          categories.find(({ id }) => id === category.id),
          {
            ...category,
            productCount: 1,
            activeProductCount: 1,
          },
        )

        const edit = { name: 'Demo Footwear', slug: `${unique}-renamed` }
        const changed = await request(
          `/categories/${category.id}`,
          'PUT',
          admin,
          edit,
        )
        assert.equal(changed.status, 200)
        const expected = { id: category.id, ...edit }
        assert.deepEqual(await changed.json(), expected)

        const publicList = (await (
          await request('/categories', 'GET')
        ).json()) as Category[]
        assert.deepEqual(
          publicList.find(({ id }) => id === category.id),
          expected,
        )
        const filtered = await request(`/products?category=${edit.slug}`, 'GET')
        assert.equal(filtered.status, 200)
        assert.deepEqual(
          ((await filtered.json()) as { id: number }[]).map(({ id }) => id),
          [product.id],
        )
        assert.deepEqual(
          await (
            await request(`/products?category=${category.slug}`, 'GET')
          ).json(),
          [],
        )

        const rejected = await request(
          `/categories/${category.id}`,
          'DELETE',
          admin,
        )
        assert.equal(rejected.status, 409)
        assert.match((await rejected.json()).error, /still has products/)
      },
    )

    await t.test(
      'returns 400 for an invalid ID and 404 for a missing category',
      async () => {
        const body = { name: 'Missing', slug: unique }
        assert.equal(
          (await request('/categories/2147483648', 'PUT', admin, body)).status,
          400,
        )
        assert.equal(
          (await request('/categories/2147483647', 'PUT', admin, body)).status,
          404,
        )
      },
    )

    await t.test(
      'validates product fields and category references',
      async () => {
        for (const input of [
          { ...productInput, price: 29.5 },
          { ...productInput, images: {} },
          { ...productInput, images: { gray: 'invalid.png' } },
          {
            ...productInput,
            images: { gray: 'https://img.clerk.com/image.png' },
          },
          {
            ...productInput,
            images: { gray: 'https://unconfigured.example/image.png' },
          },
          { ...productInput, stripeSyncStatus: 'SYNCED' },
        ]) {
          const invalid = await request('/products', 'POST', admin, input)
          if (invalid.status === 201) productIds.push((await invalid.json()).id)
          assert.equal(invalid.status, 400)
          assert.equal((await invalid.json()).error, 'Invalid product')
        }

        const missingCategory = await request('/products', 'POST', admin, {
          ...productInput,
          categorySlug: `${unique}-missing`,
        })
        assert.equal(missingCategory.status, 400)
        assert.deepEqual(await missingCategory.json(), {
          error: 'Selected category no longer exists',
        })
      },
    )

    await t.test(
      'creates a product visible in the Admin list and storefront',
      async () => {
        const category = await prisma.category.create({
          data: { name: 'Preview Clothing', slug: `${unique}-clothing` },
        })
        categoryIds.push(category.id)

        const fields = { ...productInput, categorySlug: category.slug }
        const createdResponse = await request(
          '/products',
          'POST',
          admin,
          fields,
        )
        assert.equal(createdResponse.status, 201)
        const created = (await createdResponse.json()) as ProductType
        assert.ok(Number.isInteger(created.id) && created.id > 0)
        productIds.push(created.id)
        assert.deepEqual(created, {
          id: created.id,
          ...fields,
          createdAt: new Date(created.createdAt).toISOString(),
          updatedAt: new Date(created.updatedAt).toISOString(),
        })

        const adminList = await request('/products/admin', 'GET', admin)
        assert.equal(adminList.status, 200)
        const products = (await adminList.json()) as AdminProductType[]
        assert.deepEqual(
          products.find(({ id }) => id === created.id),
          {
            ...created,
            category,
            archivedAt: null,
          } satisfies AdminProductType,
        )

        const filtered = await request(
          `/products?category=${category.slug}`,
          'GET',
        )
        assert.equal(filtered.status, 200)
        assert.deepEqual(await filtered.json(), [created])

        const detail = await request(`/products/${created.id}`, 'GET')
        assert.equal(detail.status, 200)
        assert.deepEqual(await detail.json(), created)
      },
    )

    await t.test(
      'rejects invalid updates without changing the product',
      async () => {
        const product = await prisma.product.create({ data: productInput })
        productIds.push(product.id)
        const detailPath = `/products/${product.id}`

        for (const fields of [
          {},
          { price: 25.5 },
          { colors: ['gray', 'blue'] },
          { images: { gray: 'unsupported.png' } },
          { stripeSyncStatus: 'SYNCED' },
          { archivedAt: null },
        ]) {
          const response = await request(detailPath, 'PUT', admin, fields)
          assert.equal(response.status, 400)
          assert.equal((await response.json()).error, 'Invalid product')
        }
        const missingCategory = await request(detailPath, 'PUT', admin, {
          categorySlug: `${unique}-missing`,
        })
        assert.equal(missingCategory.status, 400)
        assert.deepEqual(await missingCategory.json(), {
          error: 'Selected category no longer exists',
        })
        assert.equal(
          (await request('/products/2147483648', 'PUT', admin, { price: 30 }))
            .status,
          400,
        )
        const missingProduct = await request(
          '/products/2147483647',
          'PUT',
          admin,
          { price: 30 },
        )
        assert.equal(missingProduct.status, 404)
        assert.equal((await missingProduct.json()).error, 'Product not found')
        assert.deepEqual(
          await prisma.product.findUnique({ where: { id: product.id } }),
          product,
        )
      },
    )

    await t.test(
      'combines concurrent partial edits and exposes the result in the storefront',
      async () => {
        const product = await prisma.product.create({ data: productInput })
        productIds.push(product.id)
        const detailPath = `/products/${product.id}`
        const name = `Edited ${product.name}`
        const responses = await Promise.all([
          request(detailPath, 'PUT', admin, { price: 39 }),
          request(detailPath, 'PUT', admin, { name }),
        ])
        for (const response of responses) assert.equal(response.status, 200)

        const snapshot = await request(detailPath, 'GET')
        assert.equal(snapshot.status, 200)
        const { updatedAt, ...edited } = await snapshot.json()
        assert.ok(Date.parse(updatedAt) >= product.updatedAt.getTime())
        assert.deepEqual(edited, {
          ...productInput,
          id: product.id,
          name,
          price: 39,
          createdAt: product.createdAt.toISOString(),
        })
      },
    )

    await t.test(
      'rejects a concurrent edit that would leave a color without an image',
      async () => {
        const images = { ...productInput.images, blue: '/products/8b.png' }
        const product = await prisma.product.create({
          data: { ...productInput, images },
        })
        productIds.push(product.id)
        const detailPath = `/products/${product.id}`
        const responses = await Promise.all([
          request(detailPath, 'PUT', admin, { colors: ['gray', 'blue'] }),
          request(detailPath, 'PUT', admin, { images: productInput.images }),
        ])

        assert.deepEqual(
          responses.map(({ status }) => status).sort(),
          [200, 400],
        )
        const rejected = responses.find(({ status }) => status === 400)!
        assert.equal((await rejected.json()).error, 'Invalid product')
        const saved = await prisma.product.findUniqueOrThrow({
          where: { id: product.id },
        })
        assert.ok(
          saved.colors.every(
            (color) => (saved.images as Record<string, string>)[color],
          ),
        )
      },
    )

    await t.test(
      'archives and restores the same product without exposing it to public reads while archived',
      async () => {
        const category = await prisma.category.create({
          data: { name: 'Archive Test', slug: `${unique}-archive` },
        })
        categoryIds.push(category.id)
        const product = await prisma.product.create({
          data: {
            ...productInput,
            name: `Archived T-Shirt ${unique}`,
            categorySlug: category.slug,
          },
        })
        productIds.push(product.id)
        const detailPath = `/products/${product.id}`
        const adminDetailPath = `/products/admin/${product.id}`
        const archivePath = `${detailPath}/archive`
        const categoryPath = `/products?category=${category.slug}`
        const searchPath = `/products?search=${encodeURIComponent(product.name)}`
        const previous = await (await request(detailPath, 'GET')).json()

        const archive = (archived: boolean) =>
          request(archivePath, 'PUT', admin, { archived })
        const concurrentArchives = await Promise.all([
          archive(true),
          archive(true),
        ])
        assert.deepEqual(
          concurrentArchives.map(({ status }) => status),
          [204, 204],
        )
        assert.equal((await request(detailPath, 'GET')).status, 404)
        assert.deepEqual(await (await request(categoryPath, 'GET')).json(), [])
        assert.deepEqual(await (await request(searchPath, 'GET')).json(), [])

        const detail = await request(adminDetailPath, 'GET', admin)
        assert.equal(detail.status, 200)
        const archivedProduct = await detail.json()
        assert.equal(
          new Date(archivedProduct.archivedAt).toISOString(),
          archivedProduct.archivedAt,
        )
        const adminList = await request('/products/admin', 'GET', admin)
        assert.equal(adminList.status, 200)
        const adminProducts = (await adminList.json()) as { id: number }[]
        assert.deepEqual(
          adminProducts.find(({ id }) => id === product.id),
          {
            ...archivedProduct,
            category,
          },
        )

        assert.equal((await archive(true)).status, 204)
        assert.deepEqual(
          await (await request(adminDetailPath, 'GET', admin)).json(),
          archivedProduct,
        )
        assert.equal(
          (await request(`/categories/${category.id}`, 'DELETE', admin)).status,
          409,
        )

        const edit = await request(detailPath, 'PUT', admin, {
          price: product.price + 1,
        })
        assert.equal(edit.status, 200)
        assert.equal((await request(detailPath, 'GET')).status, 404)
        assert.equal((await archive(false)).status, 204)
        const restored = await request(detailPath, 'GET')
        assert.equal(restored.status, 200)
        const restoredProduct = await restored.json()
        assert.deepEqual(restoredProduct, {
          ...previous,
          price: product.price + 1,
          updatedAt: restoredProduct.updatedAt,
        })
        assert.deepEqual(await (await request(categoryPath, 'GET')).json(), [
          restoredProduct,
        ])
        assert.deepEqual(await (await request(searchPath, 'GET')).json(), [
          restoredProduct,
        ])
        assert.equal((await archive(false)).status, 204)
        assert.deepEqual(
          await (await request(detailPath, 'GET')).json(),
          restoredProduct,
        )
      },
    )

    await t.test(
      'rejects malformed archive requests and missing products',
      async () => {
        const invalidId = await request(
          '/products/2147483648/archive',
          'PUT',
          admin,
          {
            archived: true,
          },
        )
        assert.equal(invalidId.status, 400)
        for (const body of [{}, { archived: 'false' }, { archived: null }]) {
          assert.equal(
            (await request('/products/1/archive', 'PUT', admin, body)).status,
            400,
          )
        }
        const missingProduct = await request(
          '/products/2147483647/archive',
          'PUT',
          admin,
          {
            archived: false,
          },
        )
        assert.equal(missingProduct.status, 404)
        assert.equal(
          (await request('/products/admin/2147483647', 'GET', admin)).status,
          404,
        )
      },
    )

    await t.test(
      'prices a fresh checkout with the current Admin catalog price and availability',
      async () => {
        const { CheckoutPricingService } =
          require('../dist/modules/checkout/checkout-pricing.service.js') as typeof import('../src/modules/checkout/checkout-pricing.service')
        const pricing = app.get(CheckoutPricingService)
        const product = await prisma.product.create({
          data: { ...productInput, price: 25 },
        })
        productIds.push(product.id)
        const otherProduct = await prisma.product.create({
          data: { ...productInput, name: `Other ${product.name}`, price: 8 },
        })
        productIds.push(otherProduct.id)
        const item = {
          productId: String(product.id),
          quantity: 2,
          selectedSize: 'm',
          selectedColor: 'gray',
        }
        const cart = { cart: [item] }
        const original = await pricing.priceCart(cart)
        assert.deepEqual(original, {
          currency: 'usd',
          amountTotal: 5_000,
          items: [{ ...item, name: product.name, unitAmount: 2_500 }],
        })

        const update = await request(`/products/${product.id}`, 'PUT', admin, {
          price: 27,
        })
        assert.equal(update.status, 200)
        const repriced = await pricing.priceCart(cart)
        assert.deepEqual(repriced, {
          currency: 'usd',
          amountTotal: 5_400,
          items: [{ ...item, name: product.name, unitAmount: 2_700 }],
        })
        assert.deepEqual(await pricing.priceCart(cart), repriced)
        const otherItem = {
          ...item,
          productId: String(otherProduct.id),
          quantity: 1,
        }
        assert.deepEqual(await pricing.priceCart({ cart: [item, otherItem] }), {
          currency: 'usd',
          amountTotal: 6_200,
          items: [
            ...repriced.items,
            { ...otherItem, name: otherProduct.name, unitAmount: 800 },
          ],
        })

        const rejectsCart = (value: unknown, code: string) =>
          assert.rejects(pricing.priceCart(value), (error: unknown) => {
            assert.ok(error instanceof BadRequestException)
            assert.equal((error.getResponse() as { code: string }).code, code)
            return true
          })

        await rejectsCart({ cart: [] }, 'INVALID_CHECKOUT_REQUEST')
        for (const changes of [
          { quantity: 0 },
          { quantity: 1.5 },
          { unitAmount: 1 },
        ]) {
          await rejectsCart(
            { cart: [{ ...item, ...changes }] },
            'INVALID_CHECKOUT_REQUEST',
          )
        }
        for (const [changes, code] of [
          [{ productId: '1e0' }, 'INVALID_PRODUCT_ID'],
          [{ productId: '2147483648' }, 'INVALID_PRODUCT_ID'],
          [{ productId: '2147483647' }, 'PRODUCT_UNAVAILABLE'],
          [{ selectedSize: 'xxl' }, 'INVALID_PRODUCT_SIZE'],
          [{ selectedColor: 'green' }, 'INVALID_PRODUCT_COLOR'],
          [{ quantity: Number.MAX_SAFE_INTEGER }, 'INVALID_CHECKOUT_AMOUNT'],
        ] as const) {
          await rejectsCart({ cart: [{ ...item, ...changes }] }, code)
        }

        const archivePath = `/products/${product.id}/archive`
        assert.equal(
          (await request(archivePath, 'PUT', admin, { archived: true })).status,
          204,
        )
        await rejectsCart(cart, 'PRODUCT_UNAVAILABLE')
        assert.equal(
          (await request(archivePath, 'PUT', admin, { archived: false }))
            .status,
          204,
        )
        assert.deepEqual(await pricing.priceCart(cart), repriced)

        await prisma.product.update({
          where: { id: product.id },
          data: { price: 0 },
        })
        await rejectsCart(cart, 'INVALID_PRODUCT_PRICE')
      },
    )

    await t.test(
      'rejects new unsigned images locally even without credentials and keeps existing images editable',
      async () => {
        const data = {
          ...productInput,
          images: {
            gray: 'https://res.cloudinary.com/demo/image/upload/legacy.jpg',
          },
        }
        const product = await prisma.product.create({ data })
        productIds.push(product.id)
        const path = '/products/' + product.id
        const keys = [
          'STORE_CLOUDINARY_CLOUD_NAME',
          'STORE_CLOUDINARY_API_KEY',
          'STORE_CLOUDINARY_API_SECRET',
          'STORE_CLOUDINARY_UPLOAD_PRESET',
        ]
        const previous = keys.map((key) => process.env[key]!)
        try {
          for (const key of keys) process.env[key] = ''
          const created = await request('/products', 'POST', admin, data)
          if (created.status === 201) productIds.push((await created.json()).id)
          assert.equal(created.status, 400)
          assert.equal((await created.json()).error, 'IMAGE_RECEIPT_REQUIRED')
          const replacement = await request(path, 'PUT', admin, {
            images: {
              gray: 'https://res.cloudinary.com/demo/image/upload/other.jpg',
            },
          })
          assert.equal(replacement.status, 400)
          const edited = await request(path, 'PUT', admin, {
            price: 31,
            images: data.images,
          })
          assert.equal(edited.status, 200)
          assert.deepEqual((await edited.json()).images, data.images)
        } finally {
          keys.forEach((key, index) => {
            process.env[key] = previous[index]!
          })
        }
      },
    )

    const preparePath = '/admin/product-images/prepare'
    // Synthetic Cloudinary response vectors generated independently with OpenSSL.
    const receipt = {
      public_id: 'products/83644902-8104-45db-a782-9dcc19dc94d3',
      version: 1764950401,
      signature: '24105b3f5e5e966d65d8d702211d4df9f9b4aace',
    }
    const imageUrl =
      'https://res.cloudinary.com/demo/image/upload/v1764950401/products/83644902-8104-45db-a782-9dcc19dc94d3'
    await t.test(
      'only an Admin session from the Admin origin can request a signed upload',
      async () => {
        assert.equal((await request(preparePath, 'POST')).status, 401)
        assert.equal((await request(preparePath, 'POST', customer)).status, 401)
        const wrongOrigin = await fetch(baseUrl + preparePath, {
          method: 'POST',
          headers: { Origin: storefrontOrigin, Cookie: admin.cookie },
        })
        assert.equal(wrongOrigin.status, 403)
        assert.equal(
          (await request(preparePath, 'POST', admin, { public_id: 'override' }))
            .status,
          400,
        )

        const response = await request(preparePath, 'POST', admin, {})
        assert.equal(response.status, 200)
        assert.equal(response.headers.get('cache-control'), 'private, no-store')
        const plan = await response.json()
        const { public_id, timestamp } = plan.fields
        assert.match(public_id, /^products\/[0-9a-f-]{36}$/)
        assert.ok(Math.abs(Number(timestamp) - Date.now() / 1000) < 10)
        const signature = createHash('sha256')
          .update(
            `overwrite=false&public_id=${public_id}&timestamp=${timestamp}&upload_preset=signed_productstest-only`,
          )
          .digest('hex')
        assert.deepEqual(plan, {
          uploadUrl: 'https://api.cloudinary.com/v1_1/demo/image/upload',
          fields: {
            api_key: '12345',
            public_id,
            timestamp,
            upload_preset: 'signed_products',
            overwrite: 'false',
            signature,
          },
        })
        const next = await request(preparePath, 'POST', admin)
        assert.equal(next.status, 200)
        assert.notEqual((await next.json()).fields.public_id, public_id)
      },
    )

    await t.test(
      'missing credentials do not expose secrets or disable catalog reads',
      async () => {
        delete process.env.STORE_CLOUDINARY_API_SECRET
        try {
          const response = await request(preparePath, 'POST', admin)
          assert.equal(response.status, 503)
          assert.deepEqual(await response.json(), {
            error: 'IMAGE_UPLOAD_NOT_CONFIGURED',
          })
          assert.equal(
            (
              await request('/products', 'POST', admin, {
                ...productInput,
                images: { gray: receipt },
              })
            ).status,
            503,
          )
          assert.equal((await request('/products', 'GET')).status, 200)
        } finally {
          process.env.STORE_CLOUDINARY_API_SECRET = 'test-only'
        }
      },
    )

    await t.test(
      'verifies image receipts on create and update and persists only delivery URLs',
      async () => {
        const created = await request('/products', 'POST', admin, {
          ...productInput,
          images: { gray: receipt },
        })
        assert.equal(created.status, 201)
        const product = await created.json()
        productIds.push(product.id)
        assert.deepEqual(product.images, { gray: imageUrl })
        const path = '/products/' + product.id
        const updated = await request(path, 'PUT', admin, {
          colors: ['gray', 'blue'],
          images: {
            gray: imageUrl,
            blue: {
              ...receipt,
              signature:
                'c1e583329d05d2567cfa724fcbe767350348e0497e67a0750168efa3248b9a01',
            },
          },
        })
        assert.equal(updated.status, 200)
        const stored = await prisma.product.findUniqueOrThrow({
          where: { id: product.id },
        })
        assert.deepEqual(stored.images, { gray: imageUrl, blue: imageUrl })
        const detail = await request(path, 'GET')
        assert.deepEqual((await detail.json()).images, stored.images)
      },
    )

    await t.test(
      'rejects forged or unsigned Cloudinary replacements and preserves existing product images',
      async () => {
        const legacy =
          'https://res.cloudinary.com/previous/image/upload/example.jpg'
        const product = await prisma.product.create({
          data: { ...productInput, images: { gray: legacy } },
        })
        productIds.push(product.id)
        const path = '/products/' + product.id
        assert.equal(
          (await request(path, 'PUT', admin, { price: 30 })).status,
          200,
        )
        assert.equal(
          (await request(path, 'PUT', admin, { images: { gray: legacy } }))
            .status,
          200,
        )
        for (const invalid of [
          imageUrl,
          'https://res.cloudinary.com/other/image/upload/example.jpg',
          { ...receipt, version: receipt.version + 1 },
          { ...receipt, public_id: 'products/' + randomUUID() },
          { ...receipt, signature: 'f'.repeat(64) },
          { ...receipt, secure_url: imageUrl },
        ]) {
          const images = { gray: invalid }
          const created = await request('/products', 'POST', admin, {
            ...productInput,
            images,
          })
          if (created.status === 201) productIds.push((await created.json()).id)
          assert.equal(created.status, 400)
          const updated = await request(path, 'PUT', admin, {
            images,
            price: 99,
          })
          assert.equal(updated.status, 400)
        }
        const stored = await prisma.product.findUniqueOrThrow({
          where: { id: product.id },
        })
        assert.equal(stored.price, 30)
        assert.deepEqual(stored.images, { gray: legacy })
      },
    )
  },
)
