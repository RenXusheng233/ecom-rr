import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type {
  StripeCheckoutGateway,
  StripeCheckoutSession,
  StripeCheckoutStatus,
} from '../src/modules/checkout/stripe-checkout.gateway'
import { requireE2eEnvironment } from './e2e-environment'

function localCheckoutGateway(): Pick<
  StripeCheckoutGateway,
  | 'getSandboxAccountId'
  | 'getReturnUrl'
  | 'create'
  | 'retrieve'
  | 'retrieveForStatus'
> {
  const sessions = new Map<
    string,
    StripeCheckoutSession & StripeCheckoutStatus
  >()
  const retrieve = async (id: string) => {
    const session = [...sessions.values()].find((entry) => entry.id === id)
    assert.ok(session, 'Unknown local checkout session')
    return session
  }
  return {
    getSandboxAccountId: async () => 'acct_e2e',
    getReturnUrl: () =>
      `${process.env.STORE_CHECKOUT_RETURN_ORIGIN}/return?session_id={CHECKOUT_SESSION_ID}`,
    async create(params, key) {
      const attemptId = params.metadata?.checkoutAttemptId
      assert.ok(
        typeof attemptId === 'string' &&
          params.client_reference_id === attemptId,
      )
      assert.equal(key, `checkout-session:${attemptId}:v1`)
      const existing = sessions.get(key)
      if (existing) return existing

      assert.ok(params.mode === 'payment' && params.line_items?.length)
      const amountTotal = params.line_items.reduce((total, item) => {
        const price = item.price_data
        assert.ok(
          price?.currency === 'usd' && price.unit_amount && item.quantity,
        )
        return total + price.unit_amount * item.quantity
      }, 0)
      const id = `cs_test_e2e_${randomUUID()}`
      const session = {
        id,
        // Only the local Stripe.js stand-in reads this synthetic value.
        clientSecret: `${id}_secret_${amountTotal}`,
        checkoutAttemptId: attemptId,
        clientReferenceId: params.client_reference_id,
        amountTotal,
        currency: 'usd',
        livemode: false,
        mode: params.mode,
        status: 'open',
        paymentStatus: 'unpaid',
        stripePaymentIntentId: null,
        intentStatus: null,
        hasPaymentError: false,
      } satisfies StripeCheckoutSession & StripeCheckoutStatus
      sessions.set(key, session)
      return session
    },
    retrieve,
    retrieveForStatus: retrieve,
  }
}

async function start() {
  requireE2eEnvironment()
  process.env.NODE_ENV = 'development'
  // Use the compiled app so Nest receives the same decorator metadata as in production.
  const { createStoreApp } =
    require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
  const { StripeCheckoutGateway } =
    require('../dist/modules/checkout/stripe-checkout.gateway.js') as typeof import('../src/modules/checkout/stripe-checkout.gateway')
  const { StripeWebhookWorker } =
    require('../dist/modules/payments/stripe-webhook.worker.js') as typeof import('../src/modules/payments/stripe-webhook.worker')

  const app = await createStoreApp()
  Object.assign(app.get(StripeCheckoutGateway), localCheckoutGateway())
  app.enableShutdownHooks()
  await app.listen(Number(process.env.PORT), '127.0.0.1')
  app.get(StripeWebhookWorker).start()
}

void start()
