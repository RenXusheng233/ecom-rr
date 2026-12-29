'use client'

import { ShippingFormInputs, toStripeShippingAddress } from '@/types'
import { useCheckout, PaymentElement } from '@stripe/react-stripe-js/checkout'
import { CreditCard } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

interface CheckoutFormProps {
  shippingForm: ShippingFormInputs
  onConfirm: (checkoutId: string, signal: AbortSignal) => Promise<void>
}

const CheckoutForm = ({ shippingForm, onConfirm }: CheckoutFormProps) => {
  const { email, phone } = shippingForm
  const checkoutState = useCheckout()

  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (checkoutState.type === 'loading') {
    return <div>Loading...</div>
  } else if (checkoutState.type === 'error') {
    return <div>Error: {checkoutState.error.message}</div>
  }

  const handleClick = async () => {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    setError(null)
    try {
      await onConfirm(checkoutState.checkout.id, controller.signal)
      if (controller.signal.aborted) return
      const result = await checkoutState.checkout.confirm({
        email,
        phoneNumber: phone,
        shippingAddress: toStripeShippingAddress(shippingForm),
      })
      if (result.type === 'error') setError(result.error.message)
    } catch (error) {
      if (!controller.signal.aborted)
        setError(
          error instanceof Error && error.message === 'CHECKOUT_UNAVAILABLE'
            ? 'We couldn’t verify an open checkout. Check your orders before paying again.'
            : 'Unable to confirm payment. Check your order status before trying again.',
        )
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  return (
    <form className="flex flex-col gap-6">
      <PaymentElement options={{ layout: 'accordion' }} />
      <p className="text-sm font-medium text-gray-800">
        Final amount: {checkoutState.checkout.total.total.amount}
      </p>
      <button
        type="button"
        disabled={loading}
        onClick={handleClick}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-gray-800 p-2.5
                   font-medium text-white shadow-lg transition-all duration-300 hover:bg-gray-900
                   focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-800
                   focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        <CreditCard className="h-4 w-4" />
        {loading
          ? 'Processing...'
          : `Simulate payment · ${checkoutState.checkout.total.total.amount}`}
      </button>
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
          {error}
        </div>
      )}
    </form>
  )
}

export default CheckoutForm
