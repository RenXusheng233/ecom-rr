import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkoutFingerprintKey,
  checkoutFailure,
  checkoutKey,
  consumeCheckoutConfirmation,
  fetchCheckoutClientSecret,
  rememberCheckoutConfirmation,
  prepareCheckoutConfirmation,
} from './checkoutSession'
import { storeApiUrl } from './catalog-api'

const input = {
  sessionId: 'session-first',
  request: {
    cart: [
      {
        productId: '42',
        quantity: 1,
        selectedSize: '42',
        selectedColor: 'black',
      },
    ],
  },
}
const expired = () =>
  Response.json(
    { error: { code: 'CHECKOUT_SESSION_EXPIRED' } },
    { status: 409 },
  )
const success = () =>
  Response.json({ checkoutSessionClientSecret: 'fake-secret' })

function harness() {
  const entries = new Map<string, string>()
  const keys: string[] = []
  const bodies: unknown[] = []
  let serial = 0
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value)
    },
    removeItem: (key: string) => {
      entries.delete(key)
    },
  }
  const responses: Array<() => Response | Promise<Response>> = []
  const dependencies = {
    storage,
    createKey: () => `key-${++serial}`,
    fetch: async (url: string, options: RequestInit) => {
      assert.equal(url, `${storeApiUrl}/sessions/create-checkout-session`)
      assert.equal(options.credentials, 'include')
      assert.equal(options.cache, 'no-store')
      assert.equal(options.redirect, 'error')
      assert.equal(new Headers(options.headers).has('Authorization'), false)
      assert.equal(
        new Headers(options.headers).get('X-Store-Session-Id'),
        input.sessionId,
      )
      bodies.push(JSON.parse(String(options.body)))
      keys.push(new Headers(options.headers).get('Idempotency-Key')!)
      const respond = responses.shift()
      assert.ok(respond, 'unexpected additional request')
      return respond()
    },
  }
  return { dependencies, entries, keys, responses, bodies }
}

test('a matching checkout requires a choice before resuming the same purchase', async () => {
  const state = harness()
  const review = {
    attemptId: '71fd6aa1-19e9-4f88-a751-2b39da63d478',
    paymentStatus: 'OPEN',
    action: 'resume',
    amountTotal: 4200,
    currency: 'usd',
    createdAt: '2026-12-20T10:00:00.000Z',
  }
  state.responses.push(
    () =>
      Response.json(
        { error: { code: 'CHECKOUT_REVIEW_REQUIRED' }, review },
        { status: 409 },
      ),
    success,
  )
  const buy = { ...input, source: 'buy-now' as const }
  await assert.rejects(fetchCheckoutClientSecret(buy, state.dependencies), {
    name: 'CheckoutReviewRequired',
    review,
  })
  assert.deepEqual(state.bodies, [{ ...input.request, source: 'buy-now' }])
  const decision = { attemptId: review.attemptId, action: 'resume' as const }
  await fetchCheckoutClientSecret({ ...buy, decision }, state.dependencies)
  assert.deepEqual(state.bodies[1], {
    ...input.request,
    source: 'buy-now',
    decision,
  })
  assert.deepEqual(state.keys, ['key-1', 'key-1'])
  assert.equal(state.entries.has(checkoutKey), false)
})

test('unresolved checkouts require investigation in both the original and a fresh tab', async () => {
  for (const response of [
    () =>
      Response.json(
        { error: { code: 'CHECKOUT_RECONCILIATION_REQUIRED' } },
        { status: 503 },
      ),
    () =>
      Response.json(
        {
          error: { code: 'CHECKOUT_REVIEW_REQUIRED' },
          review: {
            paymentStatus: 'UNKNOWN',
            action: null,
            requiresReconciliation: true,
          },
        },
        { status: 409 },
      ),
  ]) {
    const state = harness()
    state.responses.push(response)
    const outcome = await fetchCheckoutClientSecret(
      input,
      state.dependencies,
    ).catch(checkoutFailure)
    assert.equal(outcome, 'investigate')
    assert.deepEqual(state.keys, ['key-1'])
    assert.equal(state.entries.get(checkoutKey), 'key-1')
  }
})

