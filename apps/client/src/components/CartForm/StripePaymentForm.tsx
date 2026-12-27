'use client'

import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { CheckoutProvider } from '@stripe/react-stripe-js/checkout'
import type { Stripe } from '@stripe/stripe-js'
import { loadStripe } from '@stripe/stripe-js/pure'
import { useEffect, useMemo, useState } from 'react'
import CheckoutForm from './CheckoutForm'
import { type ShippingFormInputs, toCheckoutRequest } from '@/types'
import {
  type CheckoutSource,
  fetchCheckoutClientSecret,
  prepareCheckoutConfirmation,
} from '@/lib/checkoutSession'
import { stripeTestPublishableKey } from '@/lib/catalog-api'
import type { CartItemType, CheckoutRequest } from '@repo/types'

export type PaymentFormProps = {
  shippingForm: ShippingFormInputs
  items: CartItemType[]
  source: CheckoutSource
}

export default function StripePaymentForm({
  shippingForm,
  items,
  source,
}: PaymentFormProps) {
  const { session } = useAuth()
  const request = useMemo(() => toCheckoutRequest(items), [items])
  if (!session || !items.length || !stripeTestPublishableKey)
    return (
      <p role="alert">
        Checkout unavailable. Check your cart and sign in again.
      </p>
    )
  return (
    <SessionPaymentForm
      key={JSON.stringify([session.sessionId, source, request])}
      publishableKey={stripeTestPublishableKey}
      sessionId={session.sessionId}
      request={request}
      source={source}
      shippingForm={shippingForm}
    />
  )
}

function SessionPaymentForm({
  publishableKey,
  sessionId,
  request,
  shippingForm,
  source,
}: {
  shippingForm: ShippingFormInputs
  source: CheckoutSource
  publishableKey: string
  sessionId: string
  request: CheckoutRequest
}) {
  const { refresh } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const [checkout, setCheckout] = useState<{
    stripe: Stripe
    options: { clientSecret: string }
  }>()
  const [failure, setFailure] = useState<'catalog' | 'retry'>()

  useEffect(() => {
    let active = true
    const timeout = window.setTimeout(() => {
      active = false
      setFailure('retry')
    }, 45000)
    async function start() {
      try {
        const stripe = await loadStripe(publishableKey)
        if (!active) return
        if (!stripe) throw new Error('STRIPE_UNAVAILABLE')
        const clientSecret = await fetchCheckoutClientSecret(
          { sessionId, request, source },
          {
            storage: sessionStorage,
            createKey: () => crypto.randomUUID(),
            fetch,
          },
        )
        if (active) setCheckout({ stripe, options: { clientSecret } })
      } catch (error) {
        if (!active) return
        if (error instanceof Error && error.message === 'INVALID_SESSION')
          void refresh()
        setFailure(
          error instanceof Error &&
            [
              'PRODUCT_UNAVAILABLE',
              'INVALID_PRODUCT_SIZE',
              'INVALID_PRODUCT_COLOR',
              'INVALID_PRODUCT_PRICE',
              'INVALID_PRODUCT_ID',
            ].includes(error.message)
            ? 'catalog'
            : 'retry',
        )
      } finally {
        window.clearTimeout(timeout)
      }
    }
    void start()
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [sessionId, request, source, refresh, publishableKey, attempt])

  if (failure === 'catalog')
    return (
      <div role="alert">
        <p>
          A product or option is no longer available. Please review your
          selection.
        </p>
        {source === 'cart' ? (
          <Link className="underline" href="/cart">
            Review cart
          </Link>
        ) : (
          <Link className="underline" href="/products">
            Browse products
          </Link>
        )}
      </div>
    )
  if (failure)
    return (
      <div role="alert">
        <p>Unable to load checkout. Check your connection and try again.</p>
        <button
          type="button"
          className="mt-3 cursor-pointer underline"
          onClick={() => {
            setFailure(undefined)
            setAttempt((n) => n + 1)
          }}
        >
          Retry checkout
        </button>
      </div>
    )
  if (!checkout) return <p role="status">Loading payment form…</p>
  return (
    <CheckoutProvider stripe={checkout.stripe} options={checkout.options}>
      <CheckoutForm
        shippingForm={shippingForm}
        onConfirm={async (checkoutId, signal) => {
          try {
            await prepareCheckoutConfirmation(
              sessionStorage,
              checkoutId,
              sessionId,
              signal,
              source,
            )
          } catch (error) {
            if (error instanceof Error && error.message === 'INVALID_SESSION')
              void refresh()
            throw error
          }
        }}
      />
    </CheckoutProvider>
  )
}
