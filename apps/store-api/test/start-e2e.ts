import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  StripeCheckoutGateway,
  StripeCheckoutSession,
  StripeCheckoutStatus,
} from '../src/modules/checkout/stripe-checkout.gateway'
import { requireE2eEnvironment } from './e2e-environment'

type LocalSession = StripeCheckoutSession & StripeCheckoutStatus

// Playwright can change one session after the payment form has loaded.
// Supply Stripe fields so the real Store API determines the allowed action.
function currentSession(session: LocalSession): LocalSession {
  const file = join(process.env.E2E_DIR!, session.id)
  if (!existsSync(file)) return session
  const stripePaymentIntentId = `pi_e2e_${session.checkoutAttemptId}`
  switch (readFileSync(file, 'utf8')) {
    case 'PAID':
      return {
        ...session,
        status: 'complete',
        stripePaymentIntentId,
        paymentStatus: 'paid',
        intentStatus: 'succeeded',
      }
    case 'EXPIRED':
      return { ...session, status: 'expired' }
    case 'PROCESSING':
      return {
        ...session,
        status: 'complete',
        stripePaymentIntentId,
        intentStatus: 'processing',
      }
    case 'FAILED':
      return {
        ...session,
        status: 'complete',
        stripePaymentIntentId,
        intentStatus: 'requires_payment_method',
        hasPaymentError: true,
      }
    default:
      throw new Error('Unknown local Stripe scenario')
  }
}

function localCheckoutGateway(): Pick<
  StripeCheckoutGateway,
  | 'getSandboxAccountId'
  | 'getReturnUrl'
  | 'create'
  | 'retrieve'
  | 'retrieveForStatus'
  | 'retrieveForConfirmation'
> {
  const sessions = new Map<string, LocalSession>()
  const retrieve = async (id: string) => {
    const session = [...sessions.values()].find((entry) => entry.id === id)
    assert.ok(session, 'Unknown local checkout session')
    return currentSession(session)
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
      const id = `cs_test_e2e_${randomUUID().replaceAll('-', '')}`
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
      } satisfies LocalSession
      sessions.set(key, session)
      return session
    },
    retrieve,
    retrieveForStatus: retrieve,
    retrieveForConfirmation: retrieve,
  }
}

async function start() {
  requireE2eEnvironment()
  const secret = process.env.E2E_WEBHOOK_SECRET
  assert.ok(
    secret?.startsWith('whsec_e2e_'),
    'Missing disposable webhook secret',
  )
  process.env.STRIPE_WEBHOOK_SECRET = secret
  const imageSecret = process.env.E2E_CLOUDINARY_SECRET
  assert.ok(imageSecret, 'Missing disposable image signing secret')
  process.env.STORE_CLOUDINARY_CLOUD_NAME = 'e2e'
  process.env.STORE_CLOUDINARY_API_KEY = '12345'
  process.env.STORE_CLOUDINARY_API_SECRET = imageSecret
  process.env.STORE_CLOUDINARY_UPLOAD_PRESET = 'e2e_products'
  process.env.NODE_ENV = 'development'
  // Use the compiled app so Nest receives the same decorator metadata as in production.
  const { createStoreApp } =
    require('../dist/create-store-app.js') as typeof import('../src/create-store-app')
  const { StripeCheckoutGateway } =
    require('../dist/modules/checkout/stripe-checkout.gateway.js') as typeof import('../src/modules/checkout/stripe-checkout.gateway')
  const { StripeWebhookWorker } =
    require('../dist/modules/payments/stripe-webhook.worker.js') as typeof import('../src/modules/payments/stripe-webhook.worker')
  const { ProductImageUpload } =
    require('../dist/modules/storage/product-image-upload.js') as typeof import('../src/modules/storage/product-image-upload')

  const app = await createStoreApp()
  Object.assign(app.get(StripeCheckoutGateway), localCheckoutGateway())
  // Verify the real receipt format, then keep both Next.js image optimizers local.
  const uploads = app.get(ProductImageUpload)
  const verify = uploads.verify.bind(uploads)
  uploads.verify = async (receipt) => {
    await verify(receipt)
    return '/products/1gr.png'
  }
  app.enableShutdownHooks()
  await app.listen(Number(process.env.PORT), '127.0.0.1')
  app.get(StripeWebhookWorker).start()
}

void start()