test('temporary errors allow retry and pending checkouts keep their status check', async () => {
  const state = harness()
  state.responses.push(() => {
    throw new TypeError('offline')
  })
  assert.equal(
    await fetchCheckoutClientSecret(input, state.dependencies).catch(
      checkoutFailure,
    ),
    'retry',
  )
  for (const paymentStatus of ['PROCESSING', 'UNKNOWN']) {
    const review = { paymentStatus, action: null }
    state.responses.push(() =>
      Response.json(
        {
          error: { code: 'CHECKOUT_REVIEW_REQUIRED' },
          review,
        },
        { status: 409 },
      ),
    )
    assert.deepEqual(
      await fetchCheckoutClientSecret(input, state.dependencies).catch(
        checkoutFailure,
      ),
      review,
    )
  }
  assert.deepEqual(state.keys, ['key-1', 'key-1', 'key-1'])
})

test('an older Stripe return cannot clear a different or newly started cart', async () => {
  const state = harness()
  const { storage } = state.dependencies
  state.responses.push(success, success)
  await fetchCheckoutClientSecret(input, state.dependencies)
  rememberCheckoutConfirmation(storage, 'stripe-first', 'session-first')

  assert.equal(
    consumeCheckoutConfirmation(
      storage,
      'stripe-first',
      'session-second',
      input.request,
    ),
    false,
  )
  assert.equal(
    consumeCheckoutConfirmation(
      storage,
      'stripe-other',
      'session-first',
      input.request,
    ),
    false,
  )

  const newRequest = { cart: [{ ...input.request.cart[0]!, quantity: 2 }] }
  await fetchCheckoutClientSecret(
    { ...input, request: newRequest },
    state.dependencies,
  )
  assert.equal(
    consumeCheckoutConfirmation(
      storage,
      'stripe-first',
      'session-first',
      newRequest,
    ),
    false,
  )
  assert.equal(storage.getItem(checkoutKey), 'key-2')

  rememberCheckoutConfirmation(storage, 'stripe-second', 'session-first')
  assert.equal(
    consumeCheckoutConfirmation(
      storage,
      'stripe-second',
      'session-first',
      newRequest,
    ),
    true,
  )
  assert.equal(storage.getItem(checkoutKey), null)
  assert.equal(
    consumeCheckoutConfirmation(
      storage,
      'stripe-second',
      'session-first',
      newRequest,
    ),
    false,
  )
})

test('only an explicit separate purchase gets a new key and retries keep that key', async () => {
  const state = harness()
  state.responses.push(
    expired,
    () => {
      throw new Error('offline')
    },
    success,
  )
  await assert.rejects(
    fetchCheckoutClientSecret(input, state.dependencies),
    /CHECKOUT_SESSION_EXPIRED/,
  )
  assert.deepEqual(state.keys, ['key-1'])
  const decision = {
    attemptId: '71fd6aa1-19e9-4f88-a751-2b39da63d478',
    action: 'new' as const,
  }
  const separate = { ...input, decision, newPurchaseKey: 'chosen-once' }
  await assert.rejects(
    fetchCheckoutClientSecret(separate, state.dependencies),
    /offline/,
  )
  await fetchCheckoutClientSecret(separate, state.dependencies)
  assert.deepEqual(state.bodies[1], {
    ...input.request,
    source: 'cart',
    decision,
  })
  assert.deepEqual(state.keys, ['key-1', 'chosen-once', 'chosen-once'])
  assert.equal(state.entries.get(checkoutKey), 'chosen-once')
})

