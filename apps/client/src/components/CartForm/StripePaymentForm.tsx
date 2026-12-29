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
  checkoutFailure,
  type CheckoutSource,
  fetchCheckoutClientSecret,
  prepareCheckoutConfirmation,
} from '@/lib/checkoutSession'
import { stripeTestPublishableKey } from '@/lib/catalog-api'
import type { CartItemType, CheckoutRequest } from '@repo/types'
import type { CheckoutStart } from '@repo/types/payment-order'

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
  const [attempt, setAttempt] = useState<{
    decision?: CheckoutStart['decision']
    newPurchaseKey?: string
  }>({})
  const [issue, setIssue] = useState<ReturnType<typeof checkoutFailure>>()
  const [checkout, setCheckout] = useState<{
    stripe: Stripe
    options: { clientSecret: string }
  }>()

  useEffect(() => {
    let active = true
    const timeout = window.setTimeout(() => {
      active = false
      setIssue('retry')
    }, 45000)
    async function start() {
      try {
        const stripe = await loadStripe(publishableKey)
        if (!active) return
        if (!stripe) throw new Error('STRIPE_UNAVAILABLE')
        const clientSecret = await fetchCheckoutClientSecret(
          { sessionId, request, source, ...attempt },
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
        setIssue(checkoutFailure(error))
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

  if (issue === 'investigate')
    return (
      <div
        role="alert"
        className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm"
      >
        <h2 className="text-base font-semibold">Your checkout needs review</h2>
        <p>
          We couldn’t verify your earlier test payment. Please don’t pay again.
          Check your orders. If the order is missing, the store administrator
          needs to review the checkout. No real money was charged.
        </p>
        <Link className="block font-medium underline" href="/orders">
          View my orders
        </Link>
      </div>
    )
  if (typeof issue === 'object') {
    const review = issue
    const { attemptId, action, paymentStatus } = review
    function choose(action: NonNullable<CheckoutStart['decision']>['action']) {
      setIssue(undefined)
      setAttempt({
        decision: { attemptId, action },
        newPurchaseKey: action === 'new' ? crypto.randomUUID() : undefined,
      })
    }
    const messages = {
      OPEN: 'This checkout is still open. You can continue at the original total.',
      PROCESSING:
        'Payment is still processing. Wait for confirmation before paying again.',
      SUCCEEDED:
        'Your order was confirmed. Continue only if you want to buy these items again.',
      FAILED: 'The earlier payment failed. You can start a new purchase.',
      EXPIRED: 'The earlier checkout expired without payment.',
      UNKNOWN:
        action === 'resume'
          ? 'Setup was interrupted. Retry the same checkout to check its status.'
          : 'We couldn’t verify the payment. Check your orders before paying again.',
    }
    return (
      <section
        className="space-y-3 rounded-lg border border-gray-200 p-4 text-sm"
        aria-label="Previous checkout"
      >
        <h2 className="text-base font-semibold">
          We found a checkout for these items
        </h2>
        <p className="text-gray-600">
          {new Date(review.createdAt).toLocaleString()} ·{' '}
          {new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: review.currency,
          }).format(review.amountTotal / 100)}
        </p>
        <p role="status">{messages[paymentStatus]}</p>
        <button
          type="button"
          className="w-full cursor-pointer rounded-lg bg-gray-800 p-2.5 font-medium text-white hover:bg-gray-900"
          onClick={() => choose(action ?? 'check')}
        >
          {action === 'new'
            ? 'Start a separate purchase'
            : action === 'resume'
              ? 'Resume checkout'
              : 'Check status again'}
        </button>
        <Link className="block text-center underline" href="/orders">
          View my orders
        </Link>
      </section>
    )
  }
  if (issue === 'catalog')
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
  if (issue === 'retry')
    return (
      <div role="alert">
        <p>Unable to load checkout. Check your connection and try again.</p>
        <button
          type="button"
          className="mt-3 cursor-pointer underline"
          onClick={() => {
            setIssue(undefined)
            setAttempt({ ...attempt })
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
