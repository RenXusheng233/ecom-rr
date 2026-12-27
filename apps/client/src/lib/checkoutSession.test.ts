import assert from 'node:assert/strict'
import test from 'node:test'
import {
  checkoutSubtotal,
  checkoutFingerprintKey,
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
      keys.push(new Headers(options.headers).get('Idempotency-Key')!)
      const respond = responses.shift()
      assert.ok(respond, 'unexpected additional request')
      return respond()
    },
  }
  return { dependencies, entries, keys, responses }
}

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

test('renews the client key once after confirmed Session expiration', async () => {
  const state = harness()
  state.responses.push(expired, success)
  assert.equal(
    await fetchCheckoutClientSecret(input, state.dependencies),
    'fake-secret',
  )
  assert.deepEqual(state.keys, ['key-1', 'key-2'])
  assert.equal(state.entries.get(checkoutKey), 'key-2')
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

test('bounds expiration recovery to one extra request', async () => {
  const state = harness()
  state.responses.push(expired, expired)
  await assert.rejects(
    fetchCheckoutClientSecret(input, state.dependencies),
    /CHECKOUT_SESSION_EXPIRED/,
  )
  assert.deepEqual(state.keys, ['key-1', 'key-2'])
})

test('concurrent expired responses share the same renewed key', async () => {
  const state = harness()
  const waiters: Array<(response: Response) => void> = []
  const deferred = () =>
    new Promise<Response>((resolve) => {
      waiters.push(resolve)
    })
  state.responses.push(deferred, deferred, success, success)
  const first = fetchCheckoutClientSecret(input, state.dependencies)
  const second = fetchCheckoutClientSecret(input, state.dependencies)
  assert.equal(waiters.length, 2)
  waiters[0]!(expired())
  waiters[1]!(expired())
  assert.deepEqual(await Promise.all([first, second]), [
    'fake-secret',
    'fake-secret',
  ])
  assert.deepEqual(state.keys, ['key-1', 'key-1', 'key-2', 'key-2'])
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
  state.responses.push(expired, success)

  assert.equal(
    await fetchCheckoutClientSecret(input, state.dependencies),
    'fake-secret',
  )
  assert.deepEqual(state.keys, ['key-1', 'key-2'])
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

test('only the current, still-pending checkout can proceed to Stripe confirmation', async (t) => {
  const state = harness()
  const { storage } = state.dependencies
  state.responses.push(success)
  await fetchCheckoutClientSecret(input, state.dependencies)
  const pending = () => Response.json({ orderStatus: 'PENDING' })
  const responses = [
    new Response(null, { status: 401 }),
    new Response(null, { status: 404 }),
    Response.json({ orderStatus: 'CONFIRMED' }),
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

test('empty or invalid carts have no payable subtotal', () => {
  const line = { price: 49, quantity: 2 }
  assert.equal(checkoutSubtotal([]), 0)
  assert.equal(checkoutSubtotal([line, { price: 10, quantity: 1 }]), 108)
  for (const invalid of [
    { price: 0, quantity: 1 },
    { price: Number.NaN, quantity: 1 },
    { price: 49, quantity: 0 },
    { price: 49, quantity: -1 },
  ]) {
    assert.equal(checkoutSubtotal([line, invalid]), 0)
  }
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