test('does not rotate the key after network failures or other server errors', async () => {
  for (const failure of [
    () => {
      throw new Error('network failure')
    },
    () =>
      Response.json(
        { error: { code: 'CHECKOUT_CREATION_RETRYABLE' } },
        { status: 503 },
      ),
    () =>
      Response.json(
        { error: { code: 'CATALOG_SYNC_PENDING' } },
        { status: 409 },
      ),
    () =>
      Response.json(
        { error: { code: 'CHECKOUT_SESSION_EXPIRED' } },
        { status: 500 },
      ),
    () => new Response('invalid JSON', { status: 502 }),
  ]) {
    const state = harness()
    state.responses.push(failure, success)
    await assert.rejects(fetchCheckoutClientSecret(input, state.dependencies))
    assert.equal(
      await fetchCheckoutClientSecret(input, state.dependencies),
      'fake-secret',
    )
    assert.deepEqual(state.keys, ['key-1', 'key-1'])
  }
})

test('a late expired response cannot overwrite the key for a changed cart', async () => {
  const state = harness()
  let release!: (response: Response) => void
  state.responses.push(
    () =>
      new Promise<Response>((resolve) => {
        release = resolve
      }),
    success,
  )
  const original = fetchCheckoutClientSecret(input, state.dependencies)
  const changedInput = {
    ...input,
    request: { cart: [{ ...input.request.cart[0]!, quantity: 2 }] },
  }
  await fetchCheckoutClientSecret(changedInput, state.dependencies)
  release(expired())
  await assert.rejects(original, /CHECKOUT_REQUEST_CHANGED/)
  assert.deepEqual(state.keys, ['key-1', 'key-2'])
  assert.equal(state.entries.get(checkoutKey), 'key-2')
  assert.equal(
    state.entries.get(checkoutFingerprintKey),
    JSON.stringify(changedInput.request),
  )
})

test('successful repeated requests retain the same key', async () => {
  const state = harness()
  state.responses.push(success, success)
  await fetchCheckoutClientSecret(input, state.dependencies)
  await fetchCheckoutClientSecret(input, state.dependencies)
  assert.deepEqual(state.keys, ['key-1', 'key-1'])
})

test('uses browser-style fetch without rebinding it to the dependency object', async () => {
  const state = harness()
  const fakeFetch = state.dependencies.fetch
  state.dependencies.fetch = async function (
    this: unknown,
    url: string,
    options: RequestInit,
  ) {
    if (this !== undefined && this !== globalThis) {
      throw new TypeError(
        "Failed to execute 'fetch' on 'Window': Illegal invocation",
      )
    }
    return fakeFetch(url, options)
  }
  state.responses.push(success)

  assert.equal(
    await fetchCheckoutClientSecret(input, state.dependencies),
    'fake-secret',
  )
  assert.deepEqual(state.keys, ['key-1'])
})

test('an expired login cannot rotate the checkout key or retry payment', async () => {
  const state = harness()
  state.responses.push(() =>
    Response.json({ error: 'INVALID_SESSION' }, { status: 401 }),
  )
  await assert.rejects(
    fetchCheckoutClientSecret(input, state.dependencies),
    /INVALID_SESSION/,
  )
  assert.deepEqual(state.keys, ['key-1'])
  assert.equal(state.entries.get(checkoutKey), 'key-1')
})

