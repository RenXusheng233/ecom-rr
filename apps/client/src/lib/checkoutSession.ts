import { commerceOptions } from './commerce'
import type { CheckoutRequest } from '@repo/types'
import {
  CHECKOUT_IDEMPOTENCY_FINGERPRINT_STORAGE_KEY,
  CHECKOUT_IDEMPOTENCY_STORAGE_KEY,
} from '../types'
import { storeApiCartScope, storeApiUrl } from './catalog-api'

export const checkoutKey = `${storeApiCartScope}:${CHECKOUT_IDEMPOTENCY_STORAGE_KEY}`
export const checkoutFingerprintKey = `${storeApiCartScope}:${CHECKOUT_IDEMPOTENCY_FINGERPRINT_STORAGE_KEY}`

const confirmationKey = `${checkoutKey}:confirmation`
type CheckoutStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export async function prepareCheckoutConfirmation(
  storage: CheckoutStorage,
  stripeSessionId: string,
  authSessionId: string,
  signal: AbortSignal,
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
  if (!response.ok || (await response.json()).orderStatus !== 'PENDING')
    throw new Error('CHECKOUT_UNAVAILABLE')
  signal.throwIfAborted()
  rememberCheckoutConfirmation(storage, stripeSessionId, authSessionId)
}

export function rememberCheckoutConfirmation(
  storage: CheckoutStorage,
  stripeSessionId: string,
  authSessionId: string,
) {
  const requestKey = storage.getItem(checkoutKey)
  if (requestKey) {
    storage.setItem(
      confirmationKey,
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
  const requestKey = storage.getItem(checkoutKey)
  if (
    !requestKey ||
    storage.getItem(confirmationKey) !==
      JSON.stringify([stripeSessionId, authSessionId, requestKey])
  ) {
    return false
  }
  const sameCart =
    storage.getItem(checkoutFingerprintKey) === JSON.stringify(currentRequest)
  storage.removeItem(confirmationKey)
  storage.removeItem(checkoutKey)
  storage.removeItem(checkoutFingerprintKey)
  return sameCart
}

type CheckoutClientDependencies = {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  createKey: () => string
  fetch: (url: string, options: RequestInit) => Promise<Response>
}

export const fetchCheckoutClientSecret = async (
  input: { sessionId: string; request: CheckoutRequest },
  dependencies: CheckoutClientDependencies,
) => {
  const { storage, createKey, fetch: requestFetch } = dependencies
  const fingerprint = JSON.stringify(input.request)
  const existing = storage.getItem(checkoutKey)
  const existingFingerprint = storage.getItem(checkoutFingerprintKey)
  let key =
    existing && existingFingerprint === fingerprint ? existing : createKey()
  storage.setItem(checkoutKey, key)
  storage.setItem(checkoutFingerprintKey, fingerprint)

  const options = commerceOptions(input.sessionId)
  for (let attempt = 0; attempt < 2; attempt += 1) {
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
        body: fingerprint,
      },
    )
    if (response.status === 401) throw new Error('INVALID_SESSION')
    const body = (await response.json()) as {
      checkoutSessionClientSecret?: string
      error?: { code?: string }
    } | null
    if (
      attempt === 0 &&
      response.status === 409 &&
      body?.error?.code === 'CHECKOUT_SESSION_EXPIRED'
    ) {
      const currentKey = storage.getItem(checkoutKey)
      if (
        !currentKey ||
        storage.getItem(checkoutFingerprintKey) !== fingerprint
      ) {
        throw new Error('CHECKOUT_REQUEST_CHANGED')
      }
      // Concurrent expired responses must reuse the first replacement key.
      key = currentKey === key ? createKey() : currentKey
      storage.setItem(checkoutKey, key)
      continue
    }
    if (
      !response.ok ||
      typeof body?.checkoutSessionClientSecret !== 'string' ||
      !body.checkoutSessionClientSecret
    ) {
      throw new Error(body?.error?.code ?? 'CHECKOUT_SESSION_FAILED')
    }
    return body.checkoutSessionClientSecret
  }
  throw new Error('CHECKOUT_SESSION_FAILED')
}
