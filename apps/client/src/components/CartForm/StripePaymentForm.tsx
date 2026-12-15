'use client'

import { useAuth } from '@/hooks/useAuth'
import { CheckoutProvider } from '@stripe/react-stripe-js/checkout'
import type { Stripe } from '@stripe/stripe-js'
import { loadStripe } from '@stripe/stripe-js/pure'
import { useEffect, useMemo, useState } from 'react'
import CheckoutForm from './CheckoutForm'
import { type ShippingFormInputs, toCheckoutRequest } from '@/types'
import {
  fetchCheckoutClientSecret,
  prepareCheckoutConfirmation,
} from '@/lib/checkoutSession'
import { stripeTestPublishableKey } from '@/lib/catalog-api'
import useCartStore from '@/stores/cartStore'
import type { CheckoutRequest } from '@repo/types'

type Props = { shippingForm: ShippingFormInputs }

export default function StripePaymentForm({ shippingForm }: Props) {
  const { session } = useAuth()
  const cart = useCartStore((state) => state.cart)
  const request = useMemo(() => toCheckoutRequest(cart), [cart])
  if (!session || !cart.length || !stripeTestPublishableKey)
    return (
      <p role="alert">
        Checkout unavailable. Check your cart and sign in again.
      </p>
    )
  return (
    <SessionPaymentForm
      key={JSON.stringify([session.sessionId, request])}
      publishableKey={stripeTestPublishableKey}
      sessionId={session.sessionId}
      request={request}
      shippingForm={shippingForm}
    />
  )
}

function SessionPaymentForm({
  publishableKey,
  sessionId,
  request,
  shippingForm,
}: Props & {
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
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    const timeout = window.setTimeout(() => {
      active = false
      setFailed(true)
    }, 45000)
    async function start() {
      try {
        const stripe = await loadStripe(publishableKey)
        if (!active) return
        if (!stripe) throw new Error('STRIPE_UNAVAILABLE')
        const clientSecret = await fetchCheckoutClientSecret(
          { sessionId, request },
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
        setFailed(true)
      } finally {
        window.clearTimeout(timeout)
      }
    }
    void start()
    return () => {
      active = false
      window.clearTimeout(timeout)
    }
  }, [sessionId, request, refresh, publishableKey, attempt])

  if (failed)
    return (
      <div role="alert">
        <p>Unable to load checkout. Check your connection and try again.</p>
        <button
          type="button"
          className="mt-3 cursor-pointer underline"
          onClick={() => {
            setFailed(false)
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
