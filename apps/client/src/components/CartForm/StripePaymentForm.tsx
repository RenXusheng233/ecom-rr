'use client'

import { useAuth } from '@clerk/nextjs'
import { CheckoutProvider } from '@stripe/react-stripe-js/checkout'
import { loadStripe } from '@stripe/stripe-js'
import { useEffect, useMemo, useState } from 'react'
import CheckoutForm from './CheckoutForm'
import { type ShippingFormInputs, toCheckoutRequest } from '@/types'
import {
  fetchCheckoutClientSecret,
  rememberCheckoutConfirmation,
} from '@/lib/checkoutSession'
import { checkoutApiUrl, usesStoreApiCheckout } from '@/lib/catalog-api'
import useCartStore from '@/stores/cartStore'
import type { CheckoutRequest } from '@repo/types'

const stripe = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY!)
const fetchClientSecret = async (token: string, request: CheckoutRequest) =>
  fetchCheckoutClientSecret(
    {
      token,
      request,
      paymentServiceUrl: checkoutApiUrl!,
    },
    {
      storage: sessionStorage,
      createKey: () => crypto.randomUUID(),
      fetch,
    },
  )

interface StripePaymentFormProps {
  shippingForm: ShippingFormInputs
}

const StripePaymentForm = ({ shippingForm }: StripePaymentFormProps) => {
  const { isLoaded, isSignedIn, sessionId } = useAuth()
  if (!isLoaded) return <p role="status">Loading payment form…</p>
  if (!isSignedIn || !sessionId) {
    return <p role="alert">Unable to start checkout. Sign in and try again.</p>
  }
  return (
    <SessionPaymentForm
      key={sessionId}
      authSessionId={sessionId}
      shippingForm={shippingForm}
    />
  )
}

function SessionPaymentForm({
  authSessionId,
  shippingForm,
}: StripePaymentFormProps & { authSessionId: string }) {
  const { getToken } = useAuth()
  const cart = useCartStore((state) => state.cart)
  const request = useMemo(() => toCheckoutRequest(cart), [cart])
  const [token, setToken] = useState<string | null>()

  useEffect(() => {
    let active = true
    getToken(usesStoreApiCheckout ? { skipCache: true } : undefined)
      .then((token) => {
        if (active) setToken(token)
      })
      .catch(() => {
        if (active) setToken(null)
      })
    return () => {
      active = false
    }
  }, [getToken])

  const options = useMemo(
    () => (token ? { clientSecret: fetchClientSecret(token, request) } : null),
    [request, token],
  )

  if (token === null) {
    return <p role="alert">Unable to start checkout. Sign in and try again.</p>
  }
  if (!options) {
    return <p role="status">Loading payment form…</p>
  }

  return (
    <CheckoutProvider
      key={JSON.stringify(request)}
      stripe={stripe}
      options={options}
    >
      <CheckoutForm
        shippingForm={shippingForm}
        onConfirm={
          usesStoreApiCheckout
            ? (checkoutId) =>
                rememberCheckoutConfirmation(
                  sessionStorage,
                  checkoutId,
                  authSessionId,
                )
            : undefined
        }
      />
    </CheckoutProvider>
  )
}

export default StripePaymentForm
