import assert from 'node:assert/strict'
import Stripe from 'stripe'

// Called by Playwright's Node process. The signing key never enters the browser.
export async function deliverCheckoutEvent(id: string) {
  const api = process.env.NEXT_PUBLIC_STOREFRONT_CATALOG_URL
  const secret = process.env.E2E_WEBHOOK_SECRET
  assert.equal(api, 'http://127.0.0.1:18004')
  assert.ok(secret && secret.startsWith('whsec_e2e_'))
  assert.match(id, /^cs_test_e2e_[\da-f]{32}$/)
  const payload = JSON.stringify({
    id: 'evt_' + id,
    object: 'event',
    type: 'checkout.session.completed',
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object: { id, object: 'checkout.session' } },
  })
  const response = await fetch(api + '/webhooks/stripe', {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'Stripe-Signature': Stripe.webhooks.generateTestHeaderString({
        payload,
        secret,
      }),
    },
    body: payload,
  })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { received: true })
}
