import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import Stripe from 'stripe'

test(
  'receives and persists Stripe webhooks over HTTP',
  { skip: !process.env.STORE_DATABASE_URL && 'STORE_DATABASE_URL is required' },
  async (t) => {
    const database = new URL(process.env.STORE_DATABASE_URL!)
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(database.hostname))
    const { createStoreApp } =
      require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
    const { PrismaService } =
      require('../dist/database/prisma.service.js') as typeof import('../src/database/prisma.service')

    const app = await createStoreApp({ logger: false })
    const prisma = app.get(PrismaService)
    const previousSecret = process.env.STRIPE_WEBHOOK_SECRET
    const secret = `whsec_${randomUUID()}`
    process.env.STRIPE_WEBHOOK_SECRET = secret
    const fixtureIds: string[] = []
    t.after(async () => {
      if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET
      else process.env.STRIPE_WEBHOOK_SECRET = previousSecret
      try {
        if (fixtureIds.length) {
          await prisma.stripeWebhookInboxEvent.deleteMany({
            where: { id: { in: fixtureIds } },
          })
        }
      } finally {
        await app.close()
      }
    })

    await app.listen(0, '127.0.0.1')
    const url = `${await app.getUrl()}/webhooks/stripe`

    const event = (livemode = false) => {
      const id = `evt_${randomUUID()}`
      fixtureIds.push(id)
      return {
        id,
        type: 'checkout.session.completed',
        object: 'event',
        created: Math.floor(Date.now() / 1000),
        livemode,
        data: {
          object: { id: `cs_test_${randomUUID()}`, object: 'checkout.session' },
        },
      }
    }
    const sign = (payload: string) =>
      Stripe.webhooks.generateTestHeaderString({ payload, secret })

    function deliver(payload: string, signature?: string) {
      return fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(signature && { 'Stripe-Signature': signature }),
        },
        body: payload,
      })
    }

    await t.test(
      'Vercel persists before publishing and repairs a failed publish on signed redelivery',
      async () => {
        const { StripeEventQueue } =
          require('../dist/modules/payments/stripe-event-queue.js') as typeof import('../src/modules/payments/stripe-event-queue')
        const fixture = event()
        const payload = JSON.stringify(fixture)
        const previous = process.env.VERCEL
        let calls = 0
        const publish = t.mock.method(
          app.get(StripeEventQueue),
          'publish',
          async (id: string) => {
            assert.equal(id, fixture.id)
            const stored =
              await prisma.stripeWebhookInboxEvent.findUniqueOrThrow({
                where: { id },
              })
            assert.equal(stored.status, 'PENDING')
            if (++calls === 1) throw new Error('Queue unavailable')
          },
        )
        try {
          process.env.VERCEL = '1'
          assert.equal((await deliver(payload, sign(payload))).status, 503)
          assert.equal(calls, 1)
          assert.equal((await deliver(payload, sign(payload))).status, 200)
          assert.equal(calls, 2)
          await prisma.stripeWebhookInboxEvent.update({
            where: { id: fixture.id },
            data: { status: 'PROCESSED' },
          })
          assert.equal((await deliver(payload, sign(payload))).status, 200)
          const ignored = JSON.stringify({
            ...event(),
            type: 'product.created',
          })
          assert.equal((await deliver(ignored, sign(ignored))).status, 200)
          assert.equal(calls, 2)
        } finally {
          publish.mock.restore()
          if (previous === undefined) delete process.env.VERCEL
          else process.env.VERCEL = previous
        }
      },
    )

    await t.test(
      'verifies the original bytes and saves concurrent deliveries once',
      async () => {
        const fixture = event()
        const payload = JSON.stringify(fixture, null, 2) + '\n'
        const signature = sign(payload)
        const responses = await Promise.all(
          Array.from({ length: 3 }, () => deliver(payload, signature)),
        )
        for (const response of responses) {
          assert.equal(response.status, 200)
          assert.deepEqual(await response.json(), { received: true })
        }
        const rows = await prisma.stripeWebhookInboxEvent.findMany({
          where: { id: fixture.id },
        })
        assert.equal(rows.length, 1)
        assert.equal(rows[0]?.eventType, fixture.type)
        assert.equal(rows[0]?.stripeCreatedAt.getTime(), fixture.created * 1000)
        assert.equal(rows[0]?.stripeSessionId, fixture.data.object.id)
        assert.equal((await deliver(payload, signature)).status, 200)
        assert.deepEqual(
          await prisma.stripeWebhookInboxEvent.findUnique({
            where: { id: fixture.id },
          }),
          rows[0],
        )
      },
    )

    await t.test(
      'returns a configuration error with no signing secret',
      async () => {
        const fixture = event()
        const payload = JSON.stringify(fixture)
        delete process.env.STRIPE_WEBHOOK_SECRET
        try {
          const response = await deliver(payload, sign(payload))
          assert.equal(response.status, 503)
          assert.deepEqual(await response.json(), {
            error: { code: 'WEBHOOK_NOT_CONFIGURED' },
          })
          assert.equal(
            await prisma.stripeWebhookInboxEvent.count({
              where: { id: fixture.id },
            }),
            0,
          )
        } finally {
          process.env.STRIPE_WEBHOOK_SECRET = secret
        }
      },
    )

    await t.test(
      'rejects missing or invalid signatures and live-mode events',
      async () => {
        const fixture = event()
        const payload = JSON.stringify(fixture)
        const live = event(true)
        const livePayload = JSON.stringify(live)
        assert.equal((await deliver(payload)).status, 400)
        assert.equal((await deliver(payload + '\n', sign(payload))).status, 400)
        assert.equal(
          (await deliver(livePayload, sign(livePayload))).status,
          400,
        )
        assert.equal(
          await prisma.stripeWebhookInboxEvent.count({
            where: { id: { in: [fixture.id, live.id] } },
          }),
          0,
        )
      },
    )

    await t.test(
      'rejects a signed dispute webhook without a dispute object',
      async () => {
        const fixture = { ...event(), type: 'charge.dispute.created' }
        const payload = JSON.stringify(fixture)
        const response = await deliver(payload, sign(payload))
        assert.equal(response.status, 400)
        assert.equal(
          await prisma.stripeWebhookInboxEvent.count({
            where: { id: fixture.id },
          }),
          0,
        )
      },
    )

    await t.test(
      'returns a retryable error when the database write fails',
      async (step) => {
        const { StripeWebhookInboxService } =
          require('../dist/modules/payments/stripe-webhook-inbox.service.js') as typeof import('../src/modules/payments/stripe-webhook-inbox.service')
        const inbox = app.get(StripeWebhookInboxService)
        const fixture = event()
        const payload = JSON.stringify(fixture)
        const signature = sign(payload)
        const failure = step.mock.method(inbox, 'record', async () => {
          throw new Error('Simulated database write failure')
        })
        const failed = await deliver(payload, signature)
        assert.equal(failed.status, 503)
        assert.deepEqual(await failed.json(), {
          error: { code: 'WEBHOOK_PERSISTENCE_FAILED' },
        })
        assert.equal(
          await prisma.stripeWebhookInboxEvent.count({
            where: { id: fixture.id },
          }),
          0,
        )

        failure.mock.restore()
        const retry = await deliver(payload, signature)
        assert.equal(retry.status, 200)
        assert.equal(
          await prisma.stripeWebhookInboxEvent.count({
            where: { id: fixture.id },
          }),
          1,
        )
      },
    )
  },
)
