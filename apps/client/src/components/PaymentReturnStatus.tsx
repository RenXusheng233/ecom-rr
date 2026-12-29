'use client'

import { useAuth } from '@/hooks/useAuth'
import { commerceOptions } from '@/lib/commerce'
import { ArrowRight, CheckCircle2, Clock3 } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import useCartStore from '@/stores/cartStore'
import { storeApiUrl } from '@/lib/catalog-api'
import { consumeCheckoutConfirmation } from '@/lib/checkoutSession'
import { toCheckoutRequest } from '@/types'
import type { CheckoutPaymentStatus } from '@repo/types/payment-order'

const messages = {
  OPEN: [
    'Checkout still open',
    'Payment hasn’t been completed. Return to the original checkout to continue.',
  ],
  PROCESSING: [
    'Confirming your demo order',
    'We’re waiting for order confirmation. Please don’t pay again.',
  ],
  SUCCEEDED: [
    'Demo order confirmed',
    'Your demo order is saved. You haven’t been charged and nothing will be shipped.',
  ],
  EXPIRED: [
    'Checkout expired',
    'This checkout has expired. Review your selection before starting a new checkout.',
  ],
  FAILED: [
    'Test payment failed',
    'The test payment failed. Check your orders before trying again.',
  ],
  UNKNOWN: [
    'Payment status unknown',
    'We couldn’t verify the payment. Check your orders before paying again.',
  ],
} satisfies Record<CheckoutPaymentStatus, [string, string]>

const pollWindowMs = 30_000

export default function PaymentReturnStatus({
  sessionId,
}: {
  sessionId: string
}) {
  const { session, refresh } = useAuth()
  const authSessionId = session?.sessionId
  const [missing, setMissing] = useState(false)
  const clearCart = useCartStore((state) => state.clearCart)
  const [status, setStatus] = useState<CheckoutPaymentStatus | null>(null)
  const [error, setError] = useState(false)
  const [pollingPaused, setPollingPaused] = useState(false)
  const [pollRun, setPollRun] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    if (!authSessionId) return
    const options = commerceOptions(authSessionId)
    let timer: ReturnType<typeof setTimeout> | undefined
    const stopPolling = () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(deadline)
    }
    const deadline = setTimeout(() => {
      stopPolling()
      setStatus((current) => current ?? 'UNKNOWN')
      setPollingPaused(true)
    }, pollWindowMs)

    const url = `${storeApiUrl}/sessions/${encodeURIComponent(sessionId)}`
    const poll = async (orderOnly = false) => {
      try {
        const response = await fetch(orderOnly ? url + '?view=order' : url, {
          ...options,
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (response.status === 401 || response.status === 404) {
          stopPolling()
          if (response.status === 401) void refresh()
          setMissing(true)
          return
        }
        if (!response.ok) throw new Error('Status lookup failed')
        const next = await response.json()
        if (controller.signal.aborted) return
        setError(false)

        if (next.orderStatus === 'CONFIRMED') {
          setStatus('SUCCEEDED')
          stopPolling()
          if (
            consumeCheckoutConfirmation(
              sessionStorage,
              sessionId,
              authSessionId,
              toCheckoutRequest(useCartStore.getState().cart),
            )
          ) {
            clearCart()
          }
          return
        }
        if (!orderOnly) {
          const state: CheckoutPaymentStatus =
            next.orderStatus === 'PENDING' &&
            typeof next.paymentStatus === 'string' &&
            next.paymentStatus !== 'SUCCEEDED' &&
            Object.hasOwn(messages, next.paymentStatus)
              ? next.paymentStatus
              : 'UNKNOWN'
          setStatus(state)
          if (state !== 'PROCESSING' && state !== 'UNKNOWN') {
            stopPolling()
            setPollingPaused(true)
            return
          }
        }
      } catch {
        if (controller.signal.aborted) return
        if (!orderOnly) setStatus('UNKNOWN')
        setError(true)
      }
      // Only an explicit recheck should ask Stripe again while waiting for the webhook.
      timer = setTimeout(() => void poll(true), 2000)
    }

    void poll()
    return stopPolling
  }, [authSessionId, clearCart, refresh, pollRun, sessionId])

  if (missing)
    return (
      <p role="alert" className="py-12 text-center">
        Payment status is unavailable for this account.{' '}
        <Link className="underline" href="/orders">
          View my orders
        </Link>
      </p>
    )
  const confirmed = status === 'SUCCEEDED'
  const [title, description] = status
    ? messages[status]
    : ['Checking test payment', 'Looking up your checkout…']
  const Icon = confirmed ? CheckCircle2 : Clock3

  return (
    <div className="flex justify-center py-12">
      <div className="w-full max-w-lg rounded-lg border border-gray-100 bg-white p-8 text-center shadow-lg">
        <div
          className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${
            confirmed
              ? 'bg-green-100 text-green-600'
              : 'bg-amber-100 text-amber-700'
          }`}
        >
          <Icon className="h-9 w-9" />
        </div>
        <h1
          aria-live="polite"
          className="mt-5 text-2xl font-medium text-gray-800"
        >
          {title}
        </h1>
        <p className="mt-2 text-sm text-gray-500">
          {description}
          {error &&
            !pollingPaused &&
            ' We’ll check for your order automatically.'}
        </p>

        {pollingPaused && (
          <button
            type="button"
            className="mt-6 rounded-lg border border-gray-300 px-4 py-2 font-medium"
            onClick={() => {
              setStatus(null)
              setError(false)
              setPollingPaused(false)
              setPollRun((run) => run + 1)
            }}
          >
            Check status again
          </button>
        )}

        {status && (
          <div className="mt-8 grid gap-3 rounded-lg bg-gray-50 p-4 text-left text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-gray-500">Payment</span>
              <span className="font-medium text-gray-800">{status}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-gray-500">Order</span>
              <span className="font-medium text-gray-800">
                {confirmed ? 'CONFIRMED' : 'PENDING'}
              </span>
            </div>
          </div>
        )}

        {status && (
          <Link
            href="/orders"
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-lg bg-gray-800 p-2.5 font-medium text-white shadow-lg transition-colors hover:bg-gray-900"
          >
            {confirmed ? 'See your order' : 'View my orders'}
            <ArrowRight className="h-4 w-4" />
          </Link>
        )}
      </div>
    </div>
  )
}