test('only a verified open checkout can proceed to Stripe confirmation', async (t) => {
  const state = harness()
  const { storage } = state.dependencies
  state.responses.push(success)
  await fetchCheckoutClientSecret(input, state.dependencies)
  const pending = () =>
    Response.json({ orderStatus: 'PENDING', paymentStatus: 'OPEN' })
  const blocked = [
    'UNKNOWN',
    'EXPIRED',
    'FAILED',
    'PROCESSING',
    'SUCCEEDED',
    undefined,
  ]
  const responses = [
    new Response(null, { status: 401 }),
    new Response(null, { status: 404 }),
    Response.json({ orderStatus: 'CONFIRMED' }),
    ...blocked.map((paymentStatus) =>
      Response.json({ orderStatus: 'PENDING', paymentStatus }),
    ),
    pending(),
    pending(),
  ]
  t.mock.method(
    globalThis,
    'fetch',
    async (url: string, options: RequestInit) => {
      assert.equal(url, storeApiUrl + '/sessions/cs_test_checkout')
      assert.equal(options.credentials, 'include')
      assert.equal(
        new Headers(options.headers).get('X-Store-Session-Id'),
        input.sessionId,
      )
      return responses.shift()!
    },
  )
  const controller = new AbortController()
  const start = (signal: AbortSignal) =>
    prepareCheckoutConfirmation(
      storage,
      'cs_test_checkout',
      input.sessionId,
      signal,
    )
  await assert.rejects(start(controller.signal), /INVALID_SESSION/)
  await assert.rejects(start(controller.signal), /CHECKOUT_UNAVAILABLE/)
  await assert.rejects(start(controller.signal), /CHECKOUT_UNAVAILABLE/)
  for (const status of blocked) {
    await assert.rejects(
      start(controller.signal),
      /CHECKOUT_UNAVAILABLE/,
      String(status),
    )
    assert.equal(state.entries.get(checkoutKey), 'key-1')
  }
  const abandoned = start(controller.signal)
  controller.abort()
  await assert.rejects(abandoned, { name: 'AbortError' })
  const consume = () =>
    consumeCheckoutConfirmation(
      storage,
      'cs_test_checkout',
      input.sessionId,
      input.request,
    )
  assert.equal(consume(), false)
  await start(new AbortController().signal)
  assert.equal(consume(), true)
})

test('a direct purchase keeps a separate retry key and never clears an identical saved cart', async () => {
  const { dependencies, keys, responses } = harness()
  const { storage } = dependencies
  const direct = { ...input, source: 'buy-now' as const }
  responses.push(success, success, success, success, success)
  await fetchCheckoutClientSecret(input, dependencies)
  rememberCheckoutConfirmation(storage, 'cs_cart', input.sessionId)
  await fetchCheckoutClientSecret(direct, dependencies)
  await fetchCheckoutClientSecret(direct, dependencies)
  rememberCheckoutConfirmation(storage, 'cs_direct', input.sessionId, 'buy-now')
  const consume = (id: string) =>
    consumeCheckoutConfirmation(storage, id, input.sessionId, input.request)
  assert.equal(consume('cs_direct'), false)
  await fetchCheckoutClientSecret(input, dependencies)
  await fetchCheckoutClientSecret(direct, dependencies)
  assert.deepEqual(keys, ['key-1', 'key-2', 'key-2', 'key-1', 'key-3'])
  assert.equal(consume('cs_cart'), true)
  assert.equal(consume('cs_cart'), false)
})

test('an empty request never starts Stripe checkout or overwrites a pending attempt', async () => {
  const { dependencies, keys, responses } = harness()
  responses.push(success, success)
  await fetchCheckoutClientSecret(input, dependencies)
  await assert.rejects(
    fetchCheckoutClientSecret(
      { ...input, request: { cart: [] } },
      dependencies,
    ),
    /EMPTY_CHECKOUT/,
  )
  await fetchCheckoutClientSecret(input, dependencies)
  assert.deepEqual(keys, ['key-1', 'key-1'])
})

test('a catalog rejection can be shown without replacing the checkout key', async () => {
  const { responses, dependencies, keys } = harness()
  responses.push(
    () =>
      Response.json(
        { code: 'INVALID_PRODUCT_SIZE', error: 'Invalid product size' },
        { status: 400 },
      ),
    success,
  )
  await assert.rejects(
    fetchCheckoutClientSecret(input, dependencies),
    /INVALID_PRODUCT_SIZE/,
  )
  await fetchCheckoutClientSecret(input, dependencies)
  assert.deepEqual(keys, ['key-1', 'key-1'])
})
