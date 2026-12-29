import { commerceOptions } from './commerce'
import type {
  CheckoutRequest,
  CheckoutReview,
  CheckoutStart,
} from '@repo/types/payment-order'
import {
  CHECKOUT_IDEMPOTENCY_FINGERPRINT_STORAGE_KEY,
  CHECKOUT_IDEMPOTENCY_STORAGE_KEY,
} from '../types'
import { storeApiCartScope, storeApiUrl } from './catalog-api'

export const checkoutKey = `${storeApiCartScope}:${CHECKOUT_IDEMPOTENCY_STORAGE_KEY}`
export const checkoutFingerprintKey = `${storeApiCartScope}:${CHECKOUT_IDEMPOTENCY_FINGERPRINT_STORAGE_KEY}`

export type CheckoutSource = CheckoutStart['source']

export class CheckoutReviewRequired extends Error {
  constructor(readonly review: CheckoutReview) {
    super('CHECKOUT_REVIEW_REQUIRED')
    this.name = 'CheckoutReviewRequired'
  }
}

export function checkoutFailure(
  error: unknown,
): CheckoutReview | 'catalog' | 'retry' | 'investigate' {
  if (error instanceof CheckoutReviewRequired) {
    return error.review.requiresReconciliation ? 'investigate' : error.review
  }
  if (
    error instanceof Error &&
    error.message === 'CHECKOUT_RECONCILIATION_REQUIRED'
  ) {
    return 'investigate'
  }
  if (
    error instanceof Error &&
    [
      'PRODUCT_UNAVAILABLE',
      'INVALID_PRODUCT_SIZE',
      'INVALID_PRODUCT_COLOR',
      'INVALID_PRODUCT_PRICE',
      'INVALID_PRODUCT_ID',
    ].includes(error.message)
  )
    return 'catalog'
  return 'retry'
}

function storageKeys(source: CheckoutSource = 'cart') {
  const suffix = source === 'buy-now' ? ':buy-now' : ''
  return {
    key: checkoutKey + suffix,
    fingerprint: checkoutFingerprintKey + suffix,
    confirmation: checkoutKey + suffix + ':confirmation',
  }
}

type CheckoutStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export async function prepareCheckoutConfirmation(
  storage: CheckoutStorage,
  stripeSessionId: string,
  authSessionId: string,
  signal: AbortSignal,
  source: CheckoutSource = 'cart',
) {
  // Another tab can change the cookie while the Stripe form is open.
  const response = await fetch(
    `${storeApiUrl}/sessions/${encodeURIComponent(stripeSessionId)}`,
    {
      ...commerceOptions(authSessionId),
      signal,
    },
  )
  if (response.status === 401) throw new Error('INVALID_SESSION')
  const status = response.ok ? await response.json() : null
  if (status?.orderStatus !== 'PENDING' || status.paymentStatus !== 'OPEN')
    throw new Error('CHECKOUT_UNAVAILABLE')
  signal.throwIfAborted()
  rememberCheckoutConfirmation(storage, stripeSessionId, authSessionId, source)
}

export function rememberCheckoutConfirmation(
  storage: CheckoutStorage,
  stripeSessionId: string,
  authSessionId: string,
  source: CheckoutSource = 'cart',
) {
  const keys = storageKeys(source)
  const requestKey = storage.getItem(keys.key)
  if (requestKey) {
    storage.setItem(
      keys.confirmation,
      JSON.stringify([stripeSessionId, authSessionId, requestKey]),
    )
  }
}

export function consumeCheckoutConfirmation(
  storage: CheckoutStorage,
  stripeSessionId: string,
  authSessionId: string,
  currentRequest: CheckoutRequest,
) {
  // Identical line items can belong to two independent purchases.
  for (const source of ['buy-now', 'cart'] as const) {
    const keys = storageKeys(source)
    const requestKey = storage.getItem(keys.key)
    if (
      !requestKey ||
      storage.getItem(keys.confirmation) !==
        JSON.stringify([stripeSessionId, authSessionId, requestKey])
    )
      continue
    const clearCart =
      source === 'cart' &&
      storage.getItem(keys.fingerprint) === JSON.stringify(currentRequest)
    storage.removeItem(keys.confirmation)
    storage.removeItem(keys.key)
    storage.removeItem(keys.fingerprint)
    return clearCart
  }
  return false
}

type CheckoutClientDependencies = {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  createKey: () => string
  fetch: (url: string, options: RequestInit) => Promise<Response>
}

export const fetchCheckoutClientSecret = async (
  input: {
    sessionId: string
    request: CheckoutRequest
    source?: CheckoutSource
    decision?: CheckoutStart['decision']
    newPurchaseKey?: string
  },
  dependencies: CheckoutClientDependencies,
) => {
  if (!input.request.cart.length) throw new Error('EMPTY_CHECKOUT')
  const keys = storageKeys(input.source)
  const { storage, createKey, fetch: requestFetch } = dependencies
  const fingerprint = JSON.stringify(input.request)
  const existing = storage.getItem(keys.key)
  const existingFingerprint = storage.getItem(keys.fingerprint)
  const key =
    input.newPurchaseKey ??
    (existing && existingFingerprint === fingerprint ? existing : createKey())
  storage.setItem(keys.key, key)
  storage.setItem(keys.fingerprint, fingerprint)

  const options = commerceOptions(input.sessionId)

  const response = await requestFetch(
    `${storeApiUrl}/sessions/create-checkout-session`,
    {
      ...options,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
        'Idempotency-Key': key,
      },
      body: JSON.stringify({
        ...input.request,
        source: input.source ?? 'cart',
        decision: input.decision,
      }),
    },
  )
  if (response.status === 401) throw new Error('INVALID_SESSION')
  const body = (await response.json()) as {
    checkoutSessionClientSecret?: string
    review?: CheckoutReview
    code?: string
    error?: { code?: string }
  } | null
  if (
    storage.getItem(keys.key) !== key ||
    storage.getItem(keys.fingerprint) !== fingerprint
  ) {
    throw new Error('CHECKOUT_REQUEST_CHANGED')
  }
  if (
    response.status === 409 &&
    body?.error?.code === 'CHECKOUT_REVIEW_REQUIRED' &&
    body.review
  ) {
    throw new CheckoutReviewRequired(body.review)
  }
  if (
    !response.ok ||
    typeof body?.checkoutSessionClientSecret !== 'string' ||
    !body.checkoutSessionClientSecret
  ) {
    throw new Error(
      body?.error?.code ?? body?.code ?? 'CHECKOUT_SESSION_FAILED',
    )
  }
  return body.checkoutSessionClientSecret
}
